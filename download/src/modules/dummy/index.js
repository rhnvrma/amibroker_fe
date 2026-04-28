
const dummyInstruments = [
    {
        instrument_key: 'DUMMY|1',
        name: 'Reliance Dummy',
        trading_symbol: 'RELIANCE_DUMMY',
        exchange: 'NSE',
        instrument_type: 'EQUITY',
        expiry: null,
        strike_price: null,
        tick_size: 0.05,
        lot_size: 1,
        segment: 'NSE_EQ',
        underlying_symbol: 'RELIANCE'
    },
    {
        instrument_key: 'DUMMY|2',
        name: 'TCS Dummy',
        trading_symbol: 'TCS_DUMMY',
        exchange: 'NSE',
        instrument_type: 'EQUITY',
        expiry: null,
        strike_price: null,
        tick_size: 0.05,
        lot_size: 1,
        segment: 'NSE_EQ',
        underlying_symbol: 'TCS'
    },
    {
        instrument_key: 'DUMMY|3',
        name: 'Nifty 50 Index',
        trading_symbol: 'NIFTY_INDEX',
        exchange: 'NSE',
        instrument_type: 'INDEX',
        expiry: null,
        strike_price: null,
        tick_size: 0.05,
        lot_size: 1,
        segment: 'NSE_IDX',
        underlying_symbol: 'NIFTY'
    }
];

class DummyBroker {
    constructor() {
        this.name = 'Dummy';
    }

    async login(credentials) {
        console.log("Dummy broker logging in");
        // Simulate network delay
        await new Promise(resolve => setTimeout(resolve, 500));

        return {
            success: true,
            token: "dummy-token-12345",
            refreshedItems: [],
        };
    }

    async fetchMasterContract() {
        console.log("Dummy: Fetching master contract");
        await new Promise(resolve => setTimeout(resolve, 300));
        return dummyInstruments;
    }

    async fetchHistoricalData(items, rootPath) {
        console.log(`Dummy: Fetching historical data for ${items.length} items to ${rootPath}`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        return true;
    }

    async fetchIntradayData(items, rootPath) {
        console.log(`Dummy: Fetching intraday data for ${items.length} items to ${rootPath}`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        return true;
    }

    getTradingSymbol(item) {
        return item.trading_symbol || item.name;
    }
}

module.exports = new DummyBroker();
