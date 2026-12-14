const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stremioPlusDesktop', {
    list: () => ipcRenderer.invoke('downloads:list'),
    onUpdate: (callback) => {
        const handler = (_event, data) => callback(data);
        ipcRenderer.on('downloads:update', handler);
        return () => ipcRenderer.removeListener('downloads:update', handler);
    },
    remove: (id, deleteFile) => ipcRenderer.invoke('downloads:remove', id, deleteFile),
    show: (id) => ipcRenderer.invoke('downloads:show', id),
    getFolder: () => ipcRenderer.invoke('downloads:getFolder'),
    chooseFolder: () => ipcRenderer.invoke('downloads:chooseFolder'),
    getEngine: () => ipcRenderer.invoke('engine:get'),
    setEngine: (mode) => ipcRenderer.invoke('engine:set', mode),
    installUpdate: () => ipcRenderer.invoke('update:install'),
    localUrl: (id) => `http://127.0.0.1:47832/local/${id}`
});
