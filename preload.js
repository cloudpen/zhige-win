// 预加载脚本：通过 contextBridge 向渲染进程暴露最小化的文件系统与窗口 API
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (cb) => {
  const listener = (_e, ...args) => cb(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('zhige', {
  info: () => ipcRenderer.invoke('app:info'),
  loadStore: () => ipcRenderer.invoke('store:load'),
  saveStore: (data) => ipcRenderer.invoke('store:save', data),

  readDir: (dir) => ipcRenderer.invoke('fs:readDir', dir),
  stat: (p) => ipcRenderer.invoke('fs:stat', p),
  exists: (p) => ipcRenderer.invoke('fs:exists', p),
  dirSize: (p) => ipcRenderer.invoke('fs:dirSize', p),
  open: (p) => ipcRenderer.invoke('fs:open', p),
  openWith: (p) => ipcRenderer.invoke('fs:openWith', p),
  reveal: (p) => ipcRenderer.invoke('fs:reveal', p),
  terminal: (dir) => ipcRenderer.invoke('fs:terminal', dir),
  openExternal: (url) => ipcRenderer.invoke('fs:openExternal', url),

  pickFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  pickOneFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),

  mkdir: (dir) => ipcRenderer.invoke('fs:mkdir', dir),
  rename: (p, newName) => ipcRenderer.invoke('fs:rename', p, newName),
  move: (paths, destDir) => ipcRenderer.invoke('fs:move', paths, destDir),
  copy: (paths, destDir) => ipcRenderer.invoke('fs:copy', paths, destDir),
  zip: (paths, targetZip) => ipcRenderer.invoke('fs:zip', paths, targetZip),
  zipPreview: (zipPath) => ipcRenderer.invoke('fs:zipPreview', zipPath),
  unzip: (zipPath, mode) => ipcRenderer.invoke('fs:unzip', zipPath, mode),

  trashList: () => ipcRenderer.invoke('trash:list'),
  trashPut: (paths) => ipcRenderer.invoke('trash:put', paths),
  trashRestore: (ids) => ipcRenderer.invoke('trash:restore', ids),
  trashPurge: (ids) => ipcRenderer.invoke('trash:purge', ids),
  trashEmpty: () => ipcRenderer.invoke('trash:empty'),

  textPreview: (p, maxBytes) => ipcRenderer.invoke('fs:textPreview', p, maxBytes),
  thumb: (p, size) => ipcRenderer.invoke('fs:thumb', p, size),
  archiveExpand: (p) => ipcRenderer.invoke('archive:expand', p),
  createFile: (dir, name, payload) => ipcRenderer.invoke('fs:createFile', dir, name, payload),
  clipboardText: () => ipcRenderer.invoke('fs:clipboardText'),
  setClipboardText: (t) => ipcRenderer.invoke('fs:setClipboardText', t),
  completePath: (input) => ipcRenderer.invoke('path:complete', input),
  resolvePath: (input) => ipcRenderer.invoke('path:resolve', input),

  searchStart: (taskId, payload) => ipcRenderer.invoke('search:start', taskId, payload),
  searchCancel: (taskId) => ipcRenderer.invoke('search:cancel', taskId),
  onSearchBatch: on('search:batch'),
  onSearchDone: on('search:done'),

  logList: () => ipcRenderer.invoke('log:list'),
  logAppend: (entry) => ipcRenderer.invoke('log:append', entry),
  logClear: () => ipcRenderer.invoke('log:clear'),

  winMinimize: () => ipcRenderer.invoke('win:minimize'),
  winToggleMax: () => ipcRenderer.invoke('win:toggleMax'),
  winClose: () => ipcRenderer.invoke('win:close'),
  winIsMax: () => ipcRenderer.invoke('win:isMax'),
  setTitle: (t) => ipcRenderer.invoke('win:setTitle', t),
  onWinState: on('win:state'),
  onOpenFolder: on('app:openFolder'),
  debugShot: (out) => ipcRenderer.invoke('debug:shot', out),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return null; } },
  testDir: () => ipcRenderer.invoke('debug:testDir'),

  // v2.7.0：目录卡片独立窗口
  standaloneOpen: (payload) => ipcRenderer.invoke('standalone:open', payload),
  standaloneCommand: (cmd) => ipcRenderer.invoke('standalone:command', cmd),
  standaloneClose: () => ipcRenderer.invoke('standalone:close'),
  standaloneSetChrome: (opts) => ipcRenderer.invoke('standalone:set-chrome', opts),
  standalonePreview: (opts) => ipcRenderer.invoke('standalone:preview', opts),
  standaloneSetTitle: (title) => ipcRenderer.invoke('standalone:set-title', title),
  onStandaloneInit: on('standalone:init'),
  onStandaloneClosed: on('standalone:closed'),
});