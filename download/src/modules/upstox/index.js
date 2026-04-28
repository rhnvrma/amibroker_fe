const { loginToUpstox } = require('./auth');
const { fetchAndDecompressItems } = require('./instruments');
const { fetchAndStoreData, fetchAndStoreDataIntraday } = require('./market_data');
const { getTradingSymbol } = require('./utils');

class UpstoxBroker {
    constructor() {
        this.name = 'Upstox';
    }

    async login(credentials) {
        return await loginToUpstox(credentials);
    }

    async fetchMasterContract() {
        return await fetchAndDecompressItems();
    }

    async fetchHistoricalData(items, rootPath) {
        return await fetchAndStoreData(items, rootPath);
    }

    async fetchIntradayData(items, rootPath) {
        return await fetchAndStoreDataIntraday(items, rootPath);
    }

    getTradingSymbol(item) {
        return getTradingSymbol(item);
    }
}

module.exports = new UpstoxBroker();
