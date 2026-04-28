const axios = require('axios');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

async function fetchAndDecompressItems() {
    const url = 'https://assets.upstox.com/market-quote/instruments/exchange/complete.json.gz';

    // Define cache path in user data directory
    const userDataPath = app.getPath('userData');
    const CACHE_FILE = path.join(userDataPath, 'upstox_instruments.json');
    const CACHE_DURATION = 12 * 60 * 60 * 1000; // 12 hours

    // Log when function is called
    console.log(`[${new Date().toISOString()}] fetchAndDecompressItems called`);

    // Check cache
    if (fs.existsSync(CACHE_FILE)) {
        try {
            const stats = fs.statSync(CACHE_FILE);
            const now = Date.now();
            const age = now - stats.mtimeMs;

            if (age < CACHE_DURATION) {
                console.log(`[${new Date().toISOString()}] Cache valid (${(age / 3600000).toFixed(2)} hrs old). Loading from ${CACHE_FILE}`);
                const data = fs.readFileSync(CACHE_FILE, 'utf8');
                return JSON.parse(data);
            } else {
                console.log(`[${new Date().toISOString()}] Cache expired (${(age / 3600000).toFixed(2)} hrs old). Fetching new data.`);
            }
        } catch (err) {
            console.error('Error reading cache:', err);
        }
    } else {
        console.log(`[${new Date().toISOString()}] No cache found. Fetching new data.`);
    }

    try {
        const response = await axios({
            url,
            method: 'GET',
            responseType: 'arraybuffer',
        });

        // Decompress the .gz file
        const decompressed = zlib.gunzipSync(response.data);

        // ✅ Parse full JSON (Upstox returns array of objects, not line-delimited JSON)
        const items = JSON.parse(decompressed.toString());

        // 🔍 Log first 3 raw entries for debugging
        // console.log("Raw uncompressed sample:", items.slice(0, 3));

        // ✅ Whitelist fields
        const mappedItems = items.map((item, index) => ({
            ...item,
            id: `item-${Date.now()}-${index}`,
            name: item.name || "Unknown",
            segment: item.segment || "N/A",
            underlying_symbol: item.underlying_symbol || "N/A",
            instrument_key: item.instrument_key || `KEY-${index}`,
            exchange_token: item.exchange_token || `TOKEN-${index}`,
            minimum_lot: item.minimum_lot || item.lot_size || 1,
            trading_symbol: item.trading_symbol || `SYMBOL-${index}`,
            strike_price: item.strike_price || 0,
            expiry: item.expiry ? new Date(item.expiry).toISOString().slice(0, 10) : null,
            dateAdded: new Date().toISOString(),
            expiry_int: item.expiry ? item.expiry : 0,

        }));

        // 🔍 Log mapped entries for verification
        // console.log("Mapped entries:", mappedItems.slice(0, 5));

        // Save to cache
        try {
            fs.writeFileSync(CACHE_FILE, JSON.stringify(mappedItems));
            console.log(`[${new Date().toISOString()}] Data cached to ${CACHE_FILE}`);
        } catch (writeErr) {
            console.error('Error writing to cache:', writeErr);
        }

        return mappedItems;

    } catch (error) {
        console.error('Error fetching or decompressing items:', error);
        return [];
    }
}

module.exports = { fetchAndDecompressItems };
