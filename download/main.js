// main.js
const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const http = require('http');
const next = require('next');
const path = require("path");
const url = require("url");
const Store = require("electron-store");

// --- Broker Module Integration ---
// In the future, this can be dynamic based on configuration
const brokers = {
  upstox: require("./src/modules/upstox/index"),
  dummy: require("./src/modules/dummy/index"),
};

// Helper to get broker or default
const getBroker = (id) => brokers[id] || brokers['upstox'];

const fs = require('fs');
const { convertToCSV } = require("./src/lib/csv-utils");
const { convertToJson } = require("./src/lib/json_utils");
const { sendToPipe } = require("./backend_utils/pipe_send");
const log = require('electron-log');

// --- SETUP ELECTRON-LOG ---
// This overrides the default console.log behavior
// Now, any console.log statements in your main process will be written to a file.
console.log = log.log;
console.error = log.error;
console.warn = log.warn;
console.info = log.info;
const store = new Store();
const isDev = process.env.NODE_ENV === 'development';

let mainWindow;
let loadingWindow;
let localServer;
let isQuitting = false; // Add this flag


function createLoadingScreen() {
  loadingWindow = new BrowserWindow({
    width: 400,
    height: 300,
    frame: false,
    transparent: true,
    webPreferences: {
      nodeIntegration: true,
    },
  });
  loadingWindow.loadFile(path.join(__dirname, 'loading.html'));
  loadingWindow.on('closed', () => (loadingWindow = null));
  loadingWindow.webContents.on('did-finish-load', () => {
    loadingWindow.show();
  });
}

const PROTOCOL = 'watchtower-login';
app.setName("Watchtower");
let pendingToken = null;

// Handle Deep Linking registration
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

// Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    // Someone tried to run a second instance, we should focus our window.
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();

      // Find the URL in the command line args (Windows)
      const urlStr = commandLine.find(arg => arg.startsWith(`${PROTOCOL}://`));
      if (urlStr) {
        handleDeepLink(urlStr);
      }
    }
  });
}

// Handle MacOS Deep Link
app.on('open-url', (event, urlStr) => {
  event.preventDefault();
  handleDeepLink(urlStr);
});

function handleDeepLink(urlStr) {
  try {
    const parsedUrl = new URL(urlStr);
    const token = parsedUrl.searchParams.get('token');

    if (token) {
      log.info("Received token from deep link" + token);
      pendingToken = token;

      if (mainWindow) {
        mainWindow.show(); // Ensure window is visible

        // If window is ready (not loading), send immediately
        if (!mainWindow.webContents.isLoading()) {
          mainWindow.webContents.send('auth-token', token);
          pendingToken = null; // Consumed
        }
      }
    } else {
      log.warn("Deep link received but no token found");
    }
  } catch (e) {
    log.error("Failed to process deep link", e);
  }
}

ipcMain.on('show-loading', () => {
  if (!loadingWindow) {
    createLoadingScreen();
  }
});

ipcMain.on('hide-loading', () => {
  if (loadingWindow) {
    loadingWindow.close();
  }
});

// Allow opening external login URLs
ipcMain.on('open-external-url', (event, urlStr) => {
  require('electron').shell.openExternal(urlStr);
});


// --- NEXT.JS CUSTOM SERVER SETUP ---
const nextApp = next({ dev: isDev, dir: __dirname });
const handle = nextApp.getRequestHandler();
let nextServerPromise;

function startNextServer() {
  if (nextServerPromise) return nextServerPromise;

  nextServerPromise = new Promise((resolve, reject) => {
    nextApp.prepare().then(() => {
      const server = http.createServer((req, res) => {
        const parsedUrl = url.parse(req.url, true);
        handle(req, res, parsedUrl);
      });

      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const port = address.port;
        console.log(`> Next.js server ready on http://127.0.0.1:${port}`);
        resolve({ server, port });
      });

      localServer = server; // Keep reference to close later
    }).catch(err => {
      console.error("Error preparing Next.js app:", err);
      reject(err);
    });
  });
  return nextServerPromise;
}

async function createWindow() {
  // Start server first if production or consistent dev usage
  let serverPort = 9002; // default dev port

  if (!isDev) {
    try {
      const { port } = await startNextServer();
      serverPort = port;
    } catch (e) {
      console.error("Failed to start Next.js server", e);
      return;
    }
  }

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false, // Do not show initially
    frame: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  const loadUrl = isDev ? "http://localhost:9002" : `http://127.0.0.1:${serverPort}`;
  console.log(`Loading URL: ${loadUrl}`);
  mainWindow.loadURL(loadUrl);

  if (isDev) {
    mainWindow.webContents.openDevTools();
  }
}

// IPC Handlers
ipcMain.on('app-ready', () => {
  if (loadingWindow) {
    loadingWindow.close();
  }
  mainWindow.show();

  // Send any pending token that was received during startup
  if (pendingToken) {
    log.info("Sending pending auth token to renderer");
    mainWindow.webContents.send('auth-token', pendingToken);
    pendingToken = null;
  }
});

ipcMain.handle("login", async (event, { credentials, brokerId }) => {
  const broker = getBroker(brokerId);
  const result = await broker.login(credentials);
  if (result.success) {
    store.set("credentials", credentials); // Keep mechanism for "current" credentials
    store.set("token", result.token);

    // Save to broker-specific storage
    if (brokerId) {
      store.set(`broker_credentials.${brokerId}`, credentials);
    }

    result.refreshedItems = await broker.fetchMasterContract();
  }
  return result;
});

ipcMain.handle("get-credentials", (event, brokerId) => {
  if (brokerId) {
    return store.get(`broker_credentials.${brokerId}`);
  }
  return store.get("credentials");
});

ipcMain.handle("refresh-items", async (event, brokerId) => {
  console.log(`[IPC] refresh-items called. RAW brokerId: '${brokerId}' (Type: ${typeof brokerId})`);
  console.log(`[IPC] Available brokers: ${Object.keys(brokers).join(', ')}`);

  const broker = getBroker(brokerId);
  console.log(`[IPC] Selected broker: ${broker ? broker.name : 'None'}`);

  if (!broker) {
    console.error("[IPC] CRITICAL: Broker is null/undefined!");
    return [];
  }

  return await broker.fetchMasterContract();
});

ipcMain.handle("download-intraday", async (event, { watchlist }) => {
  try {
    console.log("Starting Intraday Download...");

    if (!watchlist || !watchlist.items || watchlist.items.length === 0) {
      throw new Error("Watchlist is empty.");
    }

    // Determine broker from watchlist or default
    const broker = getBroker(watchlist.brokerId);

    const credentials = store.get('credentials');
    if (!credentials || !credentials.rootFolder) {
      throw new Error("Root folder not configured in credentials.");
    }
    const backfillPath = path.join(credentials.rootFolder, "data_backfill");

    // Clone and prepare items with trading symbols
    const itemsToProcess = JSON.parse(JSON.stringify(watchlist.items));
    itemsToProcess.forEach(item => {
      item.trading_symbol = broker.getTradingSymbol(item);
    });

    // Create directory if it doesn't exist
    fs.mkdirSync(backfillPath, { recursive: true });

    // Trigger the fetcher
    await broker.fetchIntradayData(itemsToProcess, backfillPath);

    return { success: true };

  } catch (error) {
    console.error("Intraday download failed:", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("clear-store", () => {
  store.clear();
  return { success: true, message: "Credentials cleared." };
});

ipcMain.handle("export-watchlist-csv", (event, { watchlist, filename }) => {
  try {
    const csvData = convertToCSV(watchlist);
    const credentials = store.get('credentials');
    const exportPath = credentials && credentials.rootFolder ? credentials.rootFolder : app.getPath('desktop');
    const filePath = path.join(exportPath, filename);
    fs.writeFileSync(filePath, csvData);
    return { success: true, path: filePath };
  } catch (error) {
    console.error("Failed to export watchlist to CSV", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle("save-access-token", () => {
  try {
    const token = store.get('token');
    if (!token) {
      throw new Error("No access token found in store.");
    }
    const credentials = store.get('credentials');
    const exportPath = credentials && credentials.rootFolder ? credentials.rootFolder : app.getPath('desktop');
    const filePath = path.join(exportPath, 'access_token.txt');
    console.log("Access Token saved in file in ", exportPath);
    fs.writeFileSync(filePath, token);
    return { success: true, path: filePath };
  } catch (error) {
    console.error("Failed to save access token", error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('select-folder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    properties: ['openDirectory']
  });
  if (canceled) {
    return;
  } else {
    return filePaths[0];
  }
});
ipcMain.handle('save-credentials', async (event, credentials) => {
  try {
    console.log('Main Process: Received credentials to save:', credentials);
    // Add your logic here to save the credentials securely
    // For example, using electron-store:
    // store.set('user-credentials', credentials);

    return { success: true }; // Acknowledge that the save was successful
  } catch (error) {
    console.error('Failed to save credentials:', error);
    return { success: false, error: error.message };
  }
});
ipcMain.handle("export-watchlist-json", async (event, { watchlist, filename }) => {

  try {
    store.set('last-active-watchlist', watchlist);

    const broker = getBroker(watchlist.brokerId);

    watchlist['items'].forEach(item => {

      const symbol = broker.getTradingSymbol(item);
      item.trading_symbol = symbol;
    });

    console.log("Finished processing watchlist with COM object.");
    const jsonData = convertToJson(watchlist);
    const credentials = store.get('credentials');
    const exportPath = credentials && credentials.rootFolder ? credentials.rootFolder : app.getPath('desktop');
    const filePath = path.join(exportPath, filename);
    const backfillPath = path.join(exportPath, "data_backfill");
    try {
      // Ensure the root data directory exists before starting
      fs.mkdirSync(backfillPath, { recursive: true });
      console.log('info', `Data will be saved in '${backfillPath}' directory.`);

      const broker = getBroker(watchlist.brokerId);

      // Call the main function with the list of items and the root path.
      await broker.fetchHistoricalData(watchlist['items'], backfillPath);
      await broker.fetchIntradayData(watchlist['items'], backfillPath);
    } catch (error) {
      console.log('error', `An unexpected top-level error occurred: ${error.stack}`);
    }

    fs.writeFileSync(filePath, jsonData);
    sendToPipe("MyTestPipe", "Final");
    console.log(`Watchlist successfully saved to ${filePath}`);
    // --- Part 3: Return success ---
    return { success: true, path: filePath, message: 'Watchlist processed and exported successfully.' };

  } catch (error) {
    console.error("An error occurred during watchlist processing:", error);
    return { success: false, error: error.message };
  }

});
// Window Controls
ipcMain.on('minimize-window', () => {
  if (mainWindow) {
    mainWindow.minimize();
  }
});

ipcMain.on('maximize-window', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.on('close-window', () => {
  if (mainWindow) {
    mainWindow.close();
  }
});
app.whenReady().then(() => {
  if (process.platform === 'win32') {
    // Check for deep link on startup
    const urlStr = process.argv.find(arg => arg.startsWith(`${PROTOCOL}://`));
    if (urlStr) {
      handleDeepLink(urlStr);
    }
  }
  createLoadingScreen(); // Call the acreen first
  createWindow();
});
app.on("before-quit", async (event) => {
  if (isQuitting) {
    return;
  }
  event.preventDefault(); // Prevent the app from quitting immediately
  isQuitting = true;

  console.log("Preparing to quit. Starting background data backfill...");

  // Close all windows to give a visual indication that the app is closing
  BrowserWindow.getAllWindows().forEach(window => window.destroy());

  try {
    // 1. Retrieve the last known watchlist and credentials from the store
    const watchlist = store.get('last-active-watchlist');
    const credentials = store.get('credentials');

    // 2. Check if we have the necessary data to proceed
    if (!watchlist || !watchlist.items || watchlist.items.length === 0) {
      console.log("No watchlist found or watchlist is empty. Skipping backfill.");
      app.quit(); // Exit without doing anything
      return;
    }

    if (!credentials || !credentials.rootFolder) {
      console.error("Root folder not configured in credentials. Cannot perform backfill.");
      app.quit(); // Exit if config is missing
      return;
    }

    // 3. Construct the path for backfill data
    const backfillPath = path.join(credentials.rootFolder, "data_backfill");

    // Ensure the directory exists
    fs.mkdirSync(backfillPath, { recursive: true });
    console.log(`Data backfill will be saved in '${backfillPath}' directory.`);

    // 4. Execute the backfill operation
    console.log(`Starting backfill for ${watchlist.items.length} items...`);
    const broker = getBroker(watchlist.brokerId);
    await broker.fetchIntradayData(watchlist.items, backfillPath);
    console.log("Background data backfill finished successfully.");

  } catch (error) {
    console.error('An error occurred during the pre-quit backfill process:', error.stack);
  } finally {
    console.log("Exiting application.");
    if (localServer) {
      localServer.close();
    }
    app.quit(); // Force the app to quit now
  }
});