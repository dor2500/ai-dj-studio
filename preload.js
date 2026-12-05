const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('host', {
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  listFolder: dir => ipcRenderer.invoke('list-folder', dir),
  pickFiles: () => ipcRenderer.invoke('pick-files'),
  readFile: p => ipcRenderer.invoke('read-file', p),
  readHead: p => ipcRenderer.invoke('read-head', p),
  version: () => ipcRenderer.invoke('version'),
  openUrl: u => ipcRenderer.invoke('open-url', u),
  saveFile: (data, defaultName, filters) => ipcRenderer.invoke('save-file', { data, defaultName, filters }),
  reveal: p => ipcRenderer.invoke('reveal', p),
  pathForFile: f => { try { return webUtils.getPathForFile(f); } catch { return ''; } },
  onOpenFiles: cb => ipcRenderer.on('open-files', (e, files) => cb(files)),
  selftest: {
    info: () => ipcRenderer.invoke('selftest-info'),
    write: (name, data) => ipcRenderer.invoke('selftest-write', { name, data }),
    shot: name => ipcRenderer.invoke('selftest-shot', name),
    quit: code => ipcRenderer.invoke('selftest-quit', code)
  }
});
