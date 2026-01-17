const Database = require('better-sqlite3');
const axios = require('axios');
const { wrapper } = require('axios-cookiejar-support');
const { CookieJar } = require('tough-cookie');
const { format, parse, add, getDay, addDays, subDays, min } = require('date-fns');

// --- Configuration ---
const DB_FILE_NAME = 'market_data.db';
const API_BASE_URL = "https://api.upstox.com/v3/historical-candle";
const GLOBAL_START_DATE = subDays(format(new Date(), 'yyyy-MM-dd',300)); 
const END_DATE = format(new Date(), 'yyyy-MM-dd');

// Flush settings: Write to DB every X records to save RAM
const FLUSH_THRESHOLD = 100000; 

// --- Helper Functions ---
const log = (level, message) => {
    const timestamp = format(new Date(), 'yyyy-MM-dd HH:mm:ss');
    console.log(`${timestamp} - ${level.toUpperCase()} - ${message}`);
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// --- Database Setup ---
function initializeDatabase() {
    const db = new Database(DB_FILE_NAME);
    
    // WAL Mode: Critical for writing while reading
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL'); 

    db.exec(`
        CREATE TABLE IF NOT EXISTS candles (
            symbol TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            open REAL,
            high REAL,
            low REAL,
            close REAL,
            volume REAL,
            oi REAL,
            PRIMARY KEY (symbol, timestamp)
        ) WITHOUT ROWID; 
    `);
    
    return db;
}

// --- Modified Processor with "Streaming" Capabilities ---
class ConcurrentProcessor {
    constructor({ 
        endpoints, 
        concurrentRequests = 50, 
        clientRefreshThreshold = 200, 
        maxRetries = 3,
        onBatchComplete = null // New Callback for flushing
    }) {
        this.endpoints = endpoints;
        this.concurrentRequests = concurrentRequests;
        this.clientRefreshThreshold = clientRefreshThreshold;
        this.maxRetries = maxRetries;
        this.onBatchComplete = onBatchComplete;

        this.taskQueue = this.endpoints.map(url => ({ url, retryCount: 0 }));
        this.failedTasks = [];
        this.totalRequestsFired = 0;
        this.jar = null;
        this.client = null;
    }

    async _handshake(client) {
        try {
            if (this.endpoints.length === 0) return true;
            const baseUrl = new URL(this.endpoints[0]).origin;
            await client.get(baseUrl, { validateStatus: () => true });
            return true;
        } catch (e) {
            return false;
        }
    }

    async _fireRequest(client, url) {
        try {
            return await client.get(url, { validateStatus: () => true });
        } catch (e) {
            return e;
        }
    }

    async run() {
        this.jar = new CookieJar();
        this.client = wrapper(axios.create({ timeout: 10000, jar: this.jar }));

        if (!await this._handshake(this.client)) return [[], []];

        let requestsWithCurrentSession = 0;
        
        while (this.taskQueue.length > 0) {
            const batchSize = Math.min(this.concurrentRequests, this.taskQueue.length);
            const currentBatch = Array.from({ length: batchSize }, () => this.taskQueue.shift());
            
            // Fire requests in parallel
            const results = await Promise.all(currentBatch.map(({ url }) => this._fireRequest(this.client, url)));

            this.totalRequestsFired += batchSize;
            requestsWithCurrentSession += batchSize;
            
            const batchSuccesses = [];
            let got429 = false;

            results.forEach((result, index) => {
                const { url, retryCount } = currentBatch[index];
                
                if (result instanceof Error) {
                    this._retry(url, retryCount, result.message);
                } else {
                    if (result.status === 200) {
                        // Pass successful result to batch array
                        batchSuccesses.push({ url, data: result.data });
                    } else if (result.status === 429) {
                        this.taskQueue.push({ url, retryCount });
                        got429 = true;
                    } else if (result.status >= 500) {
                        this._retry(url, retryCount, `Status ${result.status}`);
                    } else {
                        if (result.status !== 404) this.failedTasks.push({ url, reason: `Status ${result.status}` });
                    }
                }
            });

            // --- FLUSH POINT ---
            // If we have a callback, send data immediately and don't store in memory
            if (this.onBatchComplete && batchSuccesses.length > 0) {
                await this.onBatchComplete(batchSuccesses);
            }

            // Session Refresh Logic
            if ((got429 || requestsWithCurrentSession >= this.clientRefreshThreshold) && this.taskQueue.length > 0) {
                if(got429) await sleep(2000);
                this.jar.removeAllCookiesSync();
                requestsWithCurrentSession = 0;
                await this._handshake(this.client);
            }
        }
        
        return [[], this.failedTasks];
    }

    _retry(url, retryCount, reason) {
        if (retryCount < this.maxRetries) {
            this.taskQueue.push({ url, retryCount: retryCount + 1 });
        } else {
            this.failedTasks.push({ url, reason });
        }
    }
}

// --- Date Utilities ---
function getStartDateForSymbol(db, symbol, defaultStart) {
    const stmt = db.prepare('SELECT MAX(timestamp) as last_ts FROM candles WHERE symbol = ?');
    const row = stmt.get(symbol);
    return (row && row.last_ts) ? row.last_ts.substring(0, 10) : defaultStart;
}

function adjustDateToWeekday(dateObj, isStartDate) {
    const weekday = getDay(dateObj);
    if (isStartDate) {
        if (weekday === 6) return addDays(dateObj, 2);
        if (weekday === 0) return addDays(dateObj, 1);
    } else {
        if (weekday === 6) return subDays(dateObj, 1);
        if (weekday === 0) return subDays(dateObj, 2);
    }
    return dateObj;
}

function getDateRanges(startDateStr, endDateStr) {
    let startDate = adjustDateToWeekday(parse(startDateStr, 'yyyy-MM-dd', new Date()), true);
    let endDate = adjustDateToWeekday(parse(endDateStr, 'yyyy-MM-dd', new Date()), false);
    if (startDate > endDate) return [];

    const delta = { days: 28 };
    const dateChunks = [];
    let currentStart = startDate;

    while (currentStart <= endDate) {
        const chunkEnd = min([add(currentStart, delta), endDate]);
        const adjustedChunkEnd = adjustDateToWeekday(chunkEnd, false);
        dateChunks.push({ from: format(currentStart, 'yyyy-MM-dd'), to: format(adjustedChunkEnd, 'yyyy-MM-dd') });
        const nextStart = addDays(adjustedChunkEnd, 1);
        currentStart = adjustDateToWeekday(nextStart, true);
    }
    return dateChunks;
}

// --- Main Logic ---
async function fetchAndStoreData(itemsToFetch, options = {}) {
    const db = initializeDatabase();
    const startMainTime = performance.now();
    
    log('info', `--- STARTED FOR ${itemsToFetch.length} SYMBOLS ---`);

    // --- PREPARE STATEMENTS & BUFFER ---
    let dataBuffer = [];
    let totalRecordsWritten = 0;

    const insertStmt = db.prepare(`
        INSERT OR REPLACE INTO candles (symbol, timestamp, open, high, low, close, volume, oi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // The Flushing Function
    const flushBuffer = async () => {
        if (dataBuffer.length === 0) return;
        
        const count = dataBuffer.length;
        // Transaction for speed
        const transaction = db.transaction((rows) => {
            for (const r of rows) {
                insertStmt.run(r.symbol, r.ts, r.o, r.h, r.l, r.c, r.v, r.oi);
            }
        });

        transaction(dataBuffer);
        totalRecordsWritten += count;
        dataBuffer = []; // Clear memory
        log('info', `>> Flushed ${count} records to DB. Total: ${totalRecordsWritten}`);
    };

    // The Batch Handler (passed to Processor)
    // Identifies which symbol the URL belongs to and adds to buffer
    const createBatchHandler = (urlMetadataMap) => async (batchResults) => {
        for (const res of batchResults) {
            const metadata = urlMetadataMap[res.url];
            if (!metadata) continue;

            const candles = res.data?.data?.candles || [];
            
            // Transform to efficient objects
            for (const c of candles) {
                dataBuffer.push({
                    symbol: metadata.symbol,
                    ts: c[0], o: c[1], h: c[2], l: c[3], c: c[4], v: c[5], oi: c[6]
                });
            }
        }

        // Check Flush Threshold
        if (dataBuffer.length >= FLUSH_THRESHOLD) {
            await flushBuffer();
        }
    };

    // --- STAGE 1: PROBE ---
    log('info', '--- Stage 1: Probing History ---');
    const probeUrls = [];
    const probeMetadata = {};
    const instrumentDateRanges = {};

    for (const item of itemsToFetch) {
        const symbol = item.trading_symbol;
        const uniqueKey = `${item.instrument_key}`;
        
        // Fast DB lookup
        const startDate = getStartDateForSymbol(db, symbol, GLOBAL_START_DATE);
        const ranges = getDateRanges(startDate, END_DATE);
        instrumentDateRanges[uniqueKey] = ranges;

        if (ranges.length > 0) {
            const r = ranges[ranges.length - 1];
            const url = `${API_BASE_URL}/${encodeURIComponent(item.instrument_key)}/minutes/1/${r.to}/${r.from}`;
            probeUrls.push(url);
            probeMetadata[url] = { symbol, uniqueKey };
        }
    }

    const validKeys = new Set();
    // Wrap handler to capture valid keys for Stage 3
    const probeHandler = async (results) => {
        // Run standard logic
        await createBatchHandler(probeMetadata)(results);
        // Mark symbols as valid if they returned data
        for (const res of results) {
            const meta = probeMetadata[res.url];
            const candles = res.data?.data?.candles || [];
            if (candles.length > 0) validKeys.add(meta.uniqueKey);
        }
    };

    if (probeUrls.length > 0) {
        const proc = new ConcurrentProcessor({ 
            endpoints: probeUrls, 
            onBatchComplete: probeHandler,
            ...options 
        });
        await proc.run();
    }
    await flushBuffer(); // Flush after Stage 1

    // --- STAGE 2: INTRADAY ---
    log('info', '--- Stage 2: Intraday ---');
    const intradayUrls = [];
    const intradayMetadata = {};

    for (const item of itemsToFetch) {
        const url = `${API_BASE_URL}/intraday/${encodeURIComponent(item.instrument_key)}/minutes/1`;
        intradayUrls.push(url);
        intradayMetadata[url] = { symbol: item.trading_symbol };
    }

    if (intradayUrls.length > 0) {
        const proc = new ConcurrentProcessor({ 
            endpoints: intradayUrls, 
            onBatchComplete: createBatchHandler(intradayMetadata),
            ...options 
        });
        await proc.run();
    }
    await flushBuffer(); // Flush after Stage 2

    // --- STAGE 3: MAIN HISTORY ---
    log('info', '--- Stage 3: Full History ---');
    const mainUrls = [];
    const mainMetadata = {};

    for (const item of itemsToFetch) {
        const uniqueKey = item.instrument_key;
        if (!validKeys.has(uniqueKey)) continue;

        const ranges = instrumentDateRanges[uniqueKey] || [];
        // All ranges except the last one (which was probed)
        const rangesToFetch = ranges.slice(0, -1); 

        for (const r of rangesToFetch) {
            const url = `${API_BASE_URL}/${encodeURIComponent(item.instrument_key)}/minutes/1/${r.to}/${r.from}`;
            mainUrls.push(url);
            mainMetadata[url] = { symbol: item.trading_symbol };
        }
    }

    if (mainUrls.length > 0) {
        const proc = new ConcurrentProcessor({ 
            endpoints: mainUrls, 
            onBatchComplete: createBatchHandler(mainMetadata),
            ...options 
        });
        await proc.run();
    }
    
    // Final Flush
    await flushBuffer();
    
    db.close();
    const duration = ((performance.now() - startMainTime) / 1000).toFixed(2);
    log('info', `=== COMPLETE. Written ${totalRecordsWritten} rows in ${duration}s ===`);
}

// --- TEST RUNNER ---
(async () => {
    // Add 2 dummy symbols for testing
    const testItems = [
        { instrument_key: 'NSE_INDEX|Nifty 50', trading_symbol: 'NIFTY 50' },
        { instrument_key: 'NSE_INDEX|Nifty Bank', trading_symbol: 'BANKNIFTY' }
    ];

    await fetchAndStoreData(testItems, { 
        concurrentRequests: 10, 
        clientRefreshThreshold: 50 
    });
})();