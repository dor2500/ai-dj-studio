const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const AUDIO_EXT = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.opus', '.webm']);
const SELFTEST = process.argv.includes('--selftest');
let win;

function audioArgs(argv) {
  return argv.filter(a => AUDIO_EXT.has(path.extname(a).toLowerCase()) && fs.existsSync(a));
}

function listAudio(dir, depth = 0, out = []) {
  if (depth > 5 || out.length > 8000) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!e.name.startsWith('.')) listAudio(p, depth + 1, out); }
    else if (AUDIO_EXT.has(path.extname(e.name).toLowerCase())) {
      try { const st = fs.statSync(p); out.push({ path: p, name: e.name, size: st.size, mtime: st.mtimeMs }); } catch {}
    }
  }
  return out;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1200, minHeight: 760,
    backgroundColor: '#0d0f12',
    title: 'AI DJ Studio',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: !SELFTEST || process.argv.includes('--show'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });
  Menu.setApplicationMenu(null);
  const q = SELFTEST ? { selftest: '1' } : {};
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: q });
  win.webContents.on('did-finish-load', () => {
    const files = audioArgs(process.argv.slice(1));
    if (files.length) win.webContents.send('open-files', files.map(p => ({ path: p, name: path.basename(p) })));
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { folder: r.filePaths[0], files: listAudio(r.filePaths[0]) };
});
ipcMain.handle('list-folder', (e, dir) => fs.existsSync(dir) ? { folder: dir, files: listAudio(dir) } : null);
ipcMain.handle('pick-files', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: [...AUDIO_EXT].map(x => x.slice(1)) }]
  });
  if (r.canceled) return [];
  return r.filePaths.map(p => { const st = fs.statSync(p); return { path: p, name: path.basename(p), size: st.size, mtime: st.mtimeMs }; });
});
ipcMain.handle('read-file', async (e, p) => {
  const b = await fs.promises.readFile(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
});
ipcMain.handle('read-head', async (e, p) => {
  // first 256 KB + last 128 bytes: enough for ID3v2 / ID3v1 tags
  const fh = await fs.promises.open(p, 'r');
  try {
    const st = await fh.stat();
    const n = Math.min(st.size, 262144);
    const head = Buffer.alloc(n); await fh.read(head, 0, n, 0);
    const tail = Buffer.alloc(Math.min(128, st.size)); await fh.read(tail, 0, tail.length, st.size - tail.length);
    const all = Buffer.concat([head, tail]);
    return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength);
  } finally { await fh.close(); }
});
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('open-url', (e, url) => { if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url); });
ipcMain.handle('save-file', async (e, { data, defaultName, filters }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('music'), defaultName), filters });
  if (r.canceled || !r.filePath) return null;
  await fs.promises.writeFile(r.filePath, Buffer.from(data));
  return r.filePath;
});
ipcMain.handle('reveal', (e, p) => shell.showItemInFolder(p));
ipcMain.handle('music-dir', () => app.getPath('music'));

// ---- self test (used during development: loads test tracks, mixes, exports, screenshots) ----
ipcMain.handle('selftest-info', () => {
  const dir = path.join(__dirname, 'test-audio');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.wav')).sort().map(f => path.join(dir, f)) : [];
  return { files, out: path.join(__dirname, 'test-out') };
});
ipcMain.handle('selftest-write', async (e, { name, data }) => {
  const dir = path.join(__dirname, 'test-out');
  fs.mkdirSync(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, name), typeof data === 'string' ? data : Buffer.from(data));
  return true;
});
ipcMain.handle('selftest-shot', async (e, name) => {
  const img = await win.webContents.capturePage();
  const dir = path.join(__dirname, 'test-out');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), img.toPNG());
  return true;
});
ipcMain.handle('selftest-quit', (e, code) => { app.exit(code || 0); });

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const lock = SELFTEST || app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', (e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const files = audioArgs(argv);
    if (files.length) win.webContents.send('open-files', files.map(p => ({ path: p, name: path.basename(p) })));
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
