const Database = require('better-sqlite3');
const axios = require('axios');
const { wrapper } = require('axios-cookiejar-support');
const { CookieJar } = require('tough-cookie');
const { format, parse, addDays, subDays } = require('date-fns');
const path = require('path');
// --- Configuration ---
const DB_FILE_NAME = 'market_data.db';
const API_BASE_URL = "https://api.upstox.com/v3/historical-candle";
const GLOBAL_START_DATE = new Date("2024-01-01"); // Stop going back if we hit this
const CHUNK_SIZE_DAYS = 28
const CONCURRENT_REQUESTS = 100; 
const FLUSH_THRESHOLD = 100000;

// --- Helper Functions ---
const log = (level, msg) => console.log(`${format(new Date(), 'HH:mm:ss')} - ${level.toUpperCase()} - ${msg}`);
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const formatDate = (date) => format(date, 'yyyy-MM-dd');

// --- Database Setup ---
function initializeDatabase(rootPath) {
    const filePath = path.join(rootPath, DB_FILE_NAME);
    const db = new Database(filePath);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.exec(`
        CREATE TABLE IF NOT EXISTS candles (
            symbol TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            open REAL, high REAL, low REAL, close REAL, volume REAL, oi REAL,
            PRIMARY KEY (symbol, timestamp)
        ) WITHOUT ROWID;
    `);
    return db;
}

function getExistingStopDates(db) {
    log('info', 'Scanning DB for existing data points...');
    // We get the MAX timestamp for every symbol in one super-fast query
    const stmt = db.prepare('SELECT symbol, MAX(timestamp) as last_ts FROM candles GROUP BY symbol');
    const rows = stmt.all();
    
    const map = {};
    for (const row of rows) {
        // Extract YYYY-MM-DD from timestamp string
        if (row.last_ts) {
            map[row.symbol] = row.last_ts.substring(0, 10);
        }
    }
    log('info', `Found existing data for ${rows.length} symbols.`);
    return map;
}

// --- The Smart Worker Pool ---
class DynamicWorkerPool {
    constructor({ initialTasks, onTaskComplete, concurrency = 50, clientRefreshThreshold = 200 }) {
        this.queue = initialTasks;
        this.concurrency = concurrency;
        this.clientRefreshThreshold = clientRefreshThreshold; // Stop every 50 reqs
        this.onTaskComplete = onTaskComplete;
        
        // State
        this.activeWorkers = 0;
        this.sessionRequestCount = 0; // Tracks requests since last handshake
        this.isRefreshing = false;    // The "Red Light" for workers
        
        this.jar = new CookieJar();
        this.client = wrapper(axios.create({ timeout: 10000, jar: this.jar }));
    }

    async _handshake() {
        try {
            if (this.queue.length === 0) return true;
            const baseUrl = new URL(API_BASE_URL).origin;
            await this.client.get(baseUrl, { validateStatus: () => true });
            return true;
        } catch (e) {
            log('error', `Handshake failed: ${e.message}`);
            return false;
        }
    }

    async _performRefresh() {
        // Double check locking to prevent race conditions
        if (this.isRefreshing) return; 
        
        this.isRefreshing = true;
        log('info', `>>> Refresh Threshold (${this.sessionRequestCount}) reached. Pausing for Handshake...`);
        
        // 1. Clear Cookies
        this.jar.removeAllCookiesSync();
        
        // 2. Random sleep (optional, mimics human behavior)
        // await sleep(1000); 

        // 3. New Handshake
        await this._handshake();
        
        // 4. Reset Counters and Unlock
        this.sessionRequestCount = 0;
        this.isRefreshing = false;
        log('info', `>>> Handshake Complete. Resuming workers.`);
    }

    async _worker() {
        while (this.queue.length > 0 || this.isRefreshing) {
            
            // 1. STOP LIGHT: If refreshing, wait here.
            if (this.isRefreshing) {
                await sleep(10);
                continue;
            }

            // 2. CHECK THRESHOLD: Do we need to refresh?
            if (this.sessionRequestCount >= this.clientRefreshThreshold) {
                await this._performRefresh();
                continue; // Loop back to check isRefreshing again
            }

            // 3. GET TASK
            const task = this.queue.shift();
            if (!task) break; 

            this.activeWorkers++;
            this.sessionRequestCount++; // Increment SHARED counter

            try {
                const result = await this.client.get(task.url, { validateStatus: () => true });

                if (result.status === 200) {
                    await this.onTaskComplete(task, result.data, this.queue);
                } 
                else if (result.status === 429) {
                    // Force a refresh immediately if we hit a limit
                    log('warn', `Rate Limit (429) hit! Forcing refresh...`);
                    this.queue.unshift(task); // Save the task
                    this.sessionRequestCount = this.clientRefreshThreshold; // Trigger refresh next loop
                } 
                else if (result.status >= 500) {
                    task.retries = (task.retries || 0) + 1;
                    if (task.retries < 3) this.queue.push(task);
                }

            } catch (e) {
                log('error', `Net Error: ${e.message}`);
                task.retries = (task.retries || 0) + 1;
                if (task.retries < 3) this.queue.push(task);
            } finally {
                this.activeWorkers--;
            }
        }
    }

    async start() {
        await this._handshake();
        log('info', `Starting ${this.concurrency} workers...`);
        
        const workers = [];
        for (let i = 0; i < this.concurrency; i++) {
            workers.push(this._worker());
        }
        
        await Promise.all(workers);
    }
}
// --- Main Logic ---
async function fetchAndStoreData(itemsToFetch,rootPath) {
    console.log(itemsToFetch)
    const db = initializeDatabase(rootPath);
    const startMainTime = performance.now();
    const existingDatesMap = getExistingStopDates(db);
    let totalRecords = 0;
    let dataBuffer = [];

    // 1. Prepare Buffer Flusher
    const insertStmt = db.prepare(`
        INSERT OR REPLACE INTO candles (symbol, timestamp, open, high, low, close, volume, oi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const flushBuffer = () => {
        if (dataBuffer.length === 0) return;
        const count = dataBuffer.length;
        const transaction = db.transaction((rows) => {
            for (const r of rows) insertStmt.run(r.symbol, r.ts, r.o, r.h, r.l, r.c, r.v, r.oi);
        });
        transaction(dataBuffer);
        totalRecords += count;
        dataBuffer = [];
        log('info', `>> Flushed ${count} records. Total: ${totalRecords}`);
    };

    // 2. Define the "Next Step" Logic
    const handleTaskCompletion = async (task, responseData, queue) => {
        const candles = responseData?.data?.candles || [];

        // CASE A: DATA FOUND
        if (candles.length > 0) {
            // 1. Add to Buffer
            for (const c of candles) {
                dataBuffer.push({
                    symbol: task.symbol,
                    ts: c[0], o: c[1], h: c[2], l: c[3], c: c[4], v: c[5], oi: c[6]
                });
            }
            if (dataBuffer.length >= FLUSH_THRESHOLD) flushBuffer();

            // 2. CHAIN REACTION: Create task for the *previous* time chunk
            
            const lastDbDateStr = existingDatesMap[task.symbol];
            const dbDate = lastDbDateStr ? new Date(lastDbDateStr) : GLOBAL_START_DATE;
            const stopDate = (dbDate > GLOBAL_START_DATE) ? dbDate : GLOBAL_START_DATE;
            const currentStart = parse(task.startDate, 'yyyy-MM-dd', new Date());
            const prevEnd = subDays(currentStart, 1);
            // STOP CONDITION: Don't go past Global Start Date
            if (prevEnd >= stopDate) {
                const prevStart = subDays(prevEnd, CHUNK_SIZE_DAYS);
                const newFrom = formatDate(prevStart);
                const newTo = formatDate(prevEnd);
                
                // Add new task to the ACTIVE queue
                queue.push({
                    symbol: task.symbol,
                    instrument_key: task.instrument_key,
                    startDate: newFrom,
                    endDate: newTo,
                    url: `${API_BASE_URL}/${encodeURIComponent(task.instrument_key)}/minutes/1/${newTo}/${newFrom}`,
                    retries: 0
                });

            }
        } 
        // CASE B: NO DATA -> The Chain Stops Here (Naturally)
        else {
           log('info', `[${task.symbol}] No data for ${task.startDate} to ${task.endDate}. Stopping history.`);
        }
    };

    // 3. Initialize First Tasks (Most Recent Chunk for Everyone)
    log('info', 'Generating initial tasks...');
    const initialTasks = itemsToFetch.map(item => {
        const today = new Date();
        const endDate = formatDate(today);
        const startDate = formatDate(subDays(today, CHUNK_SIZE_DAYS));
        
        return {
            symbol: item.trading_symbol,
            instrument_key: item.instrument_key,
            startDate: startDate,
            endDate: endDate,
            url: `${API_BASE_URL}/${encodeURIComponent(item.instrument_key)}/minutes/1/${endDate}/${startDate}`,
            retries: 0
        };
    });

    // 4. Run
    const pool = new DynamicWorkerPool({
        initialTasks,
        onTaskComplete: handleTaskCompletion,
        concurrency: CONCURRENT_REQUESTS
    });

    await pool.start();
    
    // Final Flush
    flushBuffer();
    db.close();
    
    const duration = ((performance.now() - startMainTime) / 1000).toFixed(2);
    log('info', `=== DONE. Processed ${itemsToFetch.length} symbols. Total Rows: ${totalRecords}. Time: ${duration}s ===`);
}
async function fetchAndStoreDataIntraday(itemsToFetch,rootPath) {
    console.log(itemsToFetch)
    const db = initializeDatabase(rootPath);
    const startMainTime = performance.now();
    let totalRecords = 0;
    let dataBuffer = [];

    // 1. Prepare Buffer Flusher
    const insertStmt = db.prepare(`
        INSERT OR REPLACE INTO candles (symbol, timestamp, open, high, low, close, volume, oi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const flushBuffer = () => {
        if (dataBuffer.length === 0) return;
        const count = dataBuffer.length;
        const transaction = db.transaction((rows) => {
            for (const r of rows) insertStmt.run(r.symbol, r.ts, r.o, r.h, r.l, r.c, r.v, r.oi);
        });
        transaction(dataBuffer);
        totalRecords += count;
        dataBuffer = [];
        log('info', `>> Flushed ${count} records. Total: ${totalRecords}`);
    };

    // 2. Define the "Next Step" Logic
    const handleTaskCompletion = async (task, responseData, queue) => {
        const candles = responseData?.data?.candles || [];

        // CASE A: DATA FOUND
        if (candles.length > 0) {
            // 1. Add to Buffer
            for (const c of candles) {
                dataBuffer.push({
                    symbol: task.symbol,
                    ts: c[0], o: c[1], h: c[2], l: c[3], c: c[4], v: c[5], oi: c[6]
                });
            }
            if (dataBuffer.length >= FLUSH_THRESHOLD) flushBuffer();

           
        }
    };

    // 3. Initialize First Tasks (Most Recent Chunk for Everyone)
    log('info', 'Generating initial tasks...');
    const initialTasks = itemsToFetch.map(item => {
        
        return {
            symbol: item.trading_symbol,
            instrument_key: item.instrument_key,
            url: `${API_BASE_URL}/intraday/${encodeURIComponent(item.instrument_key)}/minutes/1`,
            retries: 0
        };
    });

    // 4. Run
    const pool = new DynamicWorkerPool({
        initialTasks,
        onTaskComplete: handleTaskCompletion,
        concurrency: CONCURRENT_REQUESTS
    });

    await pool.start();
    
    // Final Flush
    flushBuffer();
    db.close();
    
    const duration = ((performance.now() - startMainTime) / 1000).toFixed(2);
    log('info', `=== DONE. Processed ${itemsToFetch.length} symbols. Total Rows: ${totalRecords}. Time: ${duration}s ===`);
}

module.exports = {
    fetchAndStoreData,
    fetchAndStoreDataIntraday
};
// --- Runner ---
// (async () => {
//     const testItems = [
//         { instrument_key: 'NSE_INDEX|Nifty 50', trading_symbol: 'NIFTY 50' },
//         { instrument_key: 'NSE_INDEX|Nifty Bank', trading_symbol: 'BANKNIFTY' }
//     ];
//     await fetchAndStoreData(testItems);
// })();