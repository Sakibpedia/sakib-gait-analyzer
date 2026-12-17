/* Sakib Gait Analyzer — Electron main process */
const { app, BrowserWindow, protocol, ipcMain, dialog, Menu, session, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const APP_ROOT = path.join(__dirname, '..');
const RENDERER_DIR = path.join(APP_ROOT, 'app');

const argv = process.argv.slice(1);
function argValue(name) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
}
const AUTOTEST = argv.includes('--autotest') || process.env.SAKIB_AUTOTEST === '1';
const TEST_VIDEO = argValue('--video') || process.env.SAKIB_TEST_VIDEO || '';
const TEST_OUT = argValue('--out') || process.env.SAKIB_TEST_OUT || '';
const TEST_SHOT = argValue('--shot') || process.env.SAKIB_TEST_SHOT || '';

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
}]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.task': 'application/octet-stream',
  '.wasm': 'application/wasm'
};

let mainWin = null;

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      let p = decodeURIComponent(url.pathname);
      if (!p || p === '/') p = '/index.html';
      const filePath = path.normalize(path.join(RENDERER_DIR, p));
      if (!filePath.startsWith(RENDERER_DIR)) return new Response('Forbidden', { status: 403 });
      const data = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      return new Response(data, {
        status: 200,
        headers: {
          'content-type': MIME[ext] || 'application/octet-stream',
          'access-control-allow-origin': '*',
          'cache-control': 'no-cache'
        }
      });
    } catch (e) {
      return new Response('Not found', { status: 404 });
    }
  });
}

function createWindow(opts) {
  opts = opts || {};
  const show = opts.show !== false;
  const win = new BrowserWindow({
    width: opts.width || 1440,
    height: opts.height || 930,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: '#070d19',
    title: 'Sakib Gait Analyzer',
    icon: path.join(APP_ROOT, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: show,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      webSecurity: true
    }
  });
  win.once('ready-to-show', () => { if (show) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  return win;
}

function setupPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, callback) => {
    callback(['media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'pointerLock'].includes(permission));
  });
  ses.setPermissionCheckHandler((wc, permission) => ['media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'pointerLock'].includes(permission));
}

function setupIpc() {
  ipcMain.handle('pdf:save', async (event, opts) => {
    opts = opts || {};
    const win = BrowserWindow.fromWebContents(event.sender);
    if (AUTOTEST && process.env.SAKIB_TEST_PDF) {
      try {
        const data = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4', margins: { marginType: 'default' } });
        await fs.promises.writeFile(process.env.SAKIB_TEST_PDF, data);
        return { ok: true, path: process.env.SAKIB_TEST_PDF };
      } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
    }
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save Sakib Gait Report as PDF',
      defaultPath: path.join(app.getPath('documents'), opts.defaultName || 'Sakib_Gait_Report.pdf'),
      filters: [{ name: 'PDF document', extensions: ['pdf'] }]
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    try {
      const data = await win.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize: 'A4',
        margins: { marginType: 'default' }
      });
      await fs.promises.writeFile(filePath, data);
      return { ok: true, path: filePath };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('print', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return await new Promise((resolve) => {
      win.webContents.print({ printBackground: true, silent: false }, (success, failureReason) => {
        resolve({ ok: success, error: success ? null : failureReason });
      });
    });
  });

  ipcMain.handle('file:save', async (event, opts) => {
    opts = opts || {};
    const win = BrowserWindow.fromWebContents(event.sender);
    if (AUTOTEST && process.env.SAKIB_TEST_PDF) {
      const out = path.join(path.dirname(process.env.SAKIB_TEST_PDF), opts.defaultName || 'out.bin');
      try {
        if (opts.encoding === 'base64') await fs.promises.writeFile(out, Buffer.from(String(opts.data || ''), 'base64'));
        else await fs.promises.writeFile(out, String(opts.data === undefined ? '' : opts.data), 'utf8');
        return { ok: true, path: out };
      } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
    }
    const ext = path.extname(opts.defaultName || '').replace('.', '') || 'txt';
    const filters = [];
    if (ext === 'json') filters.push({ name: 'JSON data', extensions: ['json'] });
    else if (ext === 'csv') filters.push({ name: 'CSV data', extensions: ['csv'] });
    else if (ext === 'pdf') filters.push({ name: 'PDF document', extensions: ['pdf'] });
    filters.push({ name: 'All files', extensions: ['*'] });
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: opts.title || 'Save file',
      defaultPath: path.join(app.getPath('documents'), opts.defaultName || 'sakib_gait_export.txt'),
      filters: filters
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    try {
      if (opts.encoding === 'base64') await fs.promises.writeFile(filePath, Buffer.from(String(opts.data || ''), 'base64'));
      else await fs.promises.writeFile(filePath, String(opts.data === undefined ? '' : opts.data), 'utf8');
      return { ok: true, path: filePath };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('app:info', async () => ({ version: app.getVersion(), platform: process.platform, electron: process.versions.electron }));

  /* ---- test harness only ---- */
  ipcMain.handle('test:readFile', async (event, filePath) => {
    if (!AUTOTEST) throw new Error('not available');
    return fs.readFileSync(filePath).toString('base64');
  });
  ipcMain.handle('test:result', async (event, payload) => {
    if (!AUTOTEST) return false;
    const win = BrowserWindow.fromWebContents(event.sender);
    try {
      if (TEST_OUT) fs.writeFileSync(TEST_OUT, JSON.stringify(payload, null, 2), 'utf8');
      if (TEST_SHOT && win) {
        await new Promise(r => setTimeout(r, 900));
        const img = await win.webContents.capturePage();
        const png = img.toPNG();
        fs.writeFileSync(TEST_SHOT, png);
        /* also save a second screenshot of the report scrolled down */
        await win.webContents.executeJavaScript('window.scrollTo(0, 900); document.getElementById("reportScroll").scrollIntoView(); window.scrollBy(0, 950); true');
        await new Promise(r => setTimeout(r, 500));
        const img2 = await win.webContents.capturePage();
        fs.writeFileSync(TEST_SHOT.replace(/\.png$/i, '_2.png'), img2.toPNG());
        for (let k = 3; k <= 14; k++) {
          await win.webContents.executeJavaScript('window.scrollBy(0, 880); true');
          await new Promise(r => setTimeout(r, 300));
          const imgK = await win.webContents.capturePage();
          fs.writeFileSync(TEST_SHOT.replace(/\.png$/i, '_' + k + '.png'), imgK.toPNG());
        }
      }
    } catch (e) {
      try { if (TEST_OUT) fs.writeFileSync(TEST_OUT, JSON.stringify({ ok: false, harnessError: String(e && e.stack || e) }, null, 2)); } catch (e2) { /* ignore */ }
    }
    setTimeout(() => app.quit(), 300);
    return true;
  });
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'New Analysis', accelerator: 'CmdOrCtrl+N', click: () => mainWin && mainWin.webContents.executeJavaScript('document.querySelector(\'.nav-btn[data-view=analyze]\').click()') },
        { type: 'separator' },
        { label: 'Exit', accelerator: 'Alt+F4', role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Analyze', click: () => mainWin && mainWin.webContents.executeJavaScript('document.querySelector(\'.nav-btn[data-view=analyze]\').click()') },
        { label: 'Sakib Gait Report', click: () => mainWin && mainWin.webContents.executeJavaScript('document.querySelector(\'.nav-btn[data-view=report]\').click()') },
        { label: 'History', click: () => mainWin && mainWin.webContents.executeJavaScript('document.querySelector(\'.nav-btn[data-view=history]\').click()') },
        { label: 'Guide', click: () => mainWin && mainWin.webContents.executeJavaScript('document.querySelector(\'.nav-btn[data-view=guide]\').click()') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        { label: 'About Sakib Gait Analyzer', click: () => {
          dialog.showMessageBox(mainWin, {
            type: 'info', title: 'Sakib Gait Analyzer', message: 'Sakib Gait Analyzer ' + app.getVersion(),
            detail: 'AI video-based gait and movement pattern analysis for physiotherapy and clinical assessment.\n\nCopyright © 2026 S M Nazmuz Sakib. All rights reserved.\nInspired by the undergraduate thesis of S M Nazmuz Sakib — "Comparing Artificial Intelligence Models for Video-Based Gait and Movement Pattern Analysis".\n\nAll processing runs on-device and offline. The Sakib Gait Report supports — and does not replace — assessment by a qualified clinician.'
          });
        } }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!AUTOTEST && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); } });
  app.whenReady().then(() => {
    registerAppProtocol();
    setupPermissions();
    setupIpc();
    buildMenu();
    if (AUTOTEST) {
      mainWin = createWindow({ width: 1120, height: 1500, show: process.env.SAKIB_TEST_HIDE !== '1' });
      mainWin.loadURL('app://bundle/index.html?autotest=1&dump=1' + (process.env.SAKIB_SAVE_FIGS === '1' ? '&figs=1' : '') + (process.env.SAKIB_TEST_PDF ? '&pdf=' + (process.env.SAKIB_TEST_PDF_MODE || '1') : '') + '&video=' + encodeURIComponent(TEST_VIDEO));
    } else {
      mainWin = createWindow({});
      mainWin.loadURL('app://bundle/index.html');
    }
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) { mainWin = createWindow({}); mainWin.loadURL('app://bundle/index.html'); } });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
