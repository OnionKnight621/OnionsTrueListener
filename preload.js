const { contextBridge, ipcRenderer } = require('electron');

// IPC bridge: renderer (audio/UI) <-> main (GPU transcription, hotkey, paste).
contextBridge.exposeInMainWorld('whisper', {
  // arrayBuffer: PCM 16-bit mono 16kHz; language: 'uk' | 'en' | 'auto' -> { text, language, ms }
  transcribe: (arrayBuffer, language) =>
    ipcRenderer.invoke('whisper:transcribe', arrayBuffer, language),
});

contextBridge.exposeInMainWorld('cleanup', {
  info: () => ipcRenderer.invoke('cleanup:info'),
  setEnabled: (on) => ipcRenderer.invoke('cleanup:setEnabled', on),
  run: (text) => ipcRenderer.invoke('cleanup:run', text),
});

contextBridge.exposeInMainWorld('glossary', {
  apply: (text) => ipcRenderer.invoke('glossary:apply', text),
  info: () => ipcRenderer.invoke('glossary:info'),
  reload: () => ipcRenderer.invoke('glossary:reload'),
  open: () => ipcRenderer.invoke('glossary:open'),
});

// Not named "history": that would clash with the browser's window.history.
contextBridge.exposeInMainWorld('dictations', {
  // pcm: PCM 16-bit mono 16kHz; info: { model, language, ms, raw, text }
  add: (pcm, info) => ipcRenderer.invoke('history:add', pcm, info),
  list: () => ipcRenderer.invoke('history:list'),
  mark: (id, bad, note) => ipcRenderer.invoke('history:mark', id, bad, note),
  remove: (id) => ipcRenderer.invoke('history:remove', id),
  openFolder: () => ipcRenderer.invoke('history:openFolder'),
});

contextBridge.exposeInMainWorld('actions', {
  paste: (text) => ipcRenderer.invoke('paste:text', text),
  copy: (text) => ipcRenderer.invoke('app:copy', text),
});

contextBridge.exposeInMainWorld('ptt', {
  onStart: (cb) => ipcRenderer.on('ptt:start', () => cb()),
  onStop: (cb) => ipcRenderer.on('ptt:stop', () => cb()),
});

contextBridge.exposeInMainWorld('hotkey', {
  get: () => ipcRenderer.invoke('hotkey:get'),
  capture: () => ipcRenderer.invoke('hotkey:capture'),
});

contextBridge.exposeInMainWorld('win', {
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
});

contextBridge.exposeInMainWorld('gpu', {
  info: () => ipcRenderer.invoke('gpu:info'),
  onUpdate: (cb) => ipcRenderer.on('gpu:update', (_e, data) => cb(data)),
});

contextBridge.exposeInMainWorld('updates', {
  check: () => ipcRenderer.invoke('updates:check'), // -> { kind: 'update' | 'new' | 'news', id, label, gb } | null
  openNews: (id) => ipcRenderer.invoke('updates:openNews', id), // -> the next offer
  install: (id) => ipcRenderer.invoke('updates:install', id),
  onProgress: (cb) => ipcRenderer.on('updates:progress', (_e, pct) => cb(pct)),
});

contextBridge.exposeInMainWorld('model', {
  list: () => ipcRenderer.invoke('model:list'),
  download: (id) => ipcRenderer.invoke('model:download', id),
  setActive: (id) => ipcRenderer.invoke('model:setActive', id),
  remove: (id) => ipcRenderer.invoke('model:delete', id),
  onProgress: (cb) => ipcRenderer.on('model:progress', (_e, data) => cb(data)),
});
