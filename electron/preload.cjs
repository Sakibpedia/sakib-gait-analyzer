/* Sakib Gait Analyzer — preload bridge (context-isolated) */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sakib', {
  platform: 'electron',
  savePdf: (defaultName) => ipcRenderer.invoke('pdf:save', { defaultName }),
  print: () => ipcRenderer.invoke('print'),
  saveFile: (defaultName, data, opts) => ipcRenderer.invoke('file:save', Object.assign({ defaultName, data }, opts || {})),
  info: () => ipcRenderer.invoke('app:info'),
  readFileBase64: (filePath) => ipcRenderer.invoke('test:readFile', filePath),
  testResult: (payload) => ipcRenderer.invoke('test:result', payload)
});
