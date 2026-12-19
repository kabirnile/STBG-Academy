'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stbgOffline', {
  retry: () => ipcRenderer.invoke('stbg:offline-retry'),
  switchDomain: () => ipcRenderer.invoke('stbg:switch-domain'),
  openExternal: (url) => ipcRenderer.invoke('stbg:open-external', url),
});
