const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  isElectron: true,

  saveFile: (opts) => ipcRenderer.invoke('havoc:save-file', opts),
  openFile: (opts) => ipcRenderer.invoke('havoc:open-file', opts),
  showInFolder: (filePath) => ipcRenderer.invoke('havoc:show-in-folder', filePath),

  storageWrite: (opts) => ipcRenderer.invoke('havoc:storage-write', opts),
  storageRead: (opts) => ipcRenderer.invoke('havoc:storage-read', opts),
  storageExists: (opts) => ipcRenderer.invoke('havoc:storage-exists', opts),
  getStorageDir: () => ipcRenderer.invoke('havoc:storage-dir'),

  syncGetLocalIp: () => ipcRenderer.invoke('havoc:sync-get-local-ip'),
  syncStartHost: (opts) => ipcRenderer.invoke('havoc:sync-start-host', opts),
  syncUpdateHost: (opts) => ipcRenderer.invoke('havoc:sync-update-host', opts),
  syncPublishDelta: (opts) => ipcRenderer.invoke('havoc:sync-publish-delta', opts),
  syncStopHost: () => ipcRenderer.invoke('havoc:sync-stop-host'),

  onSyncPayloadReceived: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('havoc-sync-payload', handler);
    return () => ipcRenderer.removeListener('havoc-sync-payload', handler);
  },

  onSyncDeltaReceived: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('havoc-sync-delta', handler);
    return () => ipcRenderer.removeListener('havoc-sync-delta', handler);
  },

  onPhotoSignalReceived: (cb) => {
    const handler = (_event, signal) => cb(signal);
    ipcRenderer.on('havoc-photo-signal', handler);
    return () => ipcRenderer.removeListener('havoc-photo-signal', handler);
  },

  onMenuAction: (cb) => {
    const handler = (_event, action) => cb(action);
    ipcRenderer.on('havoc-menu-action', handler);
    return () => ipcRenderer.removeListener('havoc-menu-action', handler);
  },
});
