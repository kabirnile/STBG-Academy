'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('stbgConnect', {
  verifyAndConnect: (domain) => ipcRenderer.invoke('stbg:verify-and-connect', domain),
  openExternal: (url) => ipcRenderer.invoke('stbg:open-external', url),
  winMinimize: () => ipcRenderer.send('stbg:win-minimize'),
  winToggleMaximize: () => ipcRenderer.send('stbg:win-toggle-maximize'),
  winClose: () => ipcRenderer.send('stbg:win-close'),
  getOfficialWebsite: () => ipcRenderer.invoke('stbg:get-website'),
});
