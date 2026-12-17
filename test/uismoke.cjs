/* Sakib Gait Analyzer — UI smoke test harness (Electron, optional phone-size viewport).
 * Run: ./node_modules/electron/dist/electron.exe test/uismoke.cjs --size 390x844 --out test/out/ui_mobile
 * It loads the same app/ folder that is packed inside the APK and the EXE, checks for
 * console errors, switches every view, loads the AI pose model and saves screenshots. */
const { app, BrowserWindow, protocol, screen } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_ROOT = path.join(__dirname, '..');
const RENDERER_DIR = path.join(APP_ROOT, 'app');
const argv = process.argv.slice(1);
const argValue = (n) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : null; };
const size = (argValue('--size') || '1440x900').split('x').map(Number);
const OUT = argValue('--out') || path.join(APP_ROOT, 'test', 'out', 'ui_smoke');
fs.mkdirSync(OUT, { recursive: true });

protocol.registerSchemesAsPrivileged([{
  scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
}]);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.task': 'application/octet-stream', '.wasm': 'application/wasm' };

const errors = [];
const warnings = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      let p = decodeURIComponent(url.pathname);
      if (!p || p === '/') p = '/index.html';
      const filePath = path.normalize(path.join(RENDERER_DIR, p));
      if (!filePath.startsWith(RENDERER_DIR)) return new Response('Forbidden', { status: 403 });
      const data = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      return new Response(data, { status: 200, headers: { 'content-type': MIME[ext] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-cache' } });
    } catch (e) { return new Response('Not found', { status: 404 }); }
  });

  const wa = screen.getPrimaryDisplay().workAreaSize;
  const winW = Math.min(size[0], wa.width);
  const winH = Math.min(size[1], wa.height - 20);
  const win = new BrowserWindow({
    width: winW, height: winH, show: true, backgroundColor: '#070d19', useContentSize: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    const lvl = (e && e.level) || level;
    const msg = (e && e.message) || message;
    if (lvl === 'error' || lvl === 3) errors.push(msg + ' @ ' + sourceId + ':' + line);
    else if (lvl === 'warning' || lvl === 2) warnings.push(msg);
  });
  win.webContents.on('render-process-gone', (e, d) => errors.push('render-process-gone: ' + JSON.stringify(d)));
  win.webContents.on('did-fail-load', (e, code, desc, url) => errors.push('did-fail-load ' + code + ' ' + desc + ' ' + url));

  const shot = async (name) => {
    await js('window.scrollTo(0, 0); true');
    await sleep(400);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
  };
  const js = (code) => win.webContents.executeJavaScript(code, true);

  const result = { size: winW + 'x' + winH, ok: false, checks: {}, errors, warnings: warnings.slice(0, 10) };
  try {
    await win.loadURL('app://bundle/index.html');
    await sleep(1200);
    result.checks.title = await js('document.title');
    result.checks.logoLoaded = await js('(() => { const i = document.querySelector(".brand-logo"); return !!(i && i.complete && i.naturalWidth > 50); })()');
    result.checks.navButtons = await js('document.querySelectorAll(".nav-btn").length');
    result.checks.controlsVisible = await js('(() => { const r = document.getElementById("btnCamera").getBoundingClientRect(); return r.width > 40 && r.height > 30 && r.top < innerHeight; })()');
    result.checks.horizontalOverflow = await js('document.documentElement.scrollWidth - window.innerWidth');
    result.checks.navRect = await js('(() => { const r = document.querySelector(".nav").getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })()');
    result.checks.viewport = await js('[innerWidth, innerHeight, devicePixelRatio, scrollY]');
    result.checks.navLabels = await js('[...document.querySelectorAll(".nav-btn")].map(b => { const t = b.querySelector(".nav-short, .nav-txt"); const r = b.getBoundingClientRect(); return { text: b.innerText.trim().replace(/\\s+/g, " "), top: Math.round(r.top), h: Math.round(r.height) }; })');
    await shot('01-analyze');

    await js('document.querySelector(".nav-btn[data-view=guide]").click(); true');
    await sleep(300);
    result.checks.guideVisible = await js('document.getElementById("view-guide").classList.contains("active")');
    await shot('02-guide');

    await js('document.querySelector(".nav-btn[data-view=history]").click(); true');
    await sleep(300);
    result.checks.historyVisible = await js('document.getElementById("view-history").classList.contains("active")');
    await shot('03-history');

    await js('document.querySelector(".nav-btn[data-view=report]").click(); true');
    await sleep(300);
    result.checks.reportEmptyVisible = await js('document.getElementById("reportEmpty").offsetParent !== null');
    await shot('04-report');

    await js('document.querySelector(".nav-btn[data-view=analyze]").click(); true');
    await sleep(300);

    // Load the bundled AI pose model exactly as the app does (wasm + .task model).
    const pose = await js(`(async () => {
      try {
        const m = await import('app://bundle/js/pose.js');
        const t0 = performance.now();
        await m.ensurePose();
        return { ok: true, delegate: m.delegate(), ready: m.isReady(), ms: Math.round(performance.now() - t0) };
      } catch (e) { return { ok: false, error: String(e && e.stack || e) }; }
    })()`);
    result.checks.poseModel = pose;

    result.ok = errors.length === 0 && result.checks.logoLoaded && result.checks.navButtons === 4 && result.checks.controlsVisible && pose.ok;
  } catch (e) {
    errors.push('harness: ' + String(e && e.stack || e));
  }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2));
  console.log('UISMOKE ' + JSON.stringify(result, null, 2));
  app.quit();
});
