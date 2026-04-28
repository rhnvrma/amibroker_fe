const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electron", {
  isElectron: true,
  send: (channel, data) => ipcRenderer.send(channel, data),
  login: (args) => ipcRenderer.invoke("login", args),
  getCredentials: (brokerId) => ipcRenderer.invoke("get-credentials", brokerId),
  refreshItems: (brokerId) => ipcRenderer.invoke("refresh-items", brokerId),
  clearStore: () => ipcRenderer.invoke("clear-store"),
  exportWatchlistCsv: (watchlist, filename) => ipcRenderer.invoke("export-watchlist-csv", { watchlist, filename }),
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  saveCredentials: (data) => ipcRenderer.invoke('save-credentials', data),
  saveAccessToken: () => ipcRenderer.invoke('save-access-token'),
  exportWatchlistJson: (watchlist, filename) => ipcRenderer.invoke("export-watchlist-json", { watchlist, filename }),
  minimizeWindow: () => ipcRenderer.send('minimize-window'),
  maximizeWindow: () => ipcRenderer.send('maximize-window'),
  closeWindow: () => ipcRenderer.send('close-window'),
  downloadIntraday: (payload) => ipcRenderer.invoke("download-intraday", payload),
  showLoading: () => ipcRenderer.send('show-loading'),
  hideLoading: () => ipcRenderer.send('hide-loading'),

  // Events
  on: (channel, func) => {
    const subscription = (event, ...args) => func(...args);
    ipcRenderer.on(channel, subscription);
    return () => ipcRenderer.removeListener(channel, subscription);
  }
});