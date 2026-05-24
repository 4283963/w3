const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  selectImage: () => ipcRenderer.invoke('select-image'),
  getServerPort: () => ipcRenderer.invoke('get-server-port'),
  toggleTransparency: (enabled) =>
    ipcRenderer.invoke('toggle-transparency', enabled),
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
});
