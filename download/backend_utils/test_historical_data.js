const Database = require('better-sqlite3');
const path = require('path');
const axios = require('axios');
const { wrapper } = require('axios-cookiejar-support');
const { CookieJar } = require('tough-cookie');
const { format, parse, add, getDay, addDays, subDays, min } = require('date-fns');

// --- Configuration ---
const DB_FILE_NAME = 'market_data.db';
const API_BASE_URL = "https://api.upstox.com/v3/historical-candle";
const INTERVALS = ['minutes'];
const GLOBAL_START_DATE = "2025-01-01";
const END_DATE = format(new Date(), 'yyyy-MM-dd');

// --- Helper Functions ---
const log = (level, message) => {
    const timestamp = format(new Date(), 'yyyy-MM-dd HH:mm:ss');
    console.log(`${timestamp} - ${level.toUpperCase()} - ${message}`);
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// --- Database Setup (The "Extremely Fast" Part) ---
function initializeDatabase() {
    const db = new Database(DB_FILE_NAME);
    
    // PERFORMANCE TUNING: WAL Mode is critical for concurrent access
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL'); 

    // Create a robust table. 
    // We use a Composite Primary Key (symbol, timestamp) to enforce sorting and overwriting.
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
    
    // "WITHOUT ROWID" saves space and B-Tree depth for primary-key heavy lookups
    return db;
}

class ConcurrentProcessor {
    constructor({ endpoints, concurrentRequests = 50, clientRefreshThreshold = 200, maxRetries = 3 }) {
        this.endpoints = endpoints;
        this.concurrentRequests = concurrentRequests;
        this.clientRefreshThreshold = clientRefreshThreshold;
        this.maxRetries = maxRetries;
        this.taskQueue = this.endpoints.map(url => ({ url, retryCount: 0 }));
        this.successfulResponses = [];
        this.failedTasks = [];
        this.totalRequestsFired = 0;
        this.totalSuccessCount = 0;
        this.totalFailureCount = 0;
        this.jar = null;
        this.client = null;
    }

    async _handshake(client) {
        try {
            if (this.endpoints.length === 0) return true;
            const baseUrl = new URL(this.endpoints[0]).origin;
            const r = await client.get(baseUrl, { validateStatus: () => true });
            return r.status < 500;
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

    _handleRetry(url, retryCount, reason) {
        if (retryCount < this.maxRetries) {
            this.taskQueue.push({ url, retryCount: retryCount + 1 });
        } else {
            this.failedTasks.push({ url, reason });
            this.totalFailureCount += 1;
        }
    }

    async run() {
        this.jar = new CookieJar();
        this.client = wrapper(axios.create({ timeout: 30000, jar: this.jar }));

        if (!await this._handshake(this.client)) return [[], []];

        let requestsWithCurrentSession = 0;
        while (this.taskQueue.length > 0) {
            const batchSize = Math.min(this.concurrentRequests, this.taskQueue.length);
            const currentBatch = Array.from({ length: batchSize }, () => this.taskQueue.shift());
            
            const results = await Promise.all(currentBatch.map(({ url }) => this._fireRequest(this.client, url)));

            this.totalRequestsFired += batchSize;
            requestsWithCurrentSession += batchSize;
            let got429 = false;

            results.forEach((result, index) => {
                const { url, retryCount } = currentBatch[index];
                if (result instanceof Error) {
                    this._handleRetry(url, retryCount, result.message);
                } else {
                    if (result.status === 200) {
                        this.successfulResponses.push(result);
                        this.totalSuccessCount++;
                    } else if (result.status === 429) {
                        this.taskQueue.push({ url, retryCount });
                        got429 = true;
                    } else if (result.status >= 500) {
                        this._handleRetry(url, retryCount, `Status ${result.status}`);
                    } else {
                        if (result.status !== 404) this.failedTasks.push({ url, reason: `Status ${result.status}` });
                    }
                }
            });

            if ((got429 || requestsWithCurrentSession >= this.clientRefreshThreshold) && this.taskQueue.length > 0) {
                if(got429) await sleep(2000);
                this.jar.removeAllCookiesSync();
                requestsWithCurrentSession = 0;
                await this._handshake(this.client);
            }
        }
        return [this.successfulResponses, this.failedTasks];
    }
}

// --- Modified Date Logic (DB Aware) ---
function getStartDateForSymbol(db, symbol, defaultStart) {
    // Instant lookup: gets the very last timestamp recorded for this symbol
    const stmt = db.prepare('SELECT MAX(timestamp) as last_ts FROM candles WHERE symbol = ?');
    const row = stmt.get(symbol);

    if (row && row.last_ts) {
        log('info', `[${symbol}] Found existing data. Last timestamp: ${row.last_ts}`);
        // Return the date part of the timestamp (YYYY-MM-DD)
        return row.last_ts.substring(0, 10);
    }
    
    log('info', `[${symbol}] No data found. Starting from ${defaultStart}`);
    return defaultStart;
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

// --- Main fetchAndStoreData function (SQLite Version) ---
async function fetchAndStoreData(itemsToFetch, options = {}) {
    const db = initializeDatabase();
    
    const { concurrentRequests = 200, clientRefreshThreshold = 200, maxRetries = 3 } = options;

    const startMainTime = performance.now();
    log('info', `--- SCRIPT STARTING FOR ${itemsToFetch.length} INSTRUMENTS ---`);

    // We store data in memory temporarily. 
    // If you have 500 symbols * 10 years, you might want to flush to DB periodically instead.
    const dataBuffer = []; 

    // =========================================================================
    // == STAGE 1: PROBE 
    // =========================================================================
    log('info', '--- Stage 1: Creating HISTORICAL PROBE tasks ---');
    const probeUrls = [];
    const probeUrlMetadataMap = {};
    const instrumentDateRanges = {};

    for (const item of itemsToFetch) {
        const symbol = item.trading_symbol;
        const interval = 'minutes';
        const uniqueKey = `${item.instrument_key}_${interval}`;

        // DB LOOKUP INSTEAD OF FILE READ
        const startDate = getStartDateForSymbol(db, symbol, GLOBAL_START_DATE);
        
        const dateRanges = getDateRanges(startDate, END_DATE);
        instrumentDateRanges[uniqueKey] = dateRanges;

        if (dateRanges.length > 0) {
            const probeRange = dateRanges[dateRanges.length - 1];
            const url = `${API_BASE_URL}/${encodeURIComponent(item.instrument_key)}/${interval}/1/${probeRange.to}/${probeRange.from}`;
            probeUrls.push(url);
            probeUrlMetadataMap[url] = { symbol, uniqueKey };
        }
    }
    
    const validCombos = new Set();
    if (probeUrls.length > 0) {
        const probeProcessor = new ConcurrentProcessor({ endpoints: probeUrls, ...options });
        const [probeSuccesses] = await probeProcessor.run();

        for (const response of probeSuccesses) {
            const url = response.config.url;
            const metadata = probeUrlMetadataMap[url];
            const candles = response.data?.data?.candles || [];
            if (candles.length > 0) {
                validCombos.add(metadata.uniqueKey);
                // Push data to buffer with symbol identifier
                candles.forEach(c => dataBuffer.push({ symbol: metadata.symbol, data: c }));
            }
        }
    }

    // =========================================================================
    // == STAGE 2: INTRADAY
    // =========================================================================
    log('info', '\n--- Stage 2: Creating INTRADAY tasks ---');
    const intradayUrls = [];
    const intradayMetadata = {};
    for (const item of itemsToFetch) {
        const url = `${API_BASE_URL}/intraday/${encodeURIComponent(item.instrument_key)}/minutes/1`;
        intradayUrls.push(url);
        intradayMetadata[url] = { symbol: item.trading_symbol };
    }

    if (intradayUrls.length > 0) {
        const intradayProcessor = new ConcurrentProcessor({ endpoints: intradayUrls, ...options });
        const [intradaySuccesses] = await intradayProcessor.run();

        for (const response of intradaySuccesses) {
            const url = response.config.url;
            const metadata = intradayMetadata[url];
            const candles = response.data?.data?.candles || [];
            candles.forEach(c => dataBuffer.push({ symbol: metadata.symbol, data: c }));
        }
    }

    // ======================================================================
    // == STAGE 3: MAIN FETCH
    // ======================================================================
    log('info', '\n--- Stage 3: Creating MAIN tasks ---');
    const mainUrls = [];
    const mainMetadata = {};

    for (const item of itemsToFetch) {
        const uniqueKey = `${item.instrument_key}_minutes`;
        if (!validCombos.has(uniqueKey)) continue;
        
        const dateRanges = instrumentDateRanges[uniqueKey];
        const rangesToFetch = dateRanges.slice(0, -1); 

        for (const range of rangesToFetch) {
            const url = `${API_BASE_URL}/${encodeURIComponent(item.instrument_key)}/minutes/1/${range.to}/${range.from}`;
            mainUrls.push(url);
            mainMetadata[url] = { symbol: item.trading_symbol };
        }
    }
    
    if (mainUrls.length > 0) {
        const mainProcessor = new ConcurrentProcessor({ endpoints: mainUrls, ...options });
        const [mainSuccesses] = await mainProcessor.run();

        for (const response of mainSuccesses) {
            const url = response.config.url;
            const metadata = mainMetadata[url];
            if (metadata) {
                const candles = response.data?.data?.candles || [];
                candles.forEach(c => dataBuffer.push({ symbol: metadata.symbol, data: c }));
            }
        }
    }

    // =============================================
    // == STAGE 4: HIGH-SPEED SQLITE DUMP
    // =============================================
    log('info', `\n--- Stage 4: Writing ${dataBuffer.length} records to SQLite ---`);
    
    if (dataBuffer.length > 0) {
        const writeStart = performance.now();
        
        // PREPARE STATEMENT ONCE
        // INSERT OR REPLACE handles duplicates (overwrite) automatically
        const insert = db.prepare(`
            INSERT OR REPLACE INTO candles (symbol, timestamp, open, high, low, close, volume, oi)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        // TRANSACTION BATCHING
        // Wrapping this loop in a transaction makes it ~100x faster
        const insertMany = db.transaction((rows) => {
            for (const row of rows) {
                // row.data format from Upstox: [timestamp, open, high, low, close, vol, oi]
                insert.run(
                    row.symbol, 
                    row.data[0], // timestamp
                    row.data[1], // open
                    row.data[2], // high
                    row.data[3], // low
                    row.data[4], // close
                    row.data[5], // vol
                    row.data[6]  // oi
                );
            }
        });

        // EXECUTE
        insertMany(dataBuffer);
        
        const writeDuration = (performance.now() - writeStart);
        log('info', `✅ Database Write Complete. Time taken: ${writeDuration.toFixed(2)}ms`);
    } else {
        log('info', 'No new data to write.');
    }

    db.close();
    const mainDuration = (performance.now() - startMainTime) / 1000;
    log('info', `\n=== Script finished in ${mainDuration.toFixed(2)} seconds ===`);
}

// --- TEST RUNNER ---
(async () => {
    // Dummy Data to simulate your input
    const testItems = [
        { instrument_key: 'NSE_INDEX|Nifty 50', trading_symbol: 'NIFTY 50' },
        { instrument_key: 'NSE_INDEX|Nifty Bank', trading_symbol: 'BANKNIFTY' }
    ];

    await fetchAndStoreData(testItems, { 
        concurrentRequests: 10,
        clientRefreshThreshold: 50
    });
})();