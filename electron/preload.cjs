const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('daymark', {
  googleSignIn: (origin,key) => ipcRenderer.invoke('daymark:google-sign-in',origin,key),
  cancelGoogle: () => ipcRenderer.invoke('daymark:cancel-google'),
  openWorkspace:(id,adopt)=>ipcRenderer.invoke('daymark:workspace',id,adopt),
  workspaceBackup:id=>ipcRenderer.invoke('daymark:workspace-backup',id),
  workspaceRestore:(id,digest,data)=>ipcRenderer.invoke('daymark:workspace-restore',id,digest,data),
  apply: action => ipcRenderer.invoke('daymark:apply',action),
  widgetSize:(phase,edge)=>ipcRenderer.invoke('daymark:widget-size',phase,edge),
  edgeWidget: command => ipcRenderer.invoke('daymark:edge-widget',command),
  openMain: day => ipcRenderer.invoke('daymark:open-main',day),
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