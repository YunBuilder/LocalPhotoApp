const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  onImport: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:import', handler)
    return () => ipcRenderer.removeListener('menu:import', handler)
  },
  onSettings: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:settings', handler)
    return () => ipcRenderer.removeListener('menu:settings', handler)
  }
})
