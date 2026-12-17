/* ============================================================================
 * Sakib Gait Analyzer — app.js
 * UI controller: camera capture, live analysis, video-file analysis, report
 * view, history, exports and settings.
 * ========================================================================== */
import * as SakibPose from './pose.js';

const APP_VERSION = '2.0.0';
const LS_PATIENT = 'sga_patient_v1';
const LS_SETTINGS = 'sga_settings_v1';
const LS_HISTORY = 'sga_history_v1';

const $ = (id) => document.getElementById(id);

const els = {};
const state = {
  view: 'analyze',
  mode: 'idle',            // idle | camera | recording | processing
  stream: null,
  raf: 0,
  aspect: 16 / 9,
  frames: [],
  previewBuffer: [],
  previewT0: 0,
  recT0: 0,
  lastDetect: 0,
  lastVideoTime: -1,
  fpsWin: [],
  lastLiveUpdate: 0,
  previewResult: null,
  cancelAnalysis: false,
  snapshot: null,
  snapshotRaw: null,
  snapRawT: 0,
  snapScore: 0,
  snapTime: 0,
  current: null,           // { analysis, patient, snapshot, saved }
  reportId: null,
  objectUrl: null,
  recordingTimer: null,
  lastFile: null
};

/* ------------------------------- utilities -------------------------------- */
function toast(msg, kind, ms) {
  const t = els.toast;
  t.textContent = msg;
  t.className = 'toast show' + (kind ? ' toast-' + kind : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.className = 'toast'; }, ms || 3600);
}
function setStatus(txt) { els.statusLine.textContent = txt || ''; }
function isNum(v) { return typeof v === 'number' && isFinite(v); }
function f(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 1 : d) : '—'; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function makeReportId() {
  const d = new Date();
  const ymd = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  return 'SGR-' + ymd + '-' + rnd;
}

/* ------------------------------- form state ------------------------------- */
function readPatient() {
  return {
    name: els.fName.value.trim(),
    pid: els.fPid.value.trim(),
    age: els.fAge.value.trim(),
    sex: els.fSex.value,
    heightCm: els.fHeight.value.trim(),
    weightKg: els.fWeight.value.trim(),
    diagnosis: els.fDiagnosis.value.trim(),
    affectedSide: els.fAffected.value,
    assistiveDevice: els.fDevice.value.trim(),
    clinician: els.fClinician.value.trim(),
    notes: els.fNotes.value.trim()
  };
}
function fillPatient(p) {
  p = p || {};
  els.fName.value = p.name || ''; els.fPid.value = p.pid || ''; els.fAge.value = p.age || '';
  els.fSex.value = p.sex || ''; els.fHeight.value = p.heightCm || '170'; els.fWeight.value = p.weightKg || '';
  els.fDiagnosis.value = p.diagnosis || ''; els.fAffected.value = p.affectedSide || ''; els.fDevice.value = p.assistiveDevice || '';
  els.fClinician.value = p.clinician || ''; els.fNotes.value = p.notes || '';
}
function readCalibration() {
  const mode = els.sCalMode.value;
  const heightCm = parseFloat(els.fHeight.value);
  return {
    mode: mode,
    heightM: clamp(isNum(heightCm) && heightCm > 60 && heightCm < 230 ? heightCm / 100 : 1.70, 1.0, 2.2),
    walkwayM: clamp(parseFloat(els.sWalkway.value) || 4, 1, 30),
    xA: clamp((parseFloat(els.sSpanA.value) || 5) / 100, 0, 0.9),
    xB: clamp((parseFloat(els.sSpanB.value) || 95) / 100, 0.1, 1),
    treadmillKmh: clamp(parseFloat(els.sTreadmill.value) || 4, 0.5, 15)
  };
}
function readSettings() {
  return {
    calMode: els.sCalMode.value, walkway: els.sWalkway.value, spanA: els.sSpanA.value, spanB: els.sSpanB.value,
    treadmill: els.sTreadmill.value, fps: els.sFps.value, overlay: els.sOverlay.checked, autoSave: els.sAutoSave.checked
  };
}
function applySettings(s) {
  s = s || {};
  if (s.calMode) els.sCalMode.value = s.calMode;
  if (s.walkway) els.sWalkway.value = s.walkway;
  if (s.spanA) els.sSpanA.value = s.spanA;
  if (s.spanB) els.sSpanB.value = s.spanB;
  if (s.treadmill) els.sTreadmill.value = s.treadmill;
  if (s.fps) els.sFps.value = s.fps;
  if (typeof s.overlay === 'boolean') els.sOverlay.checked = s.overlay;
  if (typeof s.autoSave === 'boolean') els.sAutoSave.checked = s.autoSave;
  syncCalibrationUI();
}
function syncCalibrationUI() {
  const m = els.sCalMode.value;
  els.calWalkwayRow.hidden = m !== 'walkway';
  els.calTreadmillRow.hidden = m !== 'treadmill';
  els.calHeightHint.textContent = m === 'walkway' ? 'Used for stride-length reference only' : m === 'treadmill' ? 'Used for joint displacement estimates' : 'Used to convert pixels to metres';
  els.spanValA.textContent = (parseFloat(els.sSpanA.value) || 0).toFixed(0) + '%';
  els.spanValB.textContent = (parseFloat(els.sSpanB.value) || 0).toFixed(0) + '%';
}
function persistForm() {
  try {
    localStorage.setItem(LS_PATIENT, JSON.stringify(readPatient()));
    localStorage.setItem(LS_SETTINGS, JSON.stringify(readSettings()));
  } catch (e) { /* ignore */ }
}

/* --------------------------- view / control state ------------------------- */
function switchView(view) {
  state.view = view;
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  if (view === 'report' && !state.current) { /* empty state is shown in HTML */ }
  if (view === 'history') renderHistory();
  window.scrollTo(0, 0);
}
function setMode(mode) {
  state.mode = mode;
  document.body.dataset.mode = mode;
  updateControls();
}
function updateControls() {
  const m = state.mode;
  els.btnCamera.disabled = m === 'recording' || m === 'processing';
  els.btnCamera.hidden = m === 'camera' || m === 'recording';
  els.btnStop.hidden = !(m === 'camera' || m === 'recording');
  els.btnStop.textContent = m === 'recording' ? 'Cancel Recording' : 'Stop Camera';
  els.btnRecord.hidden = !(m === 'camera' || m === 'recording');
  els.btnRecord.disabled = m === 'processing';
  els.btnRecord.innerHTML = m === 'recording' ? '<span class="rec-dot on"></span>Stop &amp; Analyze' : '<span class="rec-dot"></span>Record &amp; Analyze';
  els.btnUpload.classList.toggle('disabled', m === 'processing' || m === 'recording');
  els.fileInput.disabled = m === 'processing' || m === 'recording';
  els.progressBox.hidden = m !== 'processing';
  els.liveBar.hidden = !(m === 'camera' || m === 'recording');
  document.querySelectorAll('.side-panel input, .side-panel select, .side-panel textarea').forEach(el => { el.disabled = m === 'recording'; });
  els.hudSource.textContent = m === 'recording' ? '● LIVE ANALYSIS — RECORDING' : m === 'camera' ? 'LIVE CAMERA' : m === 'processing' ? 'ANALYSING' : 'READY';
  els.hudSource.classList.toggle('rec', m === 'recording');
  els.hudPerf.hidden = !(m === 'camera' || m === 'recording');
}
function updateProgress(title, frac, detail) {
  els.progressTitle.textContent = title;
  els.progressBar.style.width = Math.round(clamp(frac, 0, 1) * 100) + '%';
  els.progressPct.textContent = Math.round(clamp(frac, 0, 1) * 100) + '%';
  if (detail !== undefined) els.progressDetail.textContent = detail;
}

/* ------------------------------ stage helpers ----------------------------- */
function setupStageAspect(vw, vh) {
  state.aspect = vw / vh;
  els.stage.style.aspectRatio = vw + ' / ' + vh;
}
function showVideoVisible(visible) {
  els.video.classList.toggle('hidden', !visible);
  els.overlay.classList.toggle('hidden', !visible);
  els.placeholder.hidden = visible;
}

/* ------------------------------ pose overlay ------------------------------ */
const CONN = [
  [11, 12, 'T'], [11, 23, 'T'], [12, 24, 'T'], [23, 24, 'T'],
  [11, 13, 'L'], [13, 15, 'L'], [15, 17, 'L'], [15, 19, 'L'], [15, 21, 'L'],
  [23, 25, 'L'], [25, 27, 'L'], [27, 29, 'L'], [29, 31, 'L'], [27, 31, 'L'],
  [12, 14, 'R'], [14, 16, 'R'], [16, 18, 'R'], [16, 20, 'R'], [16, 22, 'R'],
  [24, 26, 'R'], [26, 28, 'R'], [28, 30, 'R'], [30, 32, 'R'], [28, 32, 'R']
];
const JOINT_COLOR = { L: '#38bdf8', R: '#fb923c', T: '#f1f5f9' };

function overlayAngles(pts, aspect) {
  function P(k) { return [pts[k][0] * aspect, -pts[k][1]]; }
  function vis(k) { return pts[k][2] > 0.25; }
  function included(a, b, c) {
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]];
    const dot = u[0] * v[0] + u[1] * v[1];
    const den = Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1;
    return Math.acos(clamp(dot / den, -1, 1)) * 180 / Math.PI;
  }
  const out = {};
  [['L', 25, 23, 27, 11], ['R', 26, 24, 28, 12]].forEach(function (q) {
    const side = q[0], knee = q[1], hip = q[2], ank = q[3], sho = q[4];
    if (vis(knee) && vis(hip) && vis(ank)) out['knee' + side] = 180 - included(P(hip), P(knee), P(ank));
    if (vis(hip) && vis(sho) && vis(knee)) out['hip' + side] = 180 - included(P(knee), P(hip), P(sho));
  });
  return out;
}

function drawSkeleton(ctx, W, H, pts, opts) {
  opts = opts || {};
  if (!pts) return;
  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const lw = Math.max(2, W * 0.0045);
  /* glow pass */
  ctx.shadowColor = 'rgba(13,148,136,0.75)'; ctx.shadowBlur = W * 0.008;
  for (let i = 0; i < CONN.length; i++) {
    const a = pts[CONN[i][0]], b = pts[CONN[i][1]];
    if (!a || !b || a[2] < 0.3 || b[2] < 0.3) continue;
    ctx.strokeStyle = JOINT_COLOR[CONN[i][2]];
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(a[0] * W, a[1] * H); ctx.lineTo(b[0] * W, b[1] * H); ctx.stroke();
  }
  ctx.shadowBlur = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]; if (!p || p[2] < 0.3) continue;
    if ([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].indexOf(i) >= 0) continue;
    ctx.beginPath(); ctx.arc(p[0] * W, p[1] * H, Math.max(2.4, W * 0.005), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.lineWidth = Math.max(1.4, W * 0.0024); ctx.strokeStyle = '#0f766e'; ctx.stroke();
  }
  if (opts.angles) {
    const ang = overlayAngles(pts, state.aspect);
    ctx.font = '600 ' + Math.max(11, Math.round(W * 0.021)) + 'px "Segoe UI", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    function label(text, jointIdx, color, dx, dy) {
      const p = pts[jointIdx]; if (!p || p[2] < 0.3) return;
      const x = p[0] * W + dx, y = p[1] * H + dy;
      const w = ctx.measureText(text).width + 12, h = Math.round(W * 0.036);
      ctx.fillStyle = 'rgba(8,15,30,0.78)';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - w / 2, y - h / 2, w, h, 6) : ctx.rect(x - w / 2, y - h / 2, w, h); ctx.fill();
      ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(text, x, y + 1);
    }
    const fs = Math.max(11, Math.round(W * 0.021));
    if (isNum(ang.kneeL)) label('K ' + Math.round(ang.kneeL) + '°', 25, '#7dd3fc', -W * 0.055, H * 0.03);
    if (isNum(ang.kneeR)) label('K ' + Math.round(ang.kneeR) + '°', 26, '#fdba74', W * 0.055, H * 0.03);
    if (isNum(ang.hipL)) label('H ' + Math.round(ang.hipL) + '°', 23, '#7dd3fc', -W * 0.065, -H * 0.025);
    if (isNum(ang.hipR)) label('H ' + Math.round(ang.hipR) + '°', 24, '#fdba74', W * 0.065, -H * 0.025);
  }
}

/* ------------------------------- live camera ------------------------------ */
async function startCamera() {
  if (state.mode === 'processing') return;
  try {
    setStatus('Loading AI pose model…');
    await SakibPose.ensurePose(function (s) { setStatus(s); });
    setStatus('Requesting camera access…');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: { ideal: 'environment' } },
      audio: false
    });
    state.stream = stream;
    els.video.srcObject = stream;
    els.video.muted = true; els.video.playsInline = true;
    els.video.removeAttribute('src');
    await els.video.play();
    await new Promise((res) => {
      if (els.video.videoWidth) return res();
      els.video.onloadedmetadata = () => res();
      setTimeout(res, 1500);
    });
    if (!els.video.videoWidth) throw new Error('Camera did not deliver video frames');
    setupStageAspect(els.video.videoWidth, els.video.videoHeight);
    showVideoVisible(true);
    state.previewBuffer = []; state.previewT0 = performance.now(); state.previewResult = null;
    state.fpsWin = []; state.lastDetect = 0; state.lastVideoTime = -1;
    SakibPose.resetTimeline();
    setMode('camera');
    setStatus('Camera ready. Position the walker side-on, full body in frame, then press Record & Analyze.');
    resetLiveBar();
    state.raf = requestAnimationFrame(liveLoop);
  } catch (err) {
    console.error(err);
    stopStream();
    setStatus('');
    const msg = err && err.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access and try again.' : 'Camera error: ' + (err && err.message ? err.message : err);
    toast(msg, 'error', 5200);
    showVideoVisible(false);
    setMode('idle');
  }
}
function stopStream() {
  cancelAnimationFrame(state.raf); state.raf = 0;
  if (state.stream) { state.stream.getTracks().forEach(t => t.stop()); state.stream = null; }
  try { els.video.pause(); els.video.srcObject = null; } catch (e) { /* ignore */ }
}
function stopCamera() {
  if (state.mode === 'recording') { stopRecording(true); }
  stopStream();
  els.overlay.getContext('2d').clearRect(0, 0, els.overlay.width, els.overlay.height);
  showVideoVisible(false);
  if (state.objectUrl) { URL.revokeObjectURL(state.objectUrl); state.objectUrl = null; }
  els.video.removeAttribute('src'); try { els.video.load(); } catch (e) { /* ignore */ }
  setMode('idle');
  setStatus('Ready. Start the camera or upload a walking video.');
  resetLiveBar();
}

let liveTick = 0;
function liveLoop() {
  if (state.mode !== 'camera' && state.mode !== 'recording') return;
  state.raf = requestAnimationFrame(liveLoop);
  const v = els.video;
  if (!v.videoWidth) return;
  const now = performance.now();
  if (now - state.lastDetect < 28) return;
  state.lastDetect = now;
  const AW = Math.min(960, v.videoWidth), AH = Math.round(AW * v.videoHeight / v.videoWidth);
  const ov = els.overlay;
  if (ov.width !== AW || ov.height !== AH) { ov.width = AW; ov.height = AH; }
  const ctx = ov.getContext('2d');
  let pts = null, world = null;
  try { const det = SakibPose.detectFull(v, now); pts = det ? det.landmarks : null; world = det ? det.world : null; } catch (e) { /* tracking hiccup */ }
  drawSkeleton(ctx, AW, AH, pts, { angles: els.sOverlay.checked });
  state.fpsWin.push(now);
  while (state.fpsWin.length && now - state.fpsWin[0] > 1000) state.fpsWin.shift();
  els.hudPerf.textContent = state.fpsWin.length + ' fps · ' + (pts ? 'pose locked' : 'searching for pose');

  if (pts) {
    if (state.mode === 'recording') {
      const t = (now - state.recT0) / 1000;
      state.frames.push({ t: t, p: pts, w: world });
      maybeSnapshotLive(pts, now);
      els.recTime.textContent = t.toFixed(1) + ' s · ' + state.frames.length + ' frames';
      if (t > 100) { toast('100 s recording limit reached — analysing now.', 'info'); stopRecording(); return; }
    } else {
      const t = (now - state.previewT0) / 1000;
      state.previewBuffer.push({ t: t, p: pts, w: world });
      /* keep a rolling ~14 s window */
      while (state.previewBuffer.length && t - state.previewBuffer[0].t > 14) state.previewBuffer.shift();
    }
  }
  if (now - state.lastLiveUpdate > 650) {
    state.lastLiveUpdate = now;
    updateLiveMetrics();
  }
}

function startRecording() {
  if (state.mode !== 'camera') return;
  state.frames = [];
  state.snapshot = null; state.snapScore = 0; state.snapTime = 0;
  state.recT0 = performance.now();
  state.lastLiveUpdate = 0;
  setMode('recording');
  setStatus('Recording… ask the participant to walk across the frame at a comfortable pace, then press Stop & Analyze.');
  resetLiveBar();
}
async function stopRecording(silent) {
  if (state.mode !== 'recording') return;
  const frames = state.frames;
  const dur = frames.length ? frames[frames.length - 1].t - frames[0].t : 0;
  if (!silent && frames.length < 12) {
    toast('Recording too short. Record at least 3–4 seconds of walking.', 'error');
    return;
  }
  state.mode = 'processing'; updateControls();
  if (silent) { stopStream(); }
  try {
    await new Promise(r => setTimeout(r, 60));
    if (frames.length < 8) throw new Error('Recording too short — at least 3–4 seconds of walking is needed.');
    if (dur < 1.2) throw new Error('Recording too short — at least 3–4 seconds of walking is needed.');
    const vw = els.video.videoWidth || 1280, vh = els.video.videoHeight || 720;
    const input = { type: 'camera', fileName: 'Live camera recording', duration: Math.round(dur * 100) / 100, fps: Math.round(frames.length / dur * 10) / 10, frameCount: frames.length, width: vw, height: vh };
    updateProgress('Analyzing live recording…', 0.6, 'Detecting foot strikes, joint angles and gait cycles…');
    await new Promise(r => setTimeout(r, 40));
    await finishAnalysis({ type: 'camera', input, aspect: vw / vh, frames: frames, snapshot: state.snapshot });
    if (!silent) {
      /* camera can keep running for the next trial */
      state.frames = []; state.previewT0 = performance.now(); state.previewBuffer = [];
      setMode('camera'); resetLiveBar();
      setStatus('Analysis complete — report opened. Camera is still live for the next trial.');
    }
  } catch (err) {
    console.error(err);
    if (silent) throw err;
    toast('Analysis failed: ' + (err.message || err), 'error', 5000);
    state.frames = []; state.previewT0 = performance.now(); state.previewBuffer = [];
    setMode('camera');
  }
}

function resetLiveBar() {
  ['liveSpeed', 'liveCadence', 'liveStride', 'liveRom', 'liveSym', 'liveScore'].forEach(id => { els[id].textContent = '—'; });
  els.recTime.textContent = '';
}
function setLiveBar(a, cl) {
  if (!a || a.error) return;
  const st = a.spatiotemporal;
  els.liveSpeed.textContent = isNum(st.speed_mps) ? f(st.speed_mps, 2) + ' m/s' : '—';
  els.liveCadence.textContent = isNum(st.cadence_spm) ? f(st.cadence_spm, 0) + ' spm' : '—';
  els.liveStride.textContent = isNum(st.strideLength_m.mean) ? f(st.strideLength_m.mean, 2) + ' m' : '—';
  const rom = isNum(a.kinematics.knee.left.rom) && isNum(a.kinematics.knee.right.rom) ? (a.kinematics.knee.left.rom + a.kinematics.knee.right.rom) / 2 : NaN;
  els.liveRom.textContent = isNum(rom) ? f(rom, 0) + '°' : '—';
  els.liveSym.textContent = isNum(a.symmetry.index) ? f(a.symmetry.index, 0) + ' / 100' : '—';
  els.liveScore.textContent = cl && cl.classification ? cl.classification.score + ' / 100' : '—';
}
function updateLiveMetrics() {
  const buf = state.mode === 'recording' ? state.frames : state.previewBuffer;
  if (!buf || buf.length < 14) return;
  const dur = buf[buf.length - 1].t - buf[0].t;
  if (dur < 2.4) return;
  let a, cl;
  try {
    a = GaitCore.analyze(buf, { aspect: state.aspect, calibration: readCalibration(), input: {} });
    if (a && !a.error) {
      a._patient = { name: 'Preview' }; a.NORMS = GaitCore.NORMS;
      cl = GaitClinical.evaluate(a);
      state.previewResult = { a: a, cl: cl };
      setLiveBar(a, cl);
    }
  } catch (e) { /* ignore preview errors */ }
}

/* ------------------------------ snapshot logic ----------------------------- */
function maybeSnapshotLive(pts, now) {
  let s = 0;
  [11, 12, 23, 24, 25, 26, 27, 28].forEach(k => { s += pts[k][2]; });
  s /= 8;
  if (s > 0.75 && s > state.snapScore + 0.02 && now - state.snapTime > 400) {
    const v = els.video; if (!v.videoWidth) return;
    state.snapScore = s; state.snapTime = now;
    try {
      const W = 640, H = Math.round(W * v.videoHeight / v.videoWidth);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const cx = c.getContext('2d');
      cx.drawImage(v, 0, 0, W, H);
      state.snapshotRaw = c.toDataURL('image/jpeg', 0.80);
      const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
      drawSkeleton(tmp.getContext('2d'), W, H, pts, { angles: false });
      cx.drawImage(tmp, 0, 0);
      state.snapshot = c.toDataURL('image/jpeg', 0.82);
    } catch (e) { /* ignore */ }
  }
}
function maybeSnapshotCanvas(srcCanvas, pts, t) {
  let s = 0;
  [11, 12, 23, 24, 25, 26, 27, 28].forEach(k => { s += pts[k][2]; });
  s /= 8;
  if (s > 0.75 && s > state.snapScore + 0.02) {
    state.snapScore = s; state.snapRawT = t || 0;
    try {
      const W = 640, H = Math.round(W * srcCanvas.height / srcCanvas.width);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const cx = c.getContext('2d');
      cx.drawImage(srcCanvas, 0, 0, W, H);
      state.snapshotRaw = c.toDataURL('image/jpeg', 0.80);
      const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
      drawSkeleton(tmp.getContext('2d'), W, H, pts, { angles: false });
      cx.drawImage(tmp, 0, 0);
      state.snapshot = c.toDataURL('image/jpeg', 0.82);
    } catch (e) { /* ignore */ }
  }
}

/* ----------------------------- video file analysis ------------------------- */
function seekVideo(video, t) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (done) return; done = true; cleanup(); setTimeout(() => resolve(ok), 0); };
    const onSeeked = () => finish(true);
    const onErr = () => finish(false);
    const timer = setTimeout(() => finish(false), 5000);
    function cleanup() {
      video.removeEventListener('seeked', onSeeked); video.removeEventListener('error', onErr); clearTimeout(timer);
    }
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onErr);
    try { video.currentTime = Math.max(0, Math.min(t, (video.duration || t + 1) - 0.001)); } catch (e) { finish(false); }
  });
}

/* -------- multi-person tracking (up to 3 people per frame, separate analyses) -------- */
function hipMidPt(pts) {
  const a = pts[23], b = pts[24];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
function assignTracks(tracks, dets, t, maxTracks) {
  maxTracks = maxTracks || 3;
  /* keep reliable detections only and drop duplicates of the same person */
  const visOf = function (dd) { let s = 0; [11, 12, 23, 24, 25, 26, 27, 28].forEach(function (k) { s += dd.landmarks[k][2]; }); return s / 8; };
  const cand = (dets || []).filter(function (d) { return d && d.landmarks && visOf(d) >= 0.45; });
  cand.sort(function (a, b) { return visOf(b) - visOf(a); });
  const uniq = [];
  cand.forEach(function (d) {
    const hm = hipMidPt(d.landmarks);
    if (!isNum(hm[0]) || !isNum(hm[1])) return;
    for (let i = 0; i < uniq.length; i++) {
      const u = hipMidPt(uniq[i].landmarks);
      if (Math.hypot(hm[0] - u[0], hm[1] - u[1]) < 0.12) return;
    }
    uniq.push(d);
  });
  dets = uniq;
  const used = new Array(dets.length).fill(false);
  tracks.forEach(function (tr) {
    if (t - tr.lastT > 1.5) return;
    let best = -1, bd = Infinity;
    dets.forEach(function (d, i) {
      if (used[i] || !d || !d.landmarks) return;
      const hm = hipMidPt(d.landmarks);
      const dist = Math.hypot(hm[0] - tr.lastPt[0], hm[1] - tr.lastPt[1]);
      if (dist < bd) { bd = dist; best = i; }
    });
    const gate = Math.max(0.12, Math.min(0.25, 0.45 * Math.max(0.02, t - tr.lastT)));
    if (best >= 0 && bd <= gate) {
      const d = dets[best]; used[best] = true;
      tr.frames.push({ t: t, p: d.landmarks, w: d.world });
      tr.lastPt = hipMidPt(d.landmarks); tr.lastT = t;
    }
  });
  dets.forEach(function (d, i) {
    if (used[i] || !d || !d.landmarks) return;
    if (tracks.length >= maxTracks) return;
    tracks.push({ frames: [{ t: t, p: d.landmarks, w: d.world }], lastPt: hipMidPt(d.landmarks), lastT: t });
  });
  let mainTr = null;
  tracks.forEach(function (tr) { if (!mainTr || tr.frames.length > mainTr.frames.length) mainTr = tr; });
  let mainFrame = null;
  if (mainTr && mainTr.lastT === t) mainFrame = mainTr.frames[mainTr.frames.length - 1];
  return { main: mainFrame, tracks: tracks };
}
function collectTracks(tracks) {
  const sorted = tracks.slice().sort(function (a, b) { return b.frames.length - a.frames.length; });
  if (!sorted.length) return { main: [], extras: [] };
  const mainTr = sorted[0];
  const timeKey = function (t) { return Math.round(t * 50); };
  const mainKeys = new Set(mainTr.frames.map(function (f) { return timeKey(f.t); }));
  function overlapFrac(F, keys) {
    let c = 0;
    F.forEach(function (f) { if (keys.has(timeKey(f.t))) c++; });
    return F.length ? c / F.length : 0;
  }
  const main = mainTr.frames.slice();
  const extras = [];
  function hipAt(F, t) {
    let best = null, bd = Infinity;
    for (let i = 0; i < F.length; i++) { const d = Math.abs(F[i].t - t); if (d < bd) { bd = d; best = F[i]; } }
    return bd < 0.25 && best ? hipMidPt(best.p) : null;
  }
  sorted.slice(1).forEach(function (tr) {
    const F = tr.frames;
    if (F.length < 6) return;
    /* temporally disjoint track = the same person walking another pass (e.g. back and forth) -> one report */
    if (overlapFrac(F, mainKeys) < 0.15) {
      F.forEach(function (f) { main.push(f); mainKeys.add(timeKey(f.t)); });
      return;
    }
    if (F.length < 12) return;
    const span = F[F.length - 1].t - F[0].t;
    if (span < 1.5) return;
    /* a separate person must be visible at the same time as the main walker, at a different place */
    let ov = 0, diff = 0, n = 0;
    F.forEach(function (f) {
      const hm = hipAt(main, f.t);
      if (!hm) return;
      ov++; const hx = hipMidPt(f.p);
      const d = Math.hypot(hx[0] - hm[0], hx[1] - hm[1]);
      diff += d; n++;
    });
    if (ov < F.length * 0.5 || !n) return;
    if ((diff / n) < 0.07) return;
    extras.push({ label: 'Person ' + (extras.length + 2), frames: F });
    /* merge later fragments of the same second walker (disjoint in time) */
    for (let e = extras.length - 1; e >= 0; e--) {
      for (let e2 = e - 1; e2 >= 0; e2--) {
        const keys = new Set(extras[e2].frames.map(function (f) { return timeKey(f.t); }));
        if (overlapFrac(extras[e].frames, keys) < 0.15) {
          extras[e2].frames = extras[e2].frames.concat(extras[e].frames).sort(function (a, b) { return a.t - b.t; });
          extras.splice(e, 1);
          break;
        }
      }
    }
  });
  extras.forEach(function (x, i) { x.label = 'Person ' + (i + 2); });
  main.sort(function (a, b) { return a.t - b.t; });
  return { main: main, extras: extras };
}

async function handleFile(file, isAuto) {
  if (!file || state.mode === 'processing') return;
  stopStream();
  state.objectUrl = null;
  setMode('processing');
  updateProgress('Preparing video…', 0.01, file.name + ' · ' + (file.size / 1048576).toFixed(1) + ' MB');
  const tStart = performance.now();
  try {
    await new Promise(r => setTimeout(r, 30));
    await SakibPose.ensurePose(function (s) { updateProgress('Loading AI pose model…', 0.02, s); });
    if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = URL.createObjectURL(file);
    const v = els.video;
    v.pause();
    v.removeAttribute('srcObject');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.src = state.objectUrl;
    await new Promise((res, rej) => {
      const onMeta = () => { cleanup(); res(); };
      const onErr = () => { cleanup(); rej(new Error('This video file could not be decoded. Try MP4 (H.264) or WebM.')); };
      const timer = setTimeout(() => { cleanup(); rej(new Error('Timed out while loading the video file.')); }, 15000);
      function cleanup() { clearTimeout(timer); v.removeEventListener('loadedmetadata', onMeta); v.removeEventListener('error', onErr); }
      v.addEventListener('loadedmetadata', onMeta);
      v.addEventListener('error', onErr);
      try { v.load(); } catch (e) { /* ignore */ }
    });
    const dur = v.duration;
    if (!isFinite(dur) || dur <= 0) throw new Error('The video duration could not be read.');
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) throw new Error('The video resolution could not be read.');
    setupStageAspect(vw, vh);
    showVideoVisible(true);
    state.frames = []; state.snapshot = null; state.snapScore = 0; state.cancelAnalysis = false;
    let fps = parseFloat(els.sFps.value) || 30;
    let note = '';
    if (dur * fps > 9000) { fps = Math.max(5, 9000 / dur); note = ' (auto-reduced for long video)'; }
    const totalFrames = Math.max(1, Math.round(dur * fps));
    const AW = Math.min(960, vw), AH = Math.round(AW * vh / vw);
    const acan = document.createElement('canvas'); acan.width = AW; acan.height = AH;
    const actx = acan.getContext('2d');
    els.overlay.width = AW; els.overlay.height = AH;
    const octx = els.overlay.getContext('2d');
    SakibPose.resetTimeline();
    updateProgress('Analyzing video…', 0.03, '0 / ' + totalFrames + ' frames · ' + f(dur, 1) + ' s @ ' + f(fps, 1) + ' fps' + note + ' — you can cancel at any time.');
    let fails = 0;
    const tracks = [];
    let seenMain = 0;
    for (let i = 0; i < totalFrames; i++) {
      if (state.cancelAnalysis) throw new Error('__canceled__');
      const t = Math.min(dur - 0.001, i / fps);
      const ok = await seekVideo(v, t);
      if (!ok) { fails++; if (fails > 12 && i < 20) throw new Error('Could not decode frames from this video.'); continue; }
      if (state.cancelAnalysis) throw new Error('__canceled__');
      try { actx.drawImage(v, 0, 0, AW, AH); } catch (e) { continue; }
      let dets = [];
      try { dets = SakibPose.detectAll(acan, t * 1000) || []; } catch (e) { dets = []; }
      const asg = assignTracks(tracks, dets, t, 3);
      if (asg.main) {
        seenMain++;
        drawSkeleton(octx, AW, AH, asg.main.p, { angles: els.sOverlay.checked });
        maybeSnapshotCanvas(acan, asg.main.p, t);
      } else {
        octx.clearRect(0, 0, AW, AH);
      }
      if (i % 2 === 0 || i === totalFrames - 1) {
        const frac = 0.03 + 0.9 * (i + 1) / totalFrames;
        updateProgress('Analyzing video…', frac, 'Frame ' + (i + 1) + ' / ' + totalFrames + ' · pose found in ' + seenMain + ' frames · ' + tracks.length + ' person(s) tracked · ' + f((performance.now() - tStart) / 1000, 0) + ' s elapsed');
        await new Promise(r => setTimeout(r, 0));
      }
    }
    octx.clearRect(0, 0, AW, AH);
    const col = collectTracks(tracks);
    state.frames = col.main;
    if (state.frames.length < 8) throw new Error('A person was detected in too few frames. Use a bright, side-view video with the full body visible.');
    updateProgress('Computing gait parameters…', 0.96, 'Detecting heel strikes, phases, joint angles and symmetry…');
    await new Promise(r => setTimeout(r, 30));
    const input = { type: 'file', fileName: file.name, duration: Math.round(dur * 100) / 100, fps: Math.round(fps * 10) / 10, frameCount: state.frames.length, width: vw, height: vh };
    await finishAnalysis({ type: 'file', input, aspect: vw / vh, frames: state.frames, snapshot: state.snapshot, rawSnapshot: state.snapshotRaw ? { dataUrl: state.snapshotRaw, t: state.snapRawT } : null, video: v, processingMs: performance.now() - tStart, extraTracks: col.extras });
    setStatus('Analysis complete: ' + file.name + ' · ' + state.frames.length + ' frames analysed in ' + f((performance.now() - tStart) / 1000, 1) + ' s.');
  } catch (err) {
    console.error(err);
    if (err && err.message === '__canceled__') {
      setStatus('Analysis cancelled.');
      toast('Analysis cancelled.', 'info');
    } else if (isAuto) {
      throw err;
    } else {
      toast('Analysis failed: ' + (err.message || err), 'error', 5600);
      setStatus('Analysis failed.');
    }
    setMode('idle');
    if (!isAuto) { showVideoVisible(false); els.video.removeAttribute('src'); }
  }
}

/* ------------------------- analysis finalisation & report ------------------ */
async function finishAnalysis(job) {
  const patient = readPatient();
  const cal = readCalibration();
  const t0 = performance.now();
  const analysis = GaitCore.analyze(job.frames, { aspect: job.aspect, calibration: cal, input: job.input });
  if (!analysis || analysis.error) throw new Error(analysis && analysis.error ? analysis.error : 'Analysis failed');
  analysis.patient = patient;
  analysis.NORMS = GaitCore.NORMS; analysis._patient = patient;
  analysis.clinical = GaitClinical.evaluate(analysis);
  if (typeof GaitAdvanced !== 'undefined') { try { analysis.advanced = GaitAdvanced.evaluate(analysis); } catch (e) { console.warn('advanced layer', e); } }
  delete analysis.NORMS; delete analysis._patient;
  analysis.profile.overall = analysis.clinical.classification.score;
  analysis.reportId = makeReportId();
  analysis.meta = { app: 'Sakib Gait Analyzer', version: APP_VERSION, engine: analysis.engine, processingMs: Math.round(job.processingMs || (performance.now() - t0)), reportName: 'Sakib Gait Report', copyright: '© 2026 S M Nazmuz Sakib' };
  /* appearance, clothing, footwear, body proportions (from one raw frame) */
  if (typeof GaitAppearance !== 'undefined') {
    try {
      await new Promise(r => setTimeout(r, 10));
      const wKg = parseFloat(patient.weightKg);
      analysis.appearance = await GaitAppearance.evaluate(job.frames, job.rawSnapshot || null, job.aspect, (cal && cal.heightM) || 1.7, isNum(wKg) ? wKg : null);
    } catch (e) { console.warn('appearance', e); analysis.appearance = null; }
  }
  /* annotated analytical figures (biomechanical / kinesiological / clinical / 3D motion) */
  if (typeof SakibFigures !== 'undefined') {
    try {
      updateProgress('Building annotated report figures…', 0.98, 'Marking joint angles, muscle groups and flagged findings on key frames…');
      await new Promise(r => setTimeout(r, 20));
      analysis.figures = await SakibFigures.build(job, analysis);
    } catch (e) { console.warn('figures', e); analysis.figures = []; }
  }
  /* separate analyses for other walking people in the same video */
  const others = [];
  if (job.extraTracks && job.extraTracks.length) {
    let hist = loadHistory();
    for (let k = 0; k < job.extraTracks.length; k++) {
      const tr = job.extraTracks[k];
      try {
        const a2 = GaitCore.analyze(tr.frames, { aspect: job.aspect, calibration: cal, input: Object.assign({}, job.input, { fileName: (job.input.fileName || 'Video') + ' — ' + tr.label, frameCount: tr.frames.length }) });
        if (!a2 || a2.error) continue;
        const p2 = Object.assign({}, patient, { name: (patient.name || 'Participant') + ' — ' + tr.label, pid: patient.pid ? patient.pid + '-P' + (k + 2) : '' });
        a2.patient = p2; a2.NORMS = GaitCore.NORMS; a2._patient = p2;
        a2.clinical = GaitClinical.evaluate(a2);
        if (typeof GaitAdvanced !== 'undefined') { try { a2.advanced = GaitAdvanced.evaluate(a2); } catch (e) { /* ignore */ } }
        delete a2.NORMS; delete a2._patient;
        a2.profile.overall = a2.clinical.classification.score;
        a2.reportId = makeReportId();
        a2.meta = { app: 'Sakib Gait Analyzer', version: APP_VERSION, engine: a2.engine, reportName: 'Sakib Gait Report', copyright: '© 2026 S M Nazmuz Sakib' };
        const entry2 = { id: a2.reportId, createdAt: a2.createdAt, patient: p2, snapshot: null, analysis: a2,
          summary: { label: a2.clinical.classification.label, score: a2.clinical.classification.score, speed: a2.spatiotemporal.speed_mps, cadence: a2.spatiotemporal.cadence_spm, impression: a2.clinical.classification.impressionTop, fallRisk: a2.clinical.classification.fallRisk, normal: a2.clinical.classification.isNormal } };
        hist = hist.filter(e => e.id !== entry2.id); hist.unshift(entry2); if (hist.length > 25) hist = hist.slice(0, 25);
        storeHistory(hist); renderHistory();
        others.push({ label: tr.label, reportId: a2.reportId, frames: tr.frames.length, duration: Math.round((tr.frames[tr.frames.length - 1].t - tr.frames[0].t) * 10) / 10, speed: a2.spatiotemporal.speed_mps, cadence: a2.spatiotemporal.cadence_spm, score: a2.clinical.classification.score, classification: a2.clinical.classification.label, impression: a2.clinical.classification.impressionTop, flags: a2.clinical.flags.length });
      } catch (e) { console.warn('extra track', e); }
    }
  }
  analysis.multiPerson = { count: 1 + others.length, mainFrames: job.frames.length, others: others };
  const cur = { analysis: analysis, patient: patient, snapshot: job.snapshot || null, saved: false };
  setMode('idle');
  setStatus('Analysis complete. ' + analysis.quality.cyclesTotal + ' gait cycles, ' + analysis.input.frameCount + ' frames analysed, ' + (analysis.figures ? analysis.figures.length : 0) + ' annotated figures.');
  showReport(cur);
  if (els.sAutoSave.checked) saveCurrentToHistory(true);
  return cur;
}

function showReport(cur) {
  state.current = cur;
  const a = cur.analysis;
  state.lastReportError = null;
  try {
    GaitReport.render(els.reportSheet, a, cur.patient, { reportId: a.reportId, snapshot: cur.snapshot, appVersion: APP_VERSION, generatedAt: a.createdAt });
  } catch (e) {
    state.lastReportError = String(e && e.stack ? e.stack : e);
    console.error(e);
    toast('Report rendering error: ' + e.message, 'error', 5000);
  }
  els.reportEmpty.hidden = true;
  els.reportSheet.hidden = false;
  els.reportToolbar.hidden = false;
  els.btnSaveHist.disabled = !!cur.saved;
  els.btnSaveHist.textContent = cur.saved ? 'Saved to History ✓' : 'Save to History';
  els.reportStatus.textContent = 'Report ' + a.reportId + ' · ' + GaitReport.fmtDate(a.createdAt);
  switchView('report');
  window.scrollTo(0, 0);
}

/* -------------------------------- exports --------------------------------- */
async function exportPDF() {
  if (!state.current) return;
  const cur = state.current;
  els.btnPdf.disabled = true; const old = els.btnPdf.textContent; els.btnPdf.textContent = 'Exporting PDF…';
  try {
    const path = await GaitReport.exportPDF(els.reportSheet, cur.analysis.reportId);
    if (path) toast('PDF saved: ' + path, 'ok', 5200);
  } catch (e) {
    console.error(e);
    toast('PDF export failed: ' + (e.message || e), 'error', 5200);
  } finally { els.btnPdf.disabled = false; els.btnPdf.textContent = old; }
}
async function exportJSON() {
  if (!state.current) return;
  try {
    const cur = state.current;
    const obj = GaitReport.exportObject(cur.analysis, cur.patient, { reportId: cur.analysis.reportId, snapshot: cur.snapshot });
    const name = 'Sakib_Gait_Data_' + cur.analysis.reportId + '.json';
    const p = await GaitReport.saveText(name, JSON.stringify(obj, null, 2), 'application/json');
    if (p) toast('JSON saved: ' + p, 'ok', 4600);
  } catch (e) { toast('Export failed: ' + (e.message || e), 'error'); }
}
async function exportCSV() {
  if (!state.current) return;
  try {
    const cur = state.current;
    const name = 'Sakib_Gait_Data_' + cur.analysis.reportId + '.csv';
    const p = await GaitReport.saveText(name, '\ufeff' + GaitReport.toCSV(cur.analysis), 'text/csv');
    if (p) toast('CSV saved: ' + p, 'ok', 4600);
  } catch (e) { toast('Export failed: ' + (e.message || e), 'error'); }
}
function printReport() {
  if (!state.current) return;
  if (window.sakib && window.sakib.print) { window.sakib.print(); return; }
  window.print();
}

/* -------------------------------- history --------------------------------- */
function loadHistory() {
  try { const s = JSON.parse(localStorage.getItem(LS_HISTORY) || '[]'); return Array.isArray(s) ? s : []; } catch (e) { return []; }
}
function storeHistory(list) {
  try { localStorage.setItem(LS_HISTORY, JSON.stringify(list)); return true; } catch (e) { return false; }
}
function saveCurrentToHistory(silent) {
  const cur = state.current;
  if (!cur) return;
  if (cur.saved) { if (!silent) toast('Report is already saved in History.', 'info'); return; }
  const a = cur.analysis;
  const entry = {
    id: a.reportId, createdAt: a.createdAt, patient: cur.patient, snapshot: cur.snapshot || null, analysis: a,
    summary: { label: a.clinical.classification.label, score: a.clinical.classification.score, speed: a.spatiotemporal.speed_mps, cadence: a.spatiotemporal.cadence_spm, impression: a.clinical.classification.impressionTop, fallRisk: a.clinical.classification.fallRisk, normal: a.clinical.classification.isNormal }
  };
  let list = loadHistory();
  list = list.filter(e => e.id !== entry.id);
  list.unshift(entry);
  if (list.length > 25) list = list.slice(0, 25);
  let ok = storeHistory(list);
  if (!ok) {
    /* storage full: drop heavy annotated figures from older reports, then retry */
    list = list.map(function (x, i) { if (i === 0 || !x.analysis) return x; const c = Object.assign({}, x); if (c.analysis) c.analysis = Object.assign({}, c.analysis, { figures: [] }); return c; });
    ok = storeHistory(list);
  }
  if (!ok) { list = list.slice(0, 4).map(function (x, i) { if (i === 0 || !x.analysis) return x; const c = Object.assign({}, x); c.analysis = Object.assign({}, c.analysis, { figures: [] }); return c; }); ok = storeHistory(list); }
  if (!ok) { toast('Could not save to History: browser storage is full.', 'error'); return; }
  cur.saved = true;
  els.btnSaveHist.disabled = true; els.btnSaveHist.textContent = 'Saved to History ✓';
  if (!silent) toast('Report saved to History.', 'ok');
}
function renderHistory() {
  const list = loadHistory();
  els.historyEmpty.hidden = list.length > 0;
  els.historyList.innerHTML = '';
  list.forEach(function (e) {
    const sm = e.summary || {};
    const div = document.createElement('div');
    div.className = 'hist-card';
    const pill = sm.normal ? 'pill-good' : 'pill-bad';
    div.innerHTML =
      '<div class="hist-main">' +
      '<div class="hist-name">' + escHtml(e.patient && e.patient.name ? e.patient.name : 'Participant') + ' <span class="hist-id">' + escHtml(e.id) + '</span></div>' +
      '<div class="hist-meta">' + escHtml(GaitReport.fmtDate(e.createdAt)) + (e.patient && e.patient.diagnosis ? ' · ' + escHtml(e.patient.diagnosis) : '') + '</div>' +
      '<div class="hist-stats"><span>Speed <b>' + f(sm.speed, 2) + ' m/s</b></span><span>Cadence <b>' + f(sm.cadence, 0) + '</b></span><span>Impression <b>' + escHtml(sm.impression || '—') + '</b></span></div>' +
      '</div>' +
      '<div class="hist-side"><span class="pill ' + pill + '">' + escHtml(sm.label || '') + '</span><span class="hist-score">' + (sm.score !== undefined ? sm.score + '/100' : '') + '</span></div>' +
      '<div class="hist-actions"><button class="btn btn-sm btn-primary" data-open="' + escHtml(e.id) + '">Open Report</button><button class="btn btn-sm btn-ghost" data-del="' + escHtml(e.id) + '">Delete</button></div>';
    els.historyList.appendChild(div);
  });
}
function escHtml(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function openHistory(id) {
  const e = loadHistory().find(x => x.id === id);
  if (!e) return;
  showReport({ analysis: e.analysis, patient: e.patient || {}, snapshot: e.snapshot || null, saved: true });
}
function deleteHistory(id) {
  const list = loadHistory().filter(x => x.id !== id);
  storeHistory(list);
  if (state.current && state.current.analysis.reportId === id) { state.current.saved = false; els.btnSaveHist.disabled = false; els.btnSaveHist.textContent = 'Save to History'; }
  renderHistory();
  toast('Report deleted from History.', 'info');
}

/* --------------------------------- autotest -------------------------------- */
async function runAutotest(params) {
  const out = { ok: false };
  try {
    const videoPath = params.get('video');
    if (!videoPath || !window.sakib || !window.sakib.readFileBase64) throw new Error('autotest needs --video path and Electron bridge');
    els.fHeight.value = params.get('height') || '175';
    els.sAutoSave.checked = false;
    if (params.get('cal')) els.sCalMode.value = params.get('cal');
    const b64 = await window.sakib.readFileBase64(videoPath);
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const name = videoPath.split(/[\\/]/).pop();
    const file = new File([bytes], name, { type: /\.webm$/i.test(name) ? 'video/webm' : 'video/mp4' });
    state.objectUrl = URL.createObjectURL(file);
    const v = els.video; v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.src = state.objectUrl;
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('video load error')); v.load(); });
    const dur = v.duration, vw = v.videoWidth, vh = v.videoHeight;
    setupStageAspect(vw, vh);
    showVideoVisible(true);
    state.frames = []; state.snapshot = null; state.snapScore = 0; state.cancelAnalysis = false;
    setMode('processing');
    await SakibPose.ensurePose();
    let fps = 30;
    if (dur * fps > 9000) fps = Math.max(5, 9000 / dur);
    const totalFrames = Math.max(1, Math.round(dur * fps));
    const AW = Math.min(960, vw), AH = Math.round(AW * vh / vw);
    const acan = document.createElement('canvas'); acan.width = AW; acan.height = AH;
    const actx = acan.getContext('2d');
    els.overlay.width = AW; els.overlay.height = AH;
    SakibPose.resetTimeline();
    const t0 = performance.now();
    const aTracks = [];
    const detHist = {};
    for (let i = 0; i < totalFrames; i++) {
      const t = Math.min(dur - 0.001, i / fps);
      const ok = await seekVideo(v, t);
      if (!ok) continue;
      actx.drawImage(v, 0, 0, AW, AH);
      let dets = [];
      try { dets = SakibPose.detectAll(acan, t * 1000) || []; } catch (e) { dets = []; }
      detHist[dets.length] = (detHist[dets.length] || 0) + 1;
      const asg = assignTracks(aTracks, dets, t, 3);
      if (asg.main) maybeSnapshotCanvas(acan, asg.main.p, t);
      if (i % 2 === 0) { updateProgress('Analyzing video…', (i + 1) / totalFrames, 'Frame ' + (i + 1) + ' / ' + totalFrames); await new Promise(r => setTimeout(r, 0)); }
    }
    const aCol = collectTracks(aTracks);
    out.trackSizes = aTracks.map(function (tr) { return tr.frames.length; });
    out.detHist = detHist;
    state.frames = aCol.main;
    if (state.frames.length < 8) throw new Error('A person was detected in too few frames.');
    const input = { type: 'file', fileName: name, duration: Math.round(dur * 100) / 100, fps: fps, frameCount: state.frames.length, width: vw, height: vh };
    const cur = await finishAnalysis({ type: 'file', input: input, aspect: vw / vh, frames: state.frames, snapshot: state.snapshot, rawSnapshot: state.snapshotRaw ? { dataUrl: state.snapshotRaw, t: state.snapRawT } : null, video: v, processingMs: performance.now() - t0, extraTracks: aCol.extras });
    out.ok = true;
    out.result = {
      reportId: cur.analysis.reportId,
      quality: cur.analysis.quality,
      calibration: cur.analysis.calibration,
      spatiotemporal: Object.assign({}, cur.analysis.spatiotemporal, { speedSeries: undefined }),
      kinematics: cur.analysis.kinematics,
      symmetry: cur.analysis.symmetry,
      variability: cur.analysis.variability,
      profile: cur.analysis.profile,
      clinical: cur.analysis.clinical,
      advanced: cur.analysis.advanced,
      figures: (cur.analysis.figures || []).map(function (fg) { return Object.assign({}, fg, { image: String(fg.image || '').length }); }),
      appearance: cur.analysis.appearance,
      multiPerson: cur.analysis.multiPerson,
      extended: (function () { try { return typeof GaitExtended !== 'undefined' ? GaitExtended.evaluate(cur.analysis).data : null; } catch (e) { return { error: String(e && e.message ? e.message : e) }; } })(),
      motion3d: cur.analysis.motion3d ? { n: cur.analysis.motion3d.n, cycle: cur.analysis.motion3d.cycle, joints: Object.keys(cur.analysis.motion3d.joints).length, phases: cur.analysis.motion3d.phases } : null,
      flags: cur.analysis.clinical.flags.map(x => x.severity + ': ' + x.parameter + ' = ' + x.observed),
      cycles: cur.analysis.events.cycles.length,
      strikes: cur.analysis.events.strikes.length,
      snapshot: !!cur.snapshot,
      reportHtmlLength: els.reportSheet.innerHTML.length,
      reportError: state.lastReportError || null,
      events: cur.analysis.events,
      curvesSample: { kneeL: cur.analysis.curves.knee.left.mean, kneeR: cur.analysis.curves.knee.right.mean }
    };
    if (params.get('figs') === '1' && window.sakib && window.sakib.saveFile) {
      try {
        for (let i = 0; i < (cur.analysis.figures || []).length; i++) {
          const fg = cur.analysis.figures[i];
          const b64 = String(fg.image || '').split(',')[1] || '';
          if (b64) await window.sakib.saveFile('fig_' + fg.no + '.jpg', b64, { encoding: 'base64', mime: 'image/jpeg' });
        }
      } catch (e) { out.figsError = String(e && e.message ? e.message : e); }
    }
    if (params.get('dump') === '1') out.frames = state.frames;
    if (params.get('pdf') === '1' || params.get('pdf') === 'web') {
      try {
        if (params.get('pdf') === 'web') window.__forceWebPdf = true;
        out.pdfPath = await GaitReport.exportPDF(els.reportSheet, cur.analysis.reportId);
      } catch (e) { out.pdfError = String(e && e.message ? e.message : e); }
    }
  } catch (e) {
    out.ok = false; out.error = String(e && e.stack ? e.stack : e);
  }
  if (window.sakib && window.sakib.testResult) window.sakib.testResult(out);
}

/* ----------------------------------- init ---------------------------------- */
function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
  els.btnCamera.addEventListener('click', startCamera);
  els.btnRecord.addEventListener('click', () => { if (state.mode === 'recording') stopRecording(); else startRecording(); });
  els.btnStop.addEventListener('click', stopCamera);
  els.btnCancel.addEventListener('click', () => { state.cancelAnalysis = true; });
  els.btnUpload.addEventListener('click', () => { if (state.mode !== 'processing' && state.mode !== 'recording') els.fileInput.click(); });
  els.fileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) handleFile(file, false);
  });
  /* drag & drop */
  els.stage.addEventListener('dragover', (e) => { e.preventDefault(); els.stage.classList.add('dragover'); });
  els.stage.addEventListener('dragleave', () => els.stage.classList.remove('dragover'));
  els.stage.addEventListener('drop', (e) => {
    e.preventDefault(); els.stage.classList.remove('dragover');
    if (state.mode === 'processing' || state.mode === 'recording') return;
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) { stopCamera(); handleFile(file, false); }
  });
  els.sCalMode.addEventListener('change', () => { syncCalibrationUI(); persistForm(); });
  [els.sWalkway, els.sSpanA, els.sSpanB, els.sTreadmill, els.sFps, els.sOverlay, els.sAutoSave].forEach(el => el.addEventListener('change', () => { syncCalibrationUI(); persistForm(); }));
  [els.sSpanA, els.sSpanB].forEach(el => el.addEventListener('input', syncCalibrationUI));
  document.querySelectorAll('.side-panel input, .side-panel select, .side-panel textarea').forEach(el => el.addEventListener('change', persistForm));

  els.btnPdf.addEventListener('click', exportPDF);
  els.btnPrint.addEventListener('click', printReport);
  els.btnJson.addEventListener('click', exportJSON);
  els.btnCsv.addEventListener('click', exportCSV);
  els.btnSaveHist.addEventListener('click', () => saveCurrentToHistory(false));
  els.btnNewAnalysis.addEventListener('click', () => switchView('analyze'));
  els.btnBackAnalyze.addEventListener('click', () => switchView('analyze'));
  els.historyList.addEventListener('click', (e) => {
    const openId = e.target && e.target.getAttribute && e.target.getAttribute('data-open');
    const delId = e.target && e.target.getAttribute && e.target.getAttribute('data-del');
    if (openId) openHistory(openId);
    if (delId) deleteHistory(delId);
  });
  /* calibration field visibility also responds to height changes */
  els.fHeight.addEventListener('input', persistForm);
  window.addEventListener('beforeunload', () => { try { stopStream(); } catch (e) { /* ignore */ } });
}

function init() {
  [
    'stage', 'video', 'overlay', 'placeholder', 'hudSource', 'hudPerf', 'liveBar', 'liveSpeed', 'liveCadence', 'liveStride', 'liveRom', 'liveSym', 'liveScore', 'recTime',
    'progressBox', 'progressTitle', 'progressBar', 'progressDetail', 'progressPct', 'btnCancel',
    'btnCamera', 'btnRecord', 'btnStop', 'btnUpload', 'fileInput', 'statusLine',
    'fName', 'fPid', 'fAge', 'fSex', 'fHeight', 'fWeight', 'fDiagnosis', 'fAffected', 'fDevice', 'fClinician', 'fNotes',
    'sCalMode', 'calWalkwayRow', 'sWalkway', 'sSpanA', 'sSpanB', 'spanValA', 'spanValB', 'calTreadmillRow', 'sTreadmill', 'sFps', 'sOverlay', 'sAutoSave', 'calHeightHint',
    'reportToolbar', 'reportSheet', 'reportEmpty', 'reportStatus', 'reportScroll', 'btnPdf', 'btnPrint', 'btnJson', 'btnCsv', 'btnSaveHist', 'btnNewAnalysis', 'btnBackAnalyze',
    'historyList', 'historyEmpty', 'toast'
  ].forEach(id => { els[id] = $(id); });

  /* restore saved form data */
  let savedPatient = null, savedSettings = null;
  try { savedPatient = JSON.parse(localStorage.getItem(LS_PATIENT) || 'null'); } catch (e) { /* ignore */ }
  try { savedSettings = JSON.parse(localStorage.getItem(LS_SETTINGS) || 'null'); } catch (e) { /* ignore */ }
  fillPatient(savedPatient || {});
  applySettings(savedSettings);
  syncCalibrationUI();
  bindEvents();
  setMode('idle');
  setStatus('Ready. Start the camera or upload a walking video.');
  renderHistory();
  switchView('analyze');

  const params = new URLSearchParams(location.search);
  if (params.get('autotest') === '1') {
    setTimeout(() => runAutotest(params), 300);
  } else if (params.get('view') && ['analyze', 'report', 'history', 'guide'].indexOf(params.get('view')) >= 0) {
    switchView(params.get('view'));
  }
}

document.addEventListener('DOMContentLoaded', init);
