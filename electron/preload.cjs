const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('daymark', {
  apply: action => ipcRenderer.invoke('daymark:apply',action),
  moveWidgets: phase => ipcRenderer.invoke('daymark:move-widgets',phase),
  openMain: day => ipcRenderer.invoke('daymark:open-main',day),
  testReminder: () => ipcRenderer.invoke('daymark:test-reminder'),
  openToday: () => ipcRenderer.invoke('daymark:open-today'),
  onShowToday: callback => {
    const listener = (_event,day) => callback(day);
    ipcRenderer.on('daymark:show-today',listener);
    return () => ipcRenderer.removeListener('daymark:show-today',listener);
  },
  exportReport: png => ipcRenderer.invoke('daymark:export',png),
  onShowSettings: callback => {
    const listener = () => callback();
    ipcRenderer.on('daymark:show-settings',listener);
    return () => ipcRenderer.removeListener('daymark:show-settings',listener);
  },
  subscribe: callback => {
    const listener = () => callback();
    ipcRenderer.on('daymark:refresh',listener);
    return () => ipcRenderer.removeListener('daymark:refresh',listener);
  }
});