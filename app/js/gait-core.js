/* ============================================================================
 * Sakib Gait Analyzer — gait-core.js
 * Signal processing and metrics engine for 2D markerless gait analysis.
 * Input : frames [{ t (s), p: Array(33) of [x, y, visibility] (normalized) }]
 * Output: full quantitative gait analysis (spatiotemporal + kinematics).
 * Based on the methodology of: "Comparing Artificial Intelligence Models for
 * Video-Based Gait and Movement Pattern Analysis" (University of Dhaka, IMT).
 * ========================================================================== */
(function (global) {
  'use strict';

  /* MediaPipe Pose landmark indices */
  const LM = {
    NOSE: 0,
    LSHOULDER: 11, RSHOULDER: 12,
    LELBOW: 13, RELBOW: 14,
    LWRIST: 15, RWRIST: 16,
    LHIP: 23, RHIP: 24,
    LKNEE: 25, RKNEE: 26,
    LANKLE: 27, RANKLE: 28,
    LHEEL: 29, RHEEL: 30,
    LFOOT: 31, RFOOT: 32
  };

  /* Adult normative reference values (level, comfortable walking) */
  const NORMS = {
    speed: [1.0, 1.6],          // m/s
    cadence: [90, 125],          // steps/min
    strideRatioH: [0.74, 0.92],  // stride length / height
    stepRatioH: [0.37, 0.46],    // step length / height
    strideTime: [0.85, 1.3],     // s
    stancePct: [56, 64],         // %
    swingPct: [36, 44],          // %
    doubleSupportPct: [18, 26],  // %
    hipFlexion: [20, 40],        // deg
    hipExtension: [5, 20],       // deg (magnitude)
    hipRom: [30, 50],            // deg
    kneeAtHS: [0, 15],           // deg
    kneeStancePeak: [12, 28],    // deg
    kneeSwingPeak: [50, 72],     // deg
    kneeRom: [48, 72],           // deg
    ankleDorsi: [5, 18],         // deg
    anklePlantar: [8, 22],       // deg
    ankleRom: [20, 38],          // deg
    trunkLean: [-3, 10],         // deg (forward positive)
    shoulderTilt: [0, 5],        // deg
    strideTimeCV: [0, 4],        // %
    strideLengthCV: [0, 4],      // %
    symmetryRatio: [0.9, 1.1],   // left / right ratio (SSI)
    verticalOscillation: [0.02, 0.06] // m
  };

  /* ----------------------------- math helpers ----------------------------- */
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function round(v, d) {
    if (!isNum(v)) return null;
    const k = Math.pow(10, d === undefined ? 2 : d);
    return Math.round(v * k) / k;
  }
  function mean(a) {
    let s = 0, c = 0;
    for (let i = 0; i < a.length; i++) if (isNum(a[i])) { s += a[i]; c++; }
    return c ? s / c : NaN;
  }
  function sd(a) {
    const m = mean(a);
    if (!isNum(m)) return NaN;
    let s = 0, c = 0;
    for (let i = 0; i < a.length; i++) if (isNum(a[i])) { s += (a[i] - m) * (a[i] - m); c++; }
    return c > 1 ? Math.sqrt(s / (c - 1)) : NaN;
  }
  function median(a) {
    const v = [];
    for (let i = 0; i < a.length; i++) if (isNum(a[i])) v.push(a[i]);
    if (!v.length) return NaN;
    v.sort(function (x, y) { return x - y; });
    const m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }
  function percentile(a, p) {
    const v = [];
    for (let i = 0; i < a.length; i++) if (isNum(a[i])) v.push(a[i]);
    if (!v.length) return NaN;
    v.sort(function (x, y) { return x - y; });
    const idx = (v.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return v[lo] + (v[hi] - v[lo]) * (idx - lo);
  }
  function minOf(a) {
    let m = Infinity;
    for (let i = 0; i < a.length; i++) if (isNum(a[i]) && a[i] < m) m = a[i];
    return m === Infinity ? NaN : m;
  }
  function maxOf(a) {
    let m = -Infinity;
    for (let i = 0; i < a.length; i++) if (isNum(a[i]) && a[i] > m) m = a[i];
    return m === -Infinity ? NaN : m;
  }
  function sumOf(a) {
    let s = 0;
    for (let i = 0; i < a.length; i++) if (isNum(a[i])) s += a[i];
    return s;
  }
  /* ratio-based symmetry index: 100 = perfect symmetry */
  function symIndex(l, r) {
    if (!isNum(l) || !isNum(r) || (Math.abs(l) + Math.abs(r)) < 1e-9) return NaN;
    const m = (Math.abs(l) + Math.abs(r)) / 2;
    return clamp(100 * (1 - Math.abs(Math.abs(l) - Math.abs(r)) / m), 0, 100);
  }
  function asymPct(l, r) {
    if (!isNum(l) || !isNum(r) || (Math.abs(l) + Math.abs(r)) < 1e-9) return NaN;
    return 100 * Math.abs(Math.abs(l) - Math.abs(r)) / ((Math.abs(l) + Math.abs(r)) / 2);
  }
  function ratio(l, r) {
    if (!isNum(l) || !isNum(r) || Math.abs(r) < 1e-9) return NaN;
    return l / r;
  }

  /* ===================== v2.0 signal processing (3D world) ================= */
  /* Zero-lag 4th-order Butterworth low-pass (2nd-order biquad, forward + backward).
     Short gaps are linearly interpolated first; long gaps stay NaN. */
  function zeroLagFilter(times, vals, cutoffHz) {
    const n = vals.length;
    const filled = fillSeries(times, vals, 0.35);
    let dts = [];
    for (let i = 1; i < n; i++) { const d = times[i] - times[i - 1]; if (isNum(d) && d > 1e-5) dts.push(d); }
    const dt = median(dts) || 1 / 30;
    const fs = 1 / dt;
    const fc = Math.max(0.4, Math.min(cutoffHz || 6, 0.45 * fs));
    const wc = Math.tan(Math.PI * fc / fs);
    const k1 = Math.SQRT2 * wc, k2 = wc * wc, a0 = 1 + k1 + k2;
    const b0 = k2 / a0, b1 = 2 * b0, b2 = b0;
    const a1 = 2 * (k2 - 1) / a0, a2 = (1 - k1 + k2) / a0;
    function run(src, reverse) {
      const out = new Float64Array(n).fill(NaN);
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0, inSeg = false;
      for (let q = 0; q < n; q++) {
        const i = reverse ? n - 1 - q : q;
        const x = src[i];
        if (!isNum(x)) { inSeg = false; continue; }
        if (!inSeg) { x1 = x2 = y1 = y2 = x; inSeg = true; }
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        out[i] = y;
      }
      return out;
    }
    const fwd = run(filled.vals, false);
    const out = run(fwd, true);
    return { vals: out, cutoffHz: fc, fs: fs };
  }

  /* v2.0 motion pipeline.
     - Camera viewing angle (obliquity from side-on) is estimated from the 3D world hip
       axis (MediaPipe worldLandmarks).
     - Image landmarks are visibility-gated (0.65 feet / 0.50 other joints), gap-filled and
       filtered with a zero-lag 4th-order Butterworth low-pass (6 Hz at normal frame rates).
     - The sagittal (forward, up) coordinates are reconstructed from the image landmarks,
       with the forward component divided by cos(camera obliquity). This removes the 45 deg
       oblique foreshortening while keeping the accurate image coordinates.
     - Per-frame stature (in image height units) gives a dynamic pixel-to-metre scale. */
  function prepareMotion(frames, S, aspect) {
    const n = frames.length;
    let wcount = 0;
    for (let i = 0; i < n; i++) if (frames[i].w && frames[i].w.length >= 33) wcount++;
    const hasWorld = wcount >= Math.max(4, Math.ceil(n * 0.5));

    /* --- A. camera viewing angle + shoulder roll from 3D world landmarks --- */
    const WKEYS = [11, 12, 23, 24];
    const world = {};
    let obliquityDeg = NaN, cosObliq = 1;
    if (hasWorld) {
      WKEYS.forEach(function (k) {
        const xr = new Float64Array(n).fill(NaN), yr = new Float64Array(n).fill(NaN), zr = new Float64Array(n).fill(NaN);
        for (let i = 0; i < n; i++) {
          const w = frames[i].w, q = w && w[k]; if (!q) continue;
          const p2 = frames[i].p && frames[i].p[k];
          const v = (q.length > 3 && isNum(q[3])) ? q[3] : (p2 ? p2[2] : 1);
          if (v >= 0.5 && isNum(q[0]) && isNum(q[1]) && isNum(q[2])) { xr[i] = q[0]; yr[i] = q[1]; zr[i] = q[2]; }
        }
        world[k] = { x: zeroLagFilter(S.t, xr, 6).vals, y: zeroLagFilter(S.t, yr, 6).vals, z: zeroLagFilter(S.t, zr, 6).vals };
      });
      const obls = [];
      for (let i = 0; i < n; i++) {
        const lx = world[24].x[i] - world[23].x[i], ly = world[24].y[i] - world[23].y[i], lz = world[24].z[i] - world[23].z[i];
        if (isNum(lx) && isNum(ly) && isNum(lz)) {
          const d = Math.hypot(lx, ly, lz);
          if (d > 0.05 && d < 0.6) obls.push(Math.atan2(Math.hypot(lx, ly), Math.abs(lz)) * 180 / Math.PI);
        }
      }
      obliquityDeg = median(obls);
    }
    const oblClamped = isNum(obliquityDeg) ? clamp(obliquityDeg, 0, 60) : 0;
    cosObliq = Math.cos(oblClamped * Math.PI / 180);

    /* --- B. filtered 2D image landmark series (visibility gate) --- */
    const KEY = [0, 11, 12, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
    const P = {};
    let cutoffHz = 6, fs = 30;
    KEY.forEach(function (k) {
      const xr = new Float64Array(n).fill(NaN), yr = new Float64Array(n).fill(NaN);
      for (let i = 0; i < n; i++) {
        const p = frames[i].p && frames[i].p[k]; if (!p) continue;
        const gate = k >= 27 ? 0.65 : 0.50;
        if (p[2] >= gate && isNum(p[0]) && isNum(p[1])) { xr[i] = p[0] * aspect; yr[i] = p[1]; }
      }
      const fx = zeroLagFilter(S.t, xr, 6); cutoffHz = fx.cutoffHz; fs = fx.fs;
      P[k] = { x: fx.vals, y: zeroLagFilter(S.t, yr, 6).vals };
    });

    /* --- C. walking direction in the image plane from foot progression (heel -> toe) --- */
    const fdx = [], fdy = [];
    for (let i = 0; i < n; i++) {
      [[29, 31], [30, 32]].forEach(function (q) {
        const ax = P[q[1]].x[i] - P[q[0]].x[i], ay = P[q[1]].y[i] - P[q[0]].y[i];
        if (isNum(ax) && isNum(ay)) { const L = Math.hypot(ax, ay); if (L > 0.015 && L < 0.4) { fdx.push(ax / L); fdy.push(ay / L); } }
      });
    }
    let f2x = median(fdx), f2y = median(fdy);
    if (!isNum(f2x) || !isNum(f2y) || Math.hypot(f2x, f2y) < 0.3) { f2x = 1; f2y = 0; }
    const f2n = Math.hypot(f2x, f2y); f2x /= f2n; f2y /= f2n;

    /* --- D. sagittal (forward, up) coordinates, corrected for the oblique view ---
       image vector = F * cos(obliq) * (f2x, f2y) + U * (0, -1)  --> solve for F and U */
    const a = cosObliq * f2x, b = cosObliq * f2y;
    const useSag = hasWorld && Math.abs(a) > 0.22;
    const F = {}, U = {};
    KEY.forEach(function (k) {
      const fa = new Float64Array(n).fill(NaN), ua = new Float64Array(n).fill(NaN);
      if (useSag) {
        for (let i = 0; i < n; i++) {
          const x = P[k].x[i], y = P[k].y[i];
          if (isNum(x) && isNum(y)) { const Fv = x / a; fa[i] = Fv; ua[i] = b * Fv - y; }
        }
      }
      F[k] = fa; U[k] = ua;
    });

    /* --- E. per-frame body stature in image height units (dynamic scale source) --- */
    const stature2D = new Float64Array(n).fill(NaN);
    for (let i = 0; i < n; i++) {
      const nose = P[0].y[i];
      let foot = -Infinity;
      [27, 28, 29, 30, 31, 32].forEach(function (k) { const y = P[k].y[i]; if (isNum(y) && y > foot) foot = y; });
      if (isNum(nose) && isFinite(foot)) {
        const st = (foot - nose) / 0.905;
        if (st > 0.15 && st < 1.3) stature2D[i] = st;
      }
    }

    /* --- F. foot landmark confidence (2D visibility) --- */
    let footOk = 0, footTot = 0;
    for (let i = 0; i < n; i++) {
      const p = frames[i].p; if (!p) continue;
      footTot++;
      const vmin = Math.min(p[27][2], p[28][2], p[29][2], p[30][2], p[31][2], p[32][2]);
      if (vmin >= 0.65) footOk++;
    }
    return {
      hasWorld: hasWorld, useSag: useSag, obliquityDeg: obliquityDeg, cosObliq: cosObliq, world: world,
      P: P, F: F, U: U, fwd2DX: f2x, fwd2DY: f2y, stature2D: stature2D,
      footVisPct: footTot ? 100 * footOk / footTot : NaN, cutoffHz: cutoffHz, fs: fs
    };
  }

  /* Sagittal joint angles from the oblique-corrected sagittal coordinates (F, U). */
  function worldAnglesAt(WP, i) {
    const out = {};
    function gF(k) { const a = WP.F[k]; return a ? a[i] : NaN; }
    function gU(k) { const a = WP.U[k]; return a ? a[i] : NaN; }
    function midF(p, q) { const x = gF(p), y = gF(q); return isNum(x) && isNum(y) ? (x + y) / 2 : NaN; }
    function midU(p, q) { const x = gU(p), y = gU(q); return isNum(x) && isNum(y) ? (x + y) / 2 : NaN; }
    function pv(f1, u1, f0, u0) {
      if (!isNum(f1) || !isNum(u1) || !isNum(f0) || !isNum(u0)) return null;
      return [f1 - f0, u1 - u0];
    }
    function kneeSide(hip, knee, ankle) {
      const t = pv(gF(knee), gU(knee), gF(hip), gU(hip));   // thigh: hip -> knee
      const s = pv(gF(ankle), gU(ankle), gF(knee), gU(knee)); // shank: knee -> ankle
      if (!t || !s) return NaN;
      const cross = t[0] * s[1] - t[1] * s[0], dot = t[0] * s[0] + t[1] * s[1];
      const phi = Math.atan2(cross, dot) * 180 / Math.PI;
      let k = -phi;
      if (Math.abs(k) < 2.5) k = 0;
      return clamp(k, -8, 140);
    }
    function hipSide(shoulder, hip, knee) {
      const u = pv(gF(shoulder), gU(shoulder), gF(hip), gU(hip)); // trunk: hip -> shoulder
      const v = pv(gF(knee), gU(knee), gF(hip), gU(hip));        // thigh: hip -> knee
      if (!u || !v) return NaN;
      const trunkTilt = Math.atan2(u[0], u[1]) * 180 / Math.PI;
      const thighFromDown = Math.atan2(v[0], -v[1]) * 180 / Math.PI;
      return clamp(thighFromDown + trunkTilt, -30, 130);
    }
    function ankleSide(knee, ankle, heel, toe) {
      if (!isNum(gF(heel)) || !isNum(gF(toe)) || !isNum(gF(knee)) || !isNum(gF(ankle))) return NaN;
      const s = pv(gF(knee), gU(knee), gF(ankle), gU(ankle)); // shank: ankle -> knee
      const f = pv(gF(toe), gU(toe), gF(heel), gU(heel));     // foot: heel -> toe
      if (!s || !f) return NaN;
      const fl = Math.hypot(f[0], f[1]);
      if (fl < 0.015 || fl > 0.4) return NaN;
      const cross = s[0] * f[1] - s[1] * f[0], dot = s[0] * f[0] + s[1] * f[1];
      const theta = Math.atan2(cross, dot) * 180 / Math.PI;
      return clamp(theta + 90, -45, 35);
    }
    out.kneeL = kneeSide(LM.LHIP, LM.LKNEE, LM.LANKLE);
    out.kneeR = kneeSide(LM.RHIP, LM.RKNEE, LM.RANKLE);
    out.hipL = hipSide(LM.LSHOULDER, LM.LHIP, LM.LKNEE);
    out.hipR = hipSide(LM.RSHOULDER, LM.RHIP, LM.RKNEE);
    out.ankleL = ankleSide(LM.LKNEE, LM.LANKLE, LM.LHEEL, LM.LFOOT);
    out.ankleR = ankleSide(LM.RKNEE, LM.RANKLE, LM.RHEEL, LM.RFOOT);
    /* trunk forward lean: hip mid -> shoulder mid, 0 = upright, positive = forward */
    const us = pv(midF(11, 12), midU(11, 12), midF(23, 24), midU(23, 24));
    out.lean = us ? Math.atan2(us[0], us[1]) * 180 / Math.PI : NaN;
    /* shoulder roll (tilt out of horizontal) from 3D world landmarks */
    if (WP.world && WP.world[11] && WP.world[12]) {
      const w11 = WP.world[11], w12 = WP.world[12];
      const sx = w12.x[i] - w11.x[i], sy = w12.y[i] - w11.y[i], sz = w12.z[i] - w11.z[i];
      const L = Math.hypot(sx, sy, sz);
      out.tilt = (isNum(sx) && L > 0.05) ? Math.asin(clamp(Math.abs(sy) / L, 0, 1)) * 180 / Math.PI : NaN;
    } else out.tilt = NaN;
    /* forward ankle reach relative to hip centre (sagittal image units) */
    out.ankRelL = gF(27) - midF(23, 24);
    out.ankRelR = gF(28) - midF(23, 24);
    /* wrist forward position relative to shoulder (sagittal image units) */
    out.wrelL = gF(15) - gF(11);
    out.wrelR = gF(16) - gF(12);
    return out;
  }

  /* ------------------------- series construction -------------------------- */
  function buildSeries(frames, aspect) {
    const n = frames.length;
    const S = {
      t: new Float64Array(n), aspect: aspect,
      valid: new Uint8Array(n), vis: new Float32Array(n),
      hipL: new Float32Array(n).fill(NaN), hipR: new Float32Array(n).fill(NaN),
      kneeL: new Float32Array(n).fill(NaN), kneeR: new Float32Array(n).fill(NaN),
      ankleL: new Float32Array(n).fill(NaN), ankleR: new Float32Array(n).fill(NaN),
      lean: new Float32Array(n).fill(NaN), tilt: new Float32Array(n).fill(NaN),
      pelX: new Float32Array(n).fill(NaN), pelY: new Float32Array(n).fill(NaN),
      cL: new Float32Array(n).fill(NaN), cR: new Float32Array(n).fill(NaN),
      fxL: new Float32Array(n).fill(NaN), fxR: new Float32Array(n).fill(NaN),
      wrelL: new Float32Array(n).fill(NaN), wrelR: new Float32Array(n).fill(NaN),
      shLx: new Float32Array(n).fill(NaN), shRx: new Float32Array(n).fill(NaN),
      ankRelL: new Float32Array(n).fill(NaN), ankRelR: new Float32Array(n).fill(NaN),
      noseY: new Float32Array(n).fill(NaN)
    };
    let facing = 1;

    function sub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
    /* signed flexion-like angle at a joint: 0 when proximal & distal are collinear */
    function flexAt(prox, joint, dist, invert) {
      const u = sub(prox, joint), v = sub(dist, joint);
      const cross = u[0] * v[1] - u[1] * v[0];
      const dot = u[0] * v[0] + u[1] * v[1];
      const phi = Math.atan2(cross, dot) * 180 / Math.PI;
      const mag = 180 - Math.abs(phi);
      const s = (cross >= 0 ? 1 : -1) * (invert ? -1 : 1) * facing;
      // near full extension the sign of `cross` is noisy: fade to 0
      const val = s * mag;
      return clamp(Math.abs(val) < 3 ? 0 : val, -10, 150);
    }

    /* Pass 1: facing direction from pelvis drift or foot orientation */
    const times = [], pelXs = [];
    for (let i = 0; i < n; i++) {
      S.t[i] = frames[i].t;
      const p = frames[i].p;
      const hipL = p[LM.LHIP], hipR = p[LM.RHIP];
      if (hipL && hipR && hipL[2] > 0.25 && hipR[2] > 0.25) {
        S.pelX[i] = ((hipL[0] + hipR[0]) / 2) * aspect;
        S.pelY[i] = (hipL[1] + hipR[1]) / 2;
        times.push(S.t[i]); pelXs.push(S.pelX[i]);
      }
    }
    let facingSign = 1;
    if (times.length > 4) {
      const t0 = times[0], tM = mean(times);
      let num = 0, den = 0;
      for (let i = 0; i < times.length; i++) { const dt = times[i] - tM; num += dt * (pelXs[i] - mean(pelXs)); den += dt * dt; }
      const slope = den > 0 ? num / den : 0;
      const drift = slope * (times[times.length - 1] - times[0]);
      if (Math.abs(drift) > 0.3) facingSign = drift > 0 ? 1 : -1;
      else {
        const dirs = [];
        for (let i = 0; i < n; i++) {
          const p = frames[i].p, h = p[LM.LHEEL], f = p[LM.LFOOT], h2 = p[LM.RHEEL], f2 = p[LM.RFOOT];
          if (h && f && h[2] > 0.3 && f[2] > 0.3) dirs.push(f[0] - h[0]);
          if (h2 && f2 && h2[2] > 0.3 && f2[2] > 0.3) dirs.push(f2[0] - h2[0]);
        }
        const md = median(dirs);
        if (isNum(md) && Math.abs(md) > 0.01) facingSign = md > 0 ? 1 : -1;
      }
    }
    facing = facingSign;

    /* v2.0 motion pipeline (3D camera-angle guide + oblique-corrected sagittal kinematics) */
    S.world = prepareMotion(frames, S, aspect);

    /* Pass 2: derived signals */
    for (let i = 0; i < n; i++) {
      const p = frames[i].p;
      const P = function (k) { return [p[k][0] * aspect, -p[k][1]]; }; // math coords (y up), units = image height
      const V = function (k) { return p[k] ? p[k][2] : 0; };
      const keyKeys = [LM.LSHOULDER, LM.RSHOULDER, LM.LHIP, LM.RHIP, LM.LKNEE, LM.RKNEE, LM.LANKLE, LM.RANKLE];
      let vs = 0;
      for (let k = 0; k < keyKeys.length; k++) vs += V(keyKeys[k]);
      vs /= keyKeys.length;
      S.vis[i] = vs;
      const okCore = V(LM.LHIP) > 0.2 && V(LM.RHIP) > 0.2 && V(LM.LKNEE) > 0.2 && V(LM.RKNEE) > 0.2 && V(LM.LANKLE) > 0.15 && V(LM.RANKLE) > 0.15;
      S.valid[i] = (vs >= 0.32 && okCore) ? 1 : 0;

      if (V(LM.LSHOULDER) > 0.2 && V(LM.LHIP) > 0.2 && V(LM.LKNEE) > 0.2 && V(LM.LANKLE) > 0.2) {
        S.hipL[i] = flexAt(P(LM.LSHOULDER), P(LM.LHIP), P(LM.LKNEE), true);
        S.kneeL[i] = flexAt(P(LM.LHIP), P(LM.LKNEE), P(LM.LANKLE), false);
      }
      if (V(LM.RSHOULDER) > 0.2 && V(LM.RHIP) > 0.2 && V(LM.RKNEE) > 0.2 && V(LM.RANKLE) > 0.2) {
        S.hipR[i] = flexAt(P(LM.RSHOULDER), P(LM.RHIP), P(LM.RKNEE), true);
        S.kneeR[i] = flexAt(P(LM.RHIP), P(LM.RKNEE), P(LM.RANKLE), false);
      }
      /* ankle: dorsiflexion positive (neutral standing = 0) */
      function ankleCalc(kneeK, ankK, heelK, footK) {
        if (!(V(kneeK) > 0.25 && V(ankK) > 0.25 && V(heelK) > 0.45 && V(footK) > 0.45)) return NaN;
        const u = sub(P(kneeK), P(ankK));      // shank, pointing up
        const v = sub(P(footK), P(heelK));     // foot, heel -> toe
        const cross = u[0] * v[1] - u[1] * v[0];
        const dot = u[0] * v[0] + u[1] * v[1];
        const phi = Math.atan2(cross, dot) * 180 / Math.PI;
        const vlen = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
      if (vlen < 0.035 || vlen > 0.32) return NaN;
        return clamp(90 + facing * phi, -35, 25);
      }
      S.ankleL[i] = ankleCalc(LM.LKNEE, LM.LANKLE, LM.LHEEL, LM.LFOOT);
      S.ankleR[i] = ankleCalc(LM.RKNEE, LM.RANKLE, LM.RHEEL, LM.RFOOT);

      /* foot contact height (image coords, y down; larger = lower/longer) */
      function contact(ankK, heelK, footK) {
        const a = p[ankK], h = p[heelK], f = p[footK];
        let best = NaN;
        const take = function (pt, minV) { if (pt && pt[2] > minV) best = isNum(best) ? Math.max(best, pt[1]) : pt[1]; };
        take(a, 0.2); take(h, 0.3); take(f, 0.3);
        return best;
      }
      S.cL[i] = contact(LM.LANKLE, LM.LHEEL, LM.LFOOT);
      S.cR[i] = contact(LM.RANKLE, LM.RHEEL, LM.RFOOT);
      function footX(ankK, heelK, footK) {
        const a = p[ankK], h = p[heelK], f = p[footK];
        if (h && h[2] > 0.3) return (h[0] + (f && f[2] > 0.3 ? 0.5 * (f[0] - h[0]) : 0)) * aspect;
        if (f && f[2] > 0.3) return f[0] * aspect;
        if (a) return a[0] * aspect;
        return NaN;
      }
      S.fxL[i] = footX(LM.LANKLE, LM.LHEEL, LM.LFOOT);
      S.fxR[i] = footX(LM.RANKLE, LM.RHEEL, LM.RFOOT);

      /* trunk & shoulders */
      if (V(LM.LSHOULDER) > 0.2 && V(LM.RSHOULDER) > 0.2 && V(LM.LHIP) > 0.2 && V(LM.RHIP) > 0.2) {
        const shMid = [(P(LM.LSHOULDER)[0] + P(LM.RSHOULDER)[0]) / 2, (P(LM.LSHOULDER)[1] + P(LM.RSHOULDER)[1]) / 2];
        const hpMid = [(P(LM.LHIP)[0] + P(LM.RHIP)[0]) / 2, (P(LM.LHIP)[1] + P(LM.RHIP)[1]) / 2];
        const u = sub(shMid, hpMid);
        S.lean[i] = facing * Math.atan2(u[0], u[1]) * 180 / Math.PI;
        const d = sub(P(LM.RSHOULDER), P(LM.LSHOULDER));
        let ang = Math.atan2(d[1], d[0]) * 180 / Math.PI;
        if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        S.tilt[i] = ang;
      }
      if (V(LM.LWRIST) > 0.25 && V(LM.LSHOULDER) > 0.2) S.wrelL[i] = (p[LM.LWRIST][0] - p[LM.LSHOULDER][0]) * aspect;
      if (V(LM.RWRIST) > 0.25 && V(LM.RSHOULDER) > 0.2) S.wrelR[i] = (p[LM.RWRIST][0] - p[LM.RSHOULDER][0]) * aspect;
      if (V(LM.LSHOULDER) > 0.2) S.shLx[i] = p[LM.LSHOULDER][0] * aspect;
      if (V(LM.RSHOULDER) > 0.2) S.shRx[i] = p[LM.RSHOULDER][0] * aspect;
      if (V(LM.NOSE) > 0.3) S.noseY[i] = p[LM.NOSE][1];
      /* forward reach of each ankle relative to the pelvis (facing-corrected) */
      if (isNum(S.pelX[i])) {
        if (V(LM.LANKLE) > 0.25) S.ankRelL[i] = facing * (p[LM.LANKLE][0] * aspect - S.pelX[i]);
        if (V(LM.RANKLE) > 0.25) S.ankRelR[i] = facing * (p[LM.RANKLE][0] * aspect - S.pelX[i]);
      }
      /* v2.0: replace 2D angles and lengths with oblique-corrected sagittal values */
      if (S.world && S.world.useSag) {
        const A = worldAnglesAt(S.world, i);
        S.kneeL[i] = A.kneeL; S.kneeR[i] = A.kneeR;
        S.hipL[i] = A.hipL; S.hipR[i] = A.hipR;
        S.ankleL[i] = A.ankleL; S.ankleR[i] = A.ankleR;
        S.lean[i] = A.lean; S.tilt[i] = A.tilt;
        S.ankRelL[i] = A.ankRelL; S.ankRelR[i] = A.ankRelR;
        S.wrelL[i] = A.wrelL; S.wrelR[i] = A.wrelR;
      }
    }
    S.facing = facing;
    return S;
  }

  /* ------------------------- gap fill & smoothing ------------------------- */
  function fillSeries(times, arr, maxGap) {
    const n = arr.length;
    const out = new Float64Array(n);
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) { out[i] = arr[i]; mask[i] = isNum(arr[i]) ? 1 : 0; }
    let i = 0;
    while (i < n) {
      if (!isNum(out[i])) {
        let j = i;
        while (j < n && !isNum(out[j])) j++;
        const prev = i - 1, next = j;
        if (prev >= 0 && next < n && (times[next] - times[prev]) <= maxGap) {
          for (let k = prev + 1; k < next; k++) {
            const w = (times[k] - times[prev]) / (times[next] - times[prev]);
            out[k] = out[prev] + (out[next] - out[prev]) * w;
            mask[k] = 1;
          }
        }
        i = j;
      } else i++;
    }
    return { vals: out, mask: mask };
  }
  function smoothSeries(times, vals, mask, winSec) {
    const n = vals.length, out = new Float64Array(n).fill(NaN);
    const half = winSec / 2;
    for (let i = 0; i < n; i++) {
      if (!mask[i]) { out[i] = NaN; continue; }
      let s = 0, c = 0;
      for (let j = i; j >= 0 && times[i] - times[j] <= half; j--) if (mask[j]) { s += vals[j]; c++; }
      for (let j = i + 1; j < n && times[j] - times[i] <= half; j++) if (mask[j]) { s += vals[j]; c++; }
      out[i] = c ? s / c : NaN;
    }
    return out;
  }
  function medianSeries(times, vals, mask, winSec) {
    const n = vals.length, out = new Float64Array(n).fill(NaN), half = winSec / 2;
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue;
      const w = [];
      for (let j = i; j >= 0 && times[i] - times[j] <= half; j--) if (mask[j] && isNum(vals[j])) w.push(vals[j]);
      for (let j = i + 1; j < n && times[j] - times[i] <= half; j++) if (mask[j] && isNum(vals[j])) w.push(vals[j]);
      if (w.length) { w.sort(function (a, b) { return a - b; }); out[i] = w[w.length >> 1]; }
    }
    return out;
  }
  function sampleAt(times, arr, t) {
    const n = times.length;
    if (!n) return NaN;
    if (t <= times[0]) return arr[0];
    if (t >= times[n - 1]) return arr[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
    const v0 = arr[lo], v1 = arr[hi];
    if (!isNum(v0) || !isNum(v1)) {
      // nearest finite within a short gap
      for (let d = 1; d < 6; d++) {
        if (isNum(arr[lo - d]) && isNum(arr[hi + d])) break;
      }
      return isNum(v0) ? v0 : (isNum(v1) ? v1 : NaN);
    }
    const w = (t - times[lo]) / (times[hi] - times[lo] || 1);
    return v0 + (v1 - v0) * clamp(w, 0, 1);
  }
  function rangeStats(times, arr, t0, t1) {
    const v = [];
    for (let i = 0; i < times.length; i++) if (times[i] >= t0 && times[i] <= t1 && isNum(arr[i])) v.push(arr[i]);
    if (!v.length) return { n: 0, mean: NaN, sd: NaN, min: NaN, max: NaN };
    return { n: v.length, mean: mean(v), sd: sd(v), min: minOf(v), max: maxOf(v) };
  }
  function windowMax(times, arr, t0, t1) {
    let m = -Infinity;
    for (let i = 0; i < times.length; i++) if (times[i] >= t0 && times[i] <= t1 && isNum(arr[i]) && arr[i] > m) m = arr[i];
    return m === -Infinity ? NaN : m;
  }
  function windowMin(times, arr, t0, t1) {
    let m = Infinity;
    for (let i = 0; i < times.length; i++) if (times[i] >= t0 && times[i] <= t1 && isNum(arr[i]) && arr[i] < m) m = arr[i];
    return m === Infinity ? NaN : m;
  }
  function windowMean(times, arr, t0, t1) {
    const v = [];
    for (let i = 0; i < times.length; i++) if (times[i] >= t0 && times[i] <= t1 && isNum(arr[i])) v.push(arr[i]);
    return mean(v);
  }

  /* --------------------------- heel strike detection ----------------------- */
  function detectHeelStrikes(times, cRaw, opts) {
    opts = opts || {};
    const minSep = opts.minSep || 0.26;
    const n = times.length;
    const f = fillSeries(times, cRaw, 0.35);
    const sm = smoothSeries(times, medianSeries(times, f.vals, f.mask, 0.10), f.mask, 0.06);
    const validIdx = [];
    for (let i = 0; i < n; i++) if (f.mask[i]) validIdx.push(i);
    if (validIdx.length < 8) return [];
    const lift = percentile(validIdx.map(function (i) { return f.vals[i]; }), 0.95) -
      percentile(validIdx.map(function (i) { return f.vals[i]; }), 0.05);
    if (!(lift > 0.002)) return [];
    const minProm = Math.max(opts.minProm || 0.0022, (opts.promFactor || 0.30) * lift);

    /* local maxima of smoothed contact-height signal */
    const peaks = [];
    for (let i = 1; i < n - 1; i++) {
      if (!f.mask[i] || !f.mask[i - 1] || !f.mask[i + 1]) continue;
      const a = sm[i - 1], b = sm[i], c = sm[i + 1];
      if (!(b >= a && b > c)) continue;
      if (peaks.length && peaks[peaks.length - 1].i === i - 1) {
        if (b > peaks[peaks.length - 1].val) { peaks[peaks.length - 1].i = i; peaks[peaks.length - 1].val = b; }
        continue;
      }
      let lmin = Infinity, rmin = Infinity;
      for (let j = i - 1; j >= 0 && times[i] - times[j] <= 0.5; j--) if (f.mask[j] && sm[j] < lmin) lmin = sm[j];
      for (let j = i + 1; j < n && times[j] - times[i] <= 0.5; j++) if (f.mask[j] && sm[j] < rmin) rmin = sm[j];
      const base = Math.max(isNum(lmin) ? lmin : b, isNum(rmin) ? rmin : b);
      const prom = b - base;
      if (prom >= minProm) peaks.push({ i: i, val: b, prom: prom });
    }
    /* greedy keep by prominence with refractory period 0.26 s */
    const sorted = peaks.slice().sort(function (a, b) { return b.prom - a.prom; });
    const kept = [];
    for (let k = 0; k < sorted.length; k++) {
      const pk = sorted[k];
      let clash = false;
      for (let m = 0; m < kept.length; m++) if (Math.abs(times[kept[m].i] - times[pk.i]) < minSep) { clash = true; break; }
      if (!clash) kept.push(pk);
    }
    kept.sort(function (a, b) { return a.i - b.i; });
    /* parabolic sub-frame refinement */
    const out = [];
    for (let k = 0; k < kept.length; k++) {
      const i = kept[k].i;
      if (i < 1 || i >= n - 1) continue;
      const y1 = sm[i - 1], y2 = sm[i], y3 = sm[i + 1];
      let dt = 0;
      if (isNum(y1) && isNum(y3)) {
        const den = y1 - 2 * y2 + y3;
        if (Math.abs(den) > 1e-9) dt = clamp(0.5 * (y1 - y3) / den, -0.5, 0.5);
      }
      const step = (times[Math.min(n - 1, i + 1)] - times[Math.max(0, i - 1)]) / 2;
      out.push({ t: times[i] + dt * step, idx: i, prom: kept[k].prom, c: kept[k].val });
    }
    return out;
  }

  /* ------------------------------ calibration ----------------------------- */
  function estimateScale(S, cal, warnings) {
    const calOut = { mode: cal.mode || 'height', heightM: cal.heightM || 1.70, walkwayM: cal.walkwayM || 4.0, xA: cal.xA === undefined ? 0.05 : cal.xA, xB: cal.xB === undefined ? 0.95 : cal.xB, treadmillKmh: cal.treadmillKmh || 4.0 };
    let scale = NaN;
    if (calOut.mode === 'walkway') {
      const span = Math.max(0.05, (calOut.xB - calOut.xA)) * S.aspect;
      scale = calOut.walkwayM / span;
      calOut.scaleMPerUnit = scale;
      calOut.method = 'Walkway calibration (' + calOut.walkwayM + ' m walkway)';
      return calOut;
    }
    /* height-based: nose sits at ~90.5 % of stature above the ground */
    const t = S.t, n = t.length;
    const statures = [];
    for (let i = 0; i < n; i++) {
      if (!S.valid[i] || !isNum(S.noseY[i])) continue;
      let foot = -Infinity;
      const sh = [S.cL[i], S.cR[i]];
      for (let k = 0; k < 2; k++) if (isNum(sh[k]) && sh[k] > foot) foot = sh[k];
      if (!isNum(foot)) continue;
      const s = (foot - S.noseY[i]) / 0.905;
      if (s > 0.25 && s < 2.2) statures.push(s);
    }
    const med = median(statures);
    if (isNum(med) && med > 0) {
      scale = calOut.heightM / med;
      calOut.method = 'Stature calibration (' + (calOut.heightM * 100).toFixed(0) + ' cm)';
    } else {
      scale = calOut.heightM / 0.9;
      if (warnings) warnings.push('Body scale could not be measured reliably; default proportions were used for distance estimates.');
      calOut.method = 'Default proportions (fallback)';
    }
    calOut.scaleMPerUnit = scale;
    return calOut;
  }

  /* ------------------------------- main entry ----------------------------- */
  function analyze(frames, opts) {
    opts = opts || {};
    const aspect = opts.aspect || 16 / 9;
    const warnings = [];
    const n = frames ? frames.length : 0;
    if (n < 8) {
      return { error: 'The recording is too short to analyse. Record at least 3–4 seconds of continuous walking.' };
    }
    const S = buildSeries(frames, aspect);
    const cal = estimateScale(S, opts.calibration || {}, warnings);
    const scale = cal.scaleMPerUnit;
    const facing = S.facing;
    const isTreadmill = cal.mode === 'treadmill';
    const beltSpeed = (cal.treadmillKmh || 4) / 3.6;

    /* v2.0: dynamic per-frame stature scale (image-height stature from oblique-corrected landmarks) */
    const WP = (S.world && S.world.useSag) ? S.world : null;
    let WPscale = null;
    if (WP) {
      const stature = WP.stature2D;
      const heightM0 = cal.heightM || 1.7;
      const sMask = new Uint8Array(n);
      let anySt = 0;
      for (let i = 0; i < n; i++) if (isNum(stature[i])) { sMask[i] = 1; anySt++; }
      const globalStat = anySt ? median(Array.prototype.slice.call(stature)) : NaN;
      const globalFac = (isNum(globalStat) && globalStat > 0.15) ? heightM0 / globalStat : 2.3;
      const roll = anySt ? medianSeries(S.t, stature, sMask, 0.6) : null;
      const fac = new Float64Array(n).fill(globalFac);
      if (roll) for (let i = 0; i < n; i++) if (isNum(roll[i]) && roll[i] > 0.1) fac[i] = clamp(heightM0 / roll[i], globalFac * 0.65, globalFac * 1.6);
      function fArr(k) {
        const a = new Float64Array(n).fill(NaN), src = WP.F[k];
        for (let i = 0; i < n; i++) if (isNum(src[i])) a[i] = src[i] * fac[i];
        return a;
      }
      function relArr(k1, k0) {
        const a = new Float64Array(n).fill(NaN);
        for (let i = 0; i < n; i++) {
          const x1 = WP.F[k1][i], x0 = WP.F[k0][i];
          if (isNum(x1) && isNum(x0)) a[i] = (x1 - x0) * fac[i];
        }
        return a;
      }
      /* vertical pelvis oscillation: hip height after removing the linear forward-position trend
         (walking toward/away from the camera moves the pelvis vertically in the image) */
      const pelUp = new Float64Array(n).fill(NaN);
      const hipYm = new Float64Array(n).fill(NaN);
      const px = [], py = [];
      for (let i = 0; i < n; i++) {
        const y1 = WP.P[23].y[i], y2 = WP.P[24].y[i], f1 = WP.F[23][i], f2 = WP.F[24][i];
        if (isNum(y1) && isNum(y2) && isNum(f1) && isNum(f2)) {
          hipYm[i] = (y1 + y2) / 2;
          const fx = (f1 + f2) / 2;
          px.push(fx); py.push(hipYm[i]);
        }
      }
      if (px.length > 6) {
        let sx = 0, sy = 0; for (let k = 0; k < px.length; k++) { sx += px[k]; sy += py[k]; }
        const mx = sx / px.length, my = sy / px.length;
        let num = 0, den = 0;
        for (let k = 0; k < px.length; k++) { num += (px[k] - mx) * (py[k] - my); den += (px[k] - mx) * (px[k] - mx); }
        const slope = den > 1e-9 ? num / den : 0;
        for (let i = 0; i < n; i++) {
          if (isNum(hipYm[i])) {
            const fx = (isNum(WP.F[23][i]) && isNum(WP.F[24][i])) ? (WP.F[23][i] + WP.F[24][i]) / 2 : mx;
            pelUp[i] = -(hipYm[i] - (my + slope * (fx - mx))) * fac[i];
          }
        }
      }
      const ankL = fArr(27), ankR = fArr(28);
      const hipF = new Float64Array(n).fill(NaN);
      for (let i = 0; i < n; i++) {
        const a = WP.F[23][i], b = WP.F[24][i];
        if (isNum(a) && isNum(b)) hipF[i] = ((a + b) / 2) * fac[i];
      }
      const relL = new Float64Array(n).fill(NaN), relR = new Float64Array(n).fill(NaN);
      for (let i = 0; i < n; i++) {
        if (isNum(ankL[i]) && isNum(hipF[i])) relL[i] = ankL[i] - hipF[i];
        if (isNum(ankR[i]) && isNum(hipF[i])) relR[i] = ankR[i] - hipF[i];
      }
      S.ankRelL = relL; S.ankRelR = relR;
      WPscale = {
        fac: fac, globalFac: globalFac,
        scaleMode: isNum(globalStat) ? 'Dynamic per-frame stature (oblique-corrected)' : 'Body height (default scale)',
        fwd2DX: WP.fwd2DX, fwd2DY: WP.fwd2DY,
        ankFwdL: ankL, ankFwdR: ankR,
        armRelL: relArr(15, 11), armRelR: relArr(16, 12), pelUp: pelUp
      };
    }

    /* filled + smoothed working copies */
    function makeWork(arr, maxJump) {
      const f = fillSeries(S.t, arr, 0.3);
      let base = f.vals;
      if (maxJump) {
        /* reject isolated spikes that deviate strongly from the local median */
        const medLong = medianSeries(S.t, f.vals, f.mask, 0.7);
        const cleaned = new Float64Array(f.vals.length);
        for (let k = 0; k < f.vals.length; k++) {
          const v = f.vals[k], m = medLong[k];
          cleaned[k] = (isNum(v) && isNum(m) && Math.abs(v - m) > maxJump) ? m : v;
        }
        base = cleaned;
      }
      const med = medianSeries(S.t, base, f.mask, 0.24);
      return { vals: f.vals, mask: f.mask, sm: smoothSeries(S.t, med, f.mask, 0.14) };
    }
    function workFilled(arr) {
      const f = fillSeries(S.t, arr, 0.3);
      return { vals: f.vals, mask: f.mask, sm: f.vals };
    }
    const W = WPscale ? {
      kneeL: workFilled(S.kneeL), kneeR: workFilled(S.kneeR),
      hipL: workFilled(S.hipL), hipR: workFilled(S.hipR),
      ankleL: workFilled(S.ankleL), ankleR: workFilled(S.ankleR),
      lean: workFilled(S.lean), tilt: workFilled(S.tilt),
      pelX: makeWork(S.pelX), pelY: makeWork(S.pelY),
      wrelL: workFilled(S.wrelL), wrelR: workFilled(S.wrelR),
      cL: makeWork(S.cL), cR: makeWork(S.cR),
      fxL: makeWork(S.fxL), fxR: makeWork(S.fxR)
    } : {
      kneeL: makeWork(S.kneeL), kneeR: makeWork(S.kneeR),
      hipL: makeWork(S.hipL), hipR: makeWork(S.hipR),
      ankleL: makeWork(S.ankleL, 14), ankleR: makeWork(S.ankleR, 14),
      lean: makeWork(S.lean), tilt: makeWork(S.tilt),
      pelX: makeWork(S.pelX), pelY: makeWork(S.pelY),
      wrelL: makeWork(S.wrelL), wrelR: makeWork(S.wrelR),
      cL: makeWork(S.cL), cR: makeWork(S.cR),
      fxL: makeWork(S.fxL), fxR: makeWork(S.fxR)
    };

    /* ---------------- heel strikes ---------------- */
    /* initial contact (heel strike) = peak forward reach of the ankle relative to the pelvis */
    let strikesL, strikesR;
    if (WPscale) {
      /* heel strike: peak of the left-right ankle separation (left ahead = left strike, right ahead = right strike) */
      const diffArr = new Float64Array(n).fill(NaN), negArr = new Float64Array(n).fill(NaN);
      for (let i = 0; i < n; i++) {
        if (isNum(S.ankRelL[i]) && isNum(S.ankRelR[i])) { diffArr[i] = S.ankRelL[i] - S.ankRelR[i]; negArr[i] = -diffArr[i]; }
      }
      const so = { minSep: 0.45, promFactor: 0.28, minProm: 0.02 };
      strikesL = detectHeelStrikes(S.t, diffArr, so);
      strikesR = detectHeelStrikes(S.t, negArr, so);
    } else {
      const strikeOpts = { minSep: 0.55, promFactor: 0.2, minProm: 0.004 };
      strikesL = detectHeelStrikes(S.t, S.ankRelL, strikeOpts);
      strikesR = detectHeelStrikes(S.t, S.ankRelR, strikeOpts);
    }
    if (strikesL.length + strikesR.length < 2) {
      /* fallback: vertical foot-contact signal */
      strikesL = detectHeelStrikes(S.t, S.cL);
      strikesR = detectHeelStrikes(S.t, S.cR);
    }
    let strikes = [];
    strikesL.forEach(function (e) { strikes.push({ t: e.t, idx: e.idx, side: 'left', prom: e.prom }); });
    strikesR.forEach(function (e) { strikes.push({ t: e.t, idx: e.idx, side: 'right', prom: e.prom }); });
    strikes.sort(function (a, b) { return a.t - b.t; });

    /* validity sanity: drop strikes in frames where landmarks are missing */
    strikes = strikes.filter(function (s) { return isNum(S.cL[s.idx]) || isNum(S.cR[s.idx]); });

    /* enforce left/right alternation: a walker cannot strike the same foot twice in a row
       within one stride; remove the weaker of conflicting same-side strikes. */
    (function reconcile() {
      let changed = true, guard = 0;
      while (changed && guard++ < 200) {
        changed = false;
        for (let i = 0; i + 1 < strikes.length; i++) {
          const dt = strikes[i + 1].t - strikes[i].t;
          /* same foot twice inside one stride, or two strikes impossibly close in time */
          if ((strikes[i].side === strikes[i + 1].side && dt < 0.55) || dt < 0.25) {
            const drop = (strikes[i].prom || 0) >= (strikes[i + 1].prom || 0) ? i + 1 : i;
            strikes.splice(drop, 1);
            changed = true;
            break;
          }
        }
      }
    })();

    /* walking segment */
    let validFrames = 0;
    for (let i = 0; i < n; i++) if (S.valid[i]) validFrames++;
    const validPct = 100 * validFrames / n;
    let walkStart = S.t[0], walkEnd = S.t[n - 1];
    if (strikes.length >= 2) {
      walkStart = Math.max(S.t[0], strikes[0].t - 0.05);
      walkEnd = Math.min(S.t[n - 1], strikes[strikes.length - 1].t + 0.05);
    } else {
      let fi = -1, li = -1;
      for (let i = 0; i < n; i++) if (S.valid[i]) { if (fi < 0) fi = i; li = i; }
      if (fi >= 0) { walkStart = S.t[fi]; walkEnd = S.t[li]; }
      warnings.push('Fewer than two foot strikes were detected; spatiotemporal results are limited. Ensure the full body is visible from the side.');
    }
    const walkDur = Math.max(0.001, walkEnd - walkStart);

    /* ---------------- cycles & toe-off ---------------- */
    function toeOffForSide(side) {
      const my = strikes.filter(function (s) { return s.side === side; });
      const kW = side === 'left' ? W.kneeL : W.kneeR;
      const cycles = [];
      for (let k = 0; k + 1 < my.length; k++) {
        const a = my[k], b = my[k + 1];
        const dt = b.t - a.t;
        if (dt < 0.5 || dt > 2.6) continue;
        /* peak knee flexion (mid-swing) inside the stride */
        let peakIdx = -1, peakVal = -Infinity;
        for (let i = a.idx + 1; i < b.idx; i++) {
          if (S.t[i] < a.t + 0.1 * dt || S.t[i] > b.t - 0.03) continue;
          if (!kW.mask[i] || !isNum(kW.sm[i])) continue;
          if (kW.sm[i] > peakVal) { peakVal = kW.sm[i]; peakIdx = i; }
        }
        if (peakIdx < 0 || !isNum(peakVal)) continue;
        /* toe-off = rising crossing of the knee-flexion threshold before mid-swing */
        const thr = clamp(0.5 * peakVal, 14, 32);
        let ti = peakIdx;
        while (ti > a.idx + 1 && isNum(kW.sm[ti - 1]) && kW.sm[ti - 1] > thr) ti--;
        let toeOff = S.t[ti];
        if (ti > 0 && isNum(kW.sm[ti]) && isNum(kW.sm[ti - 1]) && kW.sm[ti] !== kW.sm[ti - 1]) {
          const w = (thr - kW.sm[ti - 1]) / (kW.sm[ti] - kW.sm[ti - 1]);
          toeOff = S.t[ti - 1] + clamp(w, 0, 1) * (S.t[ti] - S.t[ti - 1]);
        }
        if (!(toeOff > a.t + 0.25 * dt && toeOff < b.t - 0.08 * dt)) toeOff = a.t + 0.6 * dt;
        cycles.push({
          side: side, tStart: a.t, tEnd: b.t, toeOff: toeOff,
          strideTime: dt, stanceTime: toeOff - a.t, swingTime: b.t - toeOff,
          stancePct: 100 * (toeOff - a.t) / dt, swingPct: 100 * (b.t - toeOff) / dt,
          peakSwingFlex: peakVal
        });
      }
      return cycles;
    }
    const cyclesL = toeOffForSide('left');
    const cyclesR = toeOffForSide('right');
    const allCycles = cyclesL.concat(cyclesR).sort(function (a, b) { return a.tStart - b.tStart; });

    /* ---------------- steps (consecutive strikes) ---------------- */
    const steps = [];
    for (let k = 0; k + 1 < strikes.length; k++) {
      const a = strikes[k], b = strikes[k + 1];
      const dt = b.t - a.t;
      if (dt < 0.22 || dt > 1.6) continue;
      steps.push({ from: a.side, to: b.side, t0: a.t, t1: b.t, time: dt });
    }

    /* ---------------- speed & lengths (hip-relative 3D in v2.0) ---------------- */
    const pelXa = sampleAt(S.t, W.pelX.vals, walkStart);
    const pelXb = sampleAt(S.t, W.pelX.vals, walkEnd);
    const pelvisImageDistance = isNum(pelXa) && isNum(pelXb) ? Math.max(0, (pelXb - pelXa) * facing) * scale : 0;
    const imgSpeed = pelvisImageDistance / walkDur;
    const imgVisited = [];
    for (let i = 0; i < n; i++) if (S.t[i] >= walkStart && S.t[i] <= walkEnd && isNum(S.pelX[i])) imgVisited.push(S.pelX[i] / aspect);
    const imgRange = imgVisited.length > 3 ? (maxOf(imgVisited) - minOf(imgVisited)) : NaN;

    function stepLengthFor(st) {
      if (WPscale) {
        /* distance between the two ankles at heel strike (hip-relative, 3D metric) */
        const arrNew = st.to === 'left' ? WPscale.ankFwdL : WPscale.ankFwdR;
        const arrOld = st.from === 'left' ? WPscale.ankFwdL : WPscale.ankFwdR;
        const pNew = sampleAt(S.t, arrNew, st.t1);
        const pOld = sampleAt(S.t, arrOld, st.t1);
        if (isNum(pNew) && isNum(pOld)) {
          const L = Math.abs(pNew - pOld);
          if (L > 0.03 && L < 1.5) return L;
        }
        if (isTreadmill) return beltSpeed * st.time;
        return NaN;
      }
      if (isTreadmill) {
        const fxNew = st.to === 'left' ? W.fxL : W.fxR;
        const fxOld = st.from === 'left' ? W.fxL : W.fxR;
        const pNew = sampleAt(S.t, fxNew.vals, st.t1);
        const pOld = sampleAt(S.t, fxOld.vals, st.t0 + 0.02);
        if (isNum(pNew) && isNum(pOld)) return Math.abs(pNew - pOld) * scale;
        return beltSpeed * st.time;
      }
      const x0 = sampleAt(S.t, W.pelX.vals, st.t0), x1 = sampleAt(S.t, W.pelX.vals, st.t1);
      if (isNum(x0) && isNum(x1)) return Math.abs(x1 - x0) * scale;
      return NaN;
    }
    steps.forEach(function (st) { st.length = stepLengthFor(st); });
    const stepsLR = steps.filter(function (s) { return s.from === 'left' && s.to === 'right'; }).map(function (s) { return s.length; });
    const stepsRL = steps.filter(function (s) { return s.from === 'right' && s.to === 'left'; }).map(function (s) { return s.length; });
    const stepLenMean = mean(steps.map(function (s) { return s.length; }).filter(isNum));

    function cycleLength(c) {
      if (isTreadmill) return beltSpeed * c.strideTime;
      if (WPscale) {
        /* stride = the two consecutive steps inside this cycle */
        const inside = steps.filter(function (s) { return s.t0 >= c.tStart - 0.12 && s.t1 <= c.tEnd + 0.12 && isNum(s.length); });
        if (inside.length >= 2) return inside.reduce(function (a, s) { return a + s.length; }, 0);
        return isNum(stepLenMean) ? 2 * stepLenMean : NaN;
      }
      const x0 = sampleAt(S.t, W.pelX.vals, c.tStart), x1 = sampleAt(S.t, W.pelX.vals, c.tEnd);
      if (isNum(x0) && isNum(x1)) return Math.abs(x1 - x0) * scale;
      return NaN;
    }
    allCycles.forEach(function (c) {
      c.strideLength = cycleLength(c);
      c.speed = c.strideTime > 0 ? c.strideLength / c.strideTime : NaN;
      c.stepTime = NaN;
      /* step time: opposite strike within the stride */
      for (let k = 0; k < strikes.length; k++) {
        if (strikes[k].side !== c.side && strikes[k].t > c.tStart + 0.05 && strikes[k].t < c.tEnd - 0.05) { c.stepTime = strikes[k].t - c.tStart; c.oppStrike = strikes[k].t; break; }
      }
    });
    const strideLensL = cyclesL.map(function (c) { return c.strideLength; });
    const strideLensR = cyclesR.map(function (c) { return c.strideLength; });
    const cycleSpeeds = allCycles.map(function (c) { return c.speed; });

    /* ---------------- cadence ---------------- */
    let cadence = NaN;
    if (strikes.length >= 2) cadence = 60 * (strikes.length - 1) / (strikes[strikes.length - 1].t - strikes[0].t);
    else if (isNum(mean(steps.map(function (s) { return s.time; })))) cadence = 60 / mean(steps.map(function (s) { return s.time; }));

    let walkSpeed;
    if (isTreadmill) walkSpeed = beltSpeed;
    else if (WPscale && isNum(stepLenMean) && isNum(cadence)) walkSpeed = stepLenMean * cadence / 60;
    else walkSpeed = pelvisImageDistance > 0.05 ? pelvisImageDistance / walkDur : NaN;
    if (!isTreadmill && !isNum(walkSpeed) && WPscale && cycleSpeeds.length) walkSpeed = Math.abs(mean(cycleSpeeds));
    const distance = isTreadmill ? beltSpeed * walkDur : (isNum(walkSpeed) ? walkSpeed * walkDur : 0);
    const speedPrimary = isTreadmill ? beltSpeed :
      (WPscale && isNum(walkSpeed) ? walkSpeed : (cycleSpeeds.length >= 2 ? Math.abs(mean(cycleSpeeds)) : (isNum(walkSpeed) ? walkSpeed : Math.abs(mean(cycleSpeeds)))));

    /* moving-camera (panning) detection: hip stays central in the frame while the person is clearly walking */
    let panningDetected = false;
    if (WPscale && isNum(walkSpeed) && walkSpeed > 0.35 && allCycles.length >= 1) {
      if ((isNum(imgRange) && imgRange < 0.15) || imgSpeed < 0.35 * walkSpeed) panningDetected = true;
    }
    if (!isTreadmill && !isNum(walkSpeed) && !(cycleSpeeds.length)) warnings.push('Walking speed could not be estimated. Check calibration and camera position (side view, full body in frame).');

    /* ---------------- stance / swing / support fractions ---------------- */
    function intervalsFor(cycles) {
      const iv = [];
      asd: for (let k = 0; k < cycles.length; k++) iv.push([cycles[k].tStart, cycles[k].toeOff]);
      return iv;
    }
    const ivL = intervalsFor(cyclesL), ivR = intervalsFor(cyclesR);
    function inIv(iv, t) { for (let k = 0; k < iv.length; k++) if (t >= iv[k][0] && t <= iv[k][1]) return true; return false; }
    let stanceLp = NaN, stanceRp = NaN, dblPct = NaN, singleLp = NaN, singleRp = NaN;
    /* phase fractions are sampled only where complete cycles exist */
    let phaseStart = walkStart, phaseEnd = walkEnd;
    if (allCycles.length) {
      phaseStart = allCycles[0].tStart;
      phaseEnd = allCycles[allCycles.length - 1].tEnd;
    }
    if (ivL.length && ivR.length && phaseEnd > phaseStart) {
      let cL = 0, cR = 0, cB = 0, cLonly = 0, cRonly = 0, cnt = 0;
      const dtS = 0.01;
      for (let tt = phaseStart; tt <= phaseEnd; tt += dtS) {
        const a = inIv(ivL, tt), b = inIv(ivR, tt);
        cnt++;
        if (a) cL++; if (b) cR++;
        if (a && b) cB++; else if (a) cLonly++; else if (b) cRonly++;
      }
      stanceLp = 100 * cL / cnt; stanceRp = 100 * cR / cnt; dblPct = 100 * cB / cnt;
      singleLp = 100 * cLonly / cnt; singleRp = 100 * cRonly / cnt;
    } else if (allCycles.length) {
      stanceLp = cyclesL.length ? mean(cyclesL.map(function (c) { return c.stancePct; })) : NaN;
      stanceRp = cyclesR.length ? mean(cyclesR.map(function (c) { return c.stancePct; })) : NaN;
    }
    function stanceTimeOf(cycles, side) {
      return cycles.length ? mean(cycles.map(function (c) { return c.stanceTime; })) : NaN;
    }
    function swingTimeOf(cycles, side) {
      return cycles.length ? mean(cycles.map(function (c) { return c.swingTime; })) : NaN;
    }

    /* ---------------- kinematic summaries ---------------- */
    function jointSummary(times, arr, t0, t1) {
      const st = rangeStats(times, arr, t0, t1);
      st.rom = st.n ? st.max - st.min : NaN;
      return st;
    }
    const K = {};
    ['hip', 'knee', 'ankle'].forEach(function (j) {
      K[j] = {
        left: jointSummary(S.t, S[j + 'L'], walkStart, walkEnd),
        right: jointSummary(S.t, S[j + 'R'], walkStart, walkEnd)
      };
    });
    /* event-specific kinematic values averaged over cycles */
    function eventAverage(cycles, work, fn) {
      const vals = [];
      for (let k = 0; k < cycles.length; k++) {
        const c = cycles[k];
        let val;
        if (fn === 'atHS') val = windowMean(S.t, work.sm, c.tStart - 0.05, c.tStart + 0.07);
        else if (fn === 'atTO') val = windowMean(S.t, work.sm, c.toeOff - 0.06, c.toeOff + 0.04);
        else if (fn === 'stanceMax') val = windowMax(S.t, work.sm, c.tStart, c.toeOff);
        else if (fn === 'stanceMean') val = windowMean(S.t, work.sm, c.tStart, c.toeOff);
        else if (fn === 'swingMax') val = windowMax(S.t, work.sm, c.toeOff, c.tEnd);
        else if (fn === 'swingMin') val = windowMin(S.t, work.sm, c.toeOff, c.tEnd);
        else if (fn === 'swingMean') val = windowMean(S.t, work.sm, c.toeOff, c.tEnd);
        else if (fn === 'cycleMin') val = windowMin(S.t, work.sm, c.tStart, c.tEnd);
        else if (fn === 'cycleMax') val = windowMax(S.t, work.sm, c.tStart, c.tEnd);
        if (isNum(val)) vals.push(val);
      }
      return vals.length ? mean(vals) : NaN;
    }
    K.knee.left.atHS = eventAverage(cyclesL, W.kneeL, 'atHS');
    K.knee.right.atHS = eventAverage(cyclesR, W.kneeR, 'atHS');
    K.knee.left.peakStance = eventAverage(cyclesL, W.kneeL, 'stanceMax');
    K.knee.right.peakStance = eventAverage(cyclesR, W.kneeR, 'stanceMax');
    K.knee.left.peakSwing = eventAverage(cyclesL, W.kneeL, 'swingMax');
    K.knee.right.peakSwing = eventAverage(cyclesR, W.kneeR, 'swingMax');
    function safeMin(a, b) { if (isNum(a) && isNum(b)) return Math.min(a, b); return isNum(a) ? a : b; }
    K.knee.left.min = safeMin(K.knee.left.min, eventAverage(cyclesL, W.kneeL, 'cycleMin'));
    K.knee.right.min = safeMin(K.knee.right.min, eventAverage(cyclesR, W.kneeR, 'cycleMin'));
    K.hip.left.atHS = eventAverage(cyclesL, W.hipL, 'atHS');
    K.hip.right.atHS = eventAverage(cyclesR, W.hipR, 'atHS');
    K.hip.left.peakFlexion = K.hip.left.max;
    K.hip.right.peakFlexion = K.hip.right.max;
    K.hip.left.peakExtension = K.hip.left.min;
    K.hip.right.peakExtension = K.hip.right.min;
    K.ankle.left.atHS = eventAverage(cyclesL, W.ankleL, 'atHS');
    K.ankle.right.atHS = eventAverage(cyclesR, W.ankleR, 'atHS');
    K.ankle.left.atTO = eventAverage(cyclesL, W.ankleL, 'atTO');
    K.ankle.right.atTO = eventAverage(cyclesR, W.ankleR, 'atTO');
    K.ankle.left.swingMin = eventAverage(cyclesL, W.ankleL, 'swingMin');
    K.ankle.right.swingMin = eventAverage(cyclesR, W.ankleR, 'swingMin');
    K.ankle.left.swingMean = eventAverage(cyclesL, W.ankleL, 'swingMean');
    K.ankle.right.swingMean = eventAverage(cyclesR, W.ankleR, 'swingMean');
    K.ankle.left.dorsiMax = K.ankle.left.max;
    K.ankle.right.dorsiMax = K.ankle.right.max;
    K.ankle.left.plantarMax = isNum(K.ankle.left.min) ? -K.ankle.left.min : NaN;
    K.ankle.right.plantarMax = isNum(K.ankle.right.min) ? -K.ankle.right.min : NaN;

    /* trunk, posture, arm swing, oscillation */
    const leanVals = [];
    for (let i = 0; i < n; i++) if (S.t[i] >= walkStart && S.t[i] <= walkEnd && S.valid[i] && isNum(S.lean[i])) leanVals.push(S.lean[i]);
    const tiltVals = [];
    for (let i = 0; i < n; i++) if (S.t[i] >= walkStart && S.t[i] <= walkEnd && S.valid[i] && isNum(S.tilt[i])) tiltVals.push(Math.abs(S.tilt[i]));
    function ampBase(times, arr, t0, t1) {
      const v = [];
      for (let i = 0; i < times.length; i++) if (times[i] >= t0 && times[i] <= t1 && isNum(arr[i])) v.push(arr[i]);
      return v.length > 4 ? (percentile(v, 0.95) - percentile(v, 0.05)) : NaN;
    }
    const armL = WPscale ? ampBase(S.t, WPscale.armRelL, walkStart, walkEnd) : ampBase(S.t, W.wrelL.sm, walkStart, walkEnd) * scale;
    const armR = WPscale ? ampBase(S.t, WPscale.armRelR, walkStart, walkEnd) : ampBase(S.t, W.wrelR.sm, walkStart, walkEnd) * scale;
    const oscillation = WPscale ? ampBase(S.t, WPscale.pelUp, walkStart, walkEnd) : ampBase(S.t, W.pelY.sm, walkStart, walkEnd) * scale;
    const trunk = {
      leanMean: mean(leanVals), leanAbsMean: mean(leanVals.map(Math.abs)),
      leanMax: maxOf(leanVals), leanMin: minOf(leanVals),
      tiltMean: mean(tiltVals), tiltMax: maxOf(tiltVals),
      oscillation_m: oscillation,
      armLeft_m: armL, armRight_m: armR,
      armAsymPct: asymPct(armL, armR)
    };
    const ANKLE_DEFAULT = 0;
    const K2 = {
      hip: K.hip, knee: K.knee, ankle: K.ankle,
      trunk: trunk
    };

    /* ---------------- gait cycle curves (0-100 %) ---------------- */
    function buildCurve(work, cycles) {
      const m = 101;
      const samples = [];
      const use = cycles.length ? cycles : [{ tStart: walkStart, tEnd: walkEnd }];
      for (let k = 0; k < use.length; k++) {
        const c = use[k];
        const row = new Float64Array(m).fill(NaN);
        let ok = 0;
        for (let j = 0; j < m; j++) {
          const tt = c.tStart + (c.tEnd - c.tStart) * j / (m - 1);
          const v = sampleAt(S.t, work.sm, tt);
          if (isNum(v)) { row[j] = v; ok++; }
        }
        if (ok >= m * 0.6) samples.push(row);
      }
      const meanArr = new Array(m).fill(null), sdArr = new Array(m).fill(null);
      if (samples.length) {
        for (let j = 0; j < m; j++) {
          const col = [];
          for (let k = 0; k < samples.length; k++) if (isNum(samples[k][j])) col.push(samples[k][j]);
          if (col.length) { meanArr[j] = round(mean(col), 2); sdArr[j] = round(sd(col), 2); }
        }
      }
      return { mean: meanArr, sd: sdArr, n: samples.length };
    }
    const curves = {
      hip: { left: buildCurve(W.hipL, cyclesL), right: buildCurve(W.hipR, cyclesR) },
      knee: { left: buildCurve(W.kneeL, cyclesL), right: buildCurve(W.kneeR, cyclesR) },
      ankle: { left: buildCurve(W.ankleL, cyclesL), right: buildCurve(W.ankleR, cyclesR) }
    };

    /* ---------------- 3D motion reconstruction (for 3D skeleton report figures) ---------------- */
    let motion3d = null;
    if (WPscale) {
      const c0 = allCycles.length ? allCycles[Math.floor(allCycles.length / 2)] : { tStart: walkStart, tEnd: walkEnd };
      const N = 21;
      const JK = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
      const LAT = { 0: 0, 11: -0.11, 12: 0.11, 13: -0.13, 14: 0.13, 15: -0.13, 16: 0.13, 23: -0.085, 24: 0.085, 25: -0.075, 26: 0.075, 27: -0.065, 28: 0.065, 29: -0.062, 30: 0.062, 31: -0.06, 32: 0.06 };
      const hM = (cal.heightM || 1.7) / 1.7;
      function interp(arr, tt) {
        if (!arr) return NaN;
        const t = S.t, nA = arr.length;
        if (tt <= t[0]) return arr[0];
        if (tt >= t[nA - 1]) return arr[nA - 1];
        let lo = 0, hi = nA - 1;
        while (hi - lo > 1) { const md = (lo + hi) >> 1; if (t[md] <= tt) lo = md; else hi = md; }
        const a = arr[lo], b = arr[hi];
        const w = (tt - t[lo]) / Math.max(1e-6, t[hi] - t[lo]);
        if (!isNum(a) && !isNum(b)) return NaN;
        if (!isNum(a)) return b;
        if (!isNum(b)) return a;
        return a + w * (b - a);
      }
      function idxAt(tt) {
        const t = S.t, nA = t.length;
        if (tt <= t[0]) return 0;
        if (tt >= t[nA - 1]) return nA - 1;
        let lo = 0, hi = nA - 1;
        while (hi - lo > 1) { const md = (lo + hi) >> 1; if (t[md] <= tt) lo = md; else hi = md; }
        return (tt - t[lo]) < (t[hi] - tt) ? lo : hi;
      }
      const joints = {};
      JK.forEach(function (k) { joints[k] = []; });
      for (let j = 0; j < N; j++) {
        const tt = c0.tStart + (c0.tEnd - c0.tStart) * j / (N - 1);
        const hf = (interp(WP.F[23], tt) + interp(WP.F[24], tt)) / 2;
        const hu = (interp(WP.U[23], tt) + interp(WP.U[24], tt)) / 2;
        const fM = WPscale.fac[idxAt(tt)] || WPscale.globalFac || 1;
        JK.forEach(function (k) {
          const f = interp(WP.F[k], tt), u = interp(WP.U[k], tt);
          let fw = (f - hf) * fM, uw = (u - hu) * fM;
          if (!isNum(fw)) fw = 0; if (!isNum(uw)) uw = 0;
          joints[k].push([round(fw, 3), round(LAT[k] * hM, 3), round(uw, 3)]);
        });
      }
      const phaseNames = ['Initial contact', 'Loading response', 'Mid-stance', 'Terminal stance', 'Pre-swing', 'Initial swing', 'Mid-swing', 'Terminal swing'];
      const phases = [];
      for (let j = 0; j < N; j++) {
        const p = 100 * j / (N - 1);
        const stP = isNum(c0.stancePct) ? c0.stancePct : 60;
        phases.push({ pct: p, name: p < 10 ? phaseNames[1] : p < stP * 0.5 ? phaseNames[2] : p < stP - 10 ? phaseNames[3] : p < stP ? phaseNames[4] : p < stP + 13 ? phaseNames[5] : p < stP + 27 ? phaseNames[6] : p < 95 ? phaseNames[7] : phaseNames[0] });
      }
      motion3d = {
        cycle: { side: c0.side, tStart: round(c0.tStart, 3), tEnd: round(c0.tEnd, 3), toeOff: round(c0.toeOff, 3), strideTime: round(c0.strideTime, 3), stancePct: round(c0.stancePct, 1) },
        n: N, pct: phases.map(function (x) { return round(x.pct, 1); }),
        phases: phases.map(function (x) { return x.name; }),
        joints: joints,
        note: 'Sagittal forward/up reconstructed from filtered 2D landmarks with camera-obliquity correction; lateral (x) offset estimated from body proportions (shoulder/hip ±0.11/0.085 m, knees ±0.075 m, ankles ±0.065 m scaled to height).'
      };
    }

    /* ---------------- speed / velocity series (for timeline chart) ---------------- */
    const tGrid = [];
    const speedSeries = [];
    const stepT = Math.max(0.05, (S.t[n - 1] - S.t[0]) / 400);
    for (let tt = S.t[0]; tt <= S.t[n - 1] + 1e-9; tt += stepT) {
      let v = NaN;
      if (isTreadmill) v = beltSpeed;
      else if (WPscale) {
        for (let k = 0; k < allCycles.length; k++) {
          if (tt >= allCycles[k].tStart && tt <= allCycles[k].tEnd && isNum(allCycles[k].speed)) { v = allCycles[k].speed; break; }
        }
      } else {
        const x1 = sampleAt(S.t, W.pelX.vals, tt - 0.15), x2 = sampleAt(S.t, W.pelX.vals, tt + 0.15);
        if (isNum(x1) && isNum(x2)) v = Math.abs(x2 - x1) * scale / 0.3;
      }
      tGrid.push(round(tt, 2));
      speedSeries.push(isNum(v) ? round(v, 2) : null);
    }

    /* ---------------- variability ---------------- */
    const strideTimesAll = allCycles.map(function (c) { return c.strideTime; });
    const strideLensAll = allCycles.map(function (c) { return c.strideLength; }).filter(isNum);
    const stepTimesAll = steps.map(function (s) { return s.time; });
    const variability = {
      strideTimeCV: isNum(sd(strideTimesAll)) && mean(strideTimesAll) > 0 ? 100 * sd(strideTimesAll) / mean(strideTimesAll) : NaN,
      strideLengthCV: strideLensAll.length > 1 && mean(strideLensAll) > 0 ? 100 * sd(strideLensAll) / mean(strideLensAll) : NaN,
      stepTimeCV: stepTimesAll.length > 1 && mean(stepTimesAll) > 0 ? 100 * sd(stepTimesAll) / mean(stepTimesAll) : NaN,
      speedCV: cycleSpeeds.length > 1 && Math.abs(mean(cycleSpeeds)) > 0.01 ? 100 * sd(cycleSpeeds) / Math.abs(mean(cycleSpeeds)) : NaN,
      strideTimeSD: sd(strideTimesAll),
      stepTimeSD: sd(stepTimesAll)
    };

    /* ---------------- symmetry ---------------- */
    const strideLenL = mean(strideLensL), strideLenR = mean(strideLensR);
    const stepLRm = mean(stepsLR), stepRLm = mean(stepsRL);
    const stanceL = stanceTimeOf(cyclesL), stanceR = stanceTimeOf(cyclesR);
    const swingL = swingTimeOf(cyclesL), swingR = swingTimeOf(cyclesR);
    const hipRomL = K.hip.left.rom, hipRomR = K.hip.right.rom;
    const kneeRomL = K.knee.left.rom, kneeRomR = K.knee.right.rom;
    const ankleRomL = K.ankle.left.rom, ankleRomR = K.ankle.right.rom;
    const symmetry = {
      ssi: ratio(strideLenL, strideLenR),                    // Stride Symmetry Index (L / R), 1.0 = perfect
      strideLengthRatio: ratio(strideLenL, strideLenR),
      asymmetryPct: asymPct(strideLenL, strideLenR),
      stepLengthRatio: ratio(stepLRm, stepRLm),
      stepAsymPct: asymPct(stepLRm, stepRLm),
      stanceTimeRatio: ratio(stanceL, stanceR),
      stanceAsymPct: asymPct(stanceL, stanceR),
      swingTimeRatio: ratio(swingL, swingR),
      swingAsymPct: asymPct(swingL, swingR),
      hipRomRatio: ratio(hipRomL, hipRomR), kneeRomRatio: ratio(kneeRomL, kneeRomR), ankleRomRatio: ratio(ankleRomL, ankleRomR),
      strideLengthSI: symIndex(strideLenL, strideLenR),
      stepLengthSI: symIndex(stepLRm, stepRLm),
      stanceTimeSI: symIndex(stanceL, stanceR),
      kneeRomSI: symIndex(kneeRomL, kneeRomR),
      ankleRomSI: symIndex(ankleRomL, ankleRomR),
      armSI: symIndex(armL, armR)
    };
    const siVals = [symmetry.strideLengthSI, symmetry.stepLengthSI, symmetry.stanceTimeSI, symmetry.kneeRomSI, symmetry.ankleRomSI].filter(isNum);
    symmetry.index = siVals.length ? mean(siVals) : NaN;
    symmetry.level = !isNum(symmetry.index) ? 'n/a' : symmetry.index >= 90 ? 'symmetric' : symmetry.index >= 80 ? 'mild asymmetry' : symmetry.index >= 70 ? 'moderate asymmetry' : 'marked asymmetry';

    /* ---------------- profile scores (0-100) ---------------- */
    const heightM = cal.heightM || 1.70;
    const speedV = speedPrimary;
    const profile = {};
    profile.speed = isNum(speedV) ? clamp(100 * speedV / 1.35, 0, 100) : NaN;
    profile.cadence = isNum(cadence) ? clamp(100 - Math.abs(cadence - 108) * 2.0, 0, 100) : NaN;
    profile.symmetry = isNum(symmetry.index) ? clamp(symmetry.index, 0, 100) : NaN;
    profile.stability = isNum(variability.strideTimeCV) ? clamp(100 - clamp((variability.strideTimeCV - 2) * 11, 0, 55) - clamp(((isNum(dblPct) ? dblPct : 20) - 22) * 2.5, 0, 25), 0, 100) : 80;
    profile.mobility = (function () {
      const parts = [];
      if (isNum(kneeRomL) && isNum(kneeRomR)) parts.push(clamp(mean([kneeRomL, kneeRomR]) / 58, 0, 1));
      if (isNum(ankleRomL) && isNum(ankleRomR)) parts.push(clamp(mean([ankleRomL, ankleRomR]) / 30, 0, 1));
      if (isNum(hipRomL) && isNum(hipRomR)) parts.push(clamp(mean([hipRomL, hipRomR]) / 40, 0, 1));
      return parts.length ? 100 * mean(parts) : NaN;
    })();
    profile.posture = clamp(100 - clamp((Math.abs(trunk.leanMean) - 8) * 5, 0, 45) - clamp((trunk.tiltMean - 3) * 8, 0, 25) - clamp(((isNum(trunk.armAsymPct) ? trunk.armAsymPct : 0) - 15) * 0.8, 0, 25), 0, 100);

    /* ---------------- confidence & recording quality gate ---------------- */
    let conf = 0;
    const cyclesTotal = allCycles.length;
    if (validPct >= 85) conf += 35; else if (validPct >= 70) conf += 25; else if (validPct >= 50) conf += 12;
    if (cyclesTotal >= 4) conf += 35; else if (cyclesTotal >= 2) conf += 24; else if (cyclesTotal >= 1) conf += 12;
    if (WPscale ? true : (isNum(cal.scaleMPerUnit) && cal.method.indexOf('fallback') < 0)) conf += 15;
    if (isNum(symmetry.index)) conf += 15;
    if (!WPscale) conf = Math.min(conf, 70);
    const screeningIssues = [];
    const cameraObliquityDeg = (WPscale && isNum(WP.obliquityDeg)) ? round(WP.obliquityDeg, 1) : null;
    const footVisPct = (WPscale && isNum(WP.footVisPct)) ? round(WP.footVisPct, 1) : null;
    if (WPscale && isNum(WP.obliquityDeg) && WP.obliquityDeg > 25) {
      screeningIssues.push('Camera viewing angle is oblique (' + WP.obliquityDeg.toFixed(0) + '° from side-on). 3D world landmarks reduce this error; interpret angular findings with care.');
      conf -= 10;
    }
    if (panningDetected) {
      screeningIssues.push('Moving / handheld camera detected (walker stayed near the frame centre). Step length and speed were calculated relative to the hip (compensated).');
      conf -= 5;
    }
    if (WPscale && isNum(WP.footVisPct) && WP.footVisPct < 60) {
      screeningIssues.push('Foot landmark confidence was low in ' + (100 - WP.footVisPct).toFixed(0) + '% of frames. Foot and ankle findings were dampened.');
      conf -= 10;
    }
    conf = Math.round(clamp(conf, 0, 100));
    const confidence = conf >= 75 ? 'High' : conf >= 50 ? 'Moderate' : 'Low';
    const screeningQuality = screeningIssues.length ? 'Suboptimal (Perspective/Motion Detected)' : 'Good';
    if (validPct < 70) warnings.push('Pose visibility was low in ' + (100 - validPct).toFixed(0) + '% of frames. Use a clear side view, full body in frame and even lighting.');
    if (cyclesTotal < 2) warnings.push('Only ' + cyclesTotal + ' complete gait cycle(s) detected. For reliable averages, record at least 3 walking trials or one 10 m walk.');
    if (isTreadmill) warnings.push('Treadmill mode: belt speed (' + cal.treadmillKmh + ' km/h) was used as walking speed; stride and step length are derived from it.');
    if (WPscale) {
      if (isNum(WP.obliquityDeg) && WP.obliquityDeg > 25) warnings.push('Camera viewing angle: about ' + WP.obliquityDeg.toFixed(0) + '° from side-on. A perpendicular side view gives the best accuracy.');
      if (panningDetected) warnings.push('Camera panning (moving camera) detected. Hip-relative 3D step length, stride length and speed were used, so the result is compensated.');
      if (isNum(WP.footVisPct) && WP.footVisPct < 60) warnings.push('Feet were clearly visible in only ' + WP.footVisPct.toFixed(0) + '% of frames. Use contrasting footwear, better light or a closer side view for ankle analysis.');
    }
    if (isNum(K.ankle.left.rom) && isNum(K.ankle.right.rom) && mean([K.ankle.left.rom, K.ankle.right.rom]) > 55) warnings.push('Foot landmarks were unstable in this recording (ankle motion exceeded physiological limits). Ankle findings are excluded from the clinical interpretation; use a closer, sharper side view for ankle analysis.');

    /* ---------------- assemble result ---------------- */
    const strideLengthMean = mean([strideLenL, strideLenR]);
    const stepLengthMean = mean([stepLRm, stepRLm]);
    const result = {
      engine: 'MediaPipe Pose Landmarker (Full, float16) — on-device',
      createdAt: new Date().toISOString(),
      input: opts.input || {},
      calibration: {
        mode: cal.mode, method: cal.method, heightM: cal.heightM, walkwayM: cal.walkwayM, xA: cal.xA, xB: cal.xB,
        treadmillKmh: isTreadmill ? cal.treadmillKmh : null, scaleMPerUnit: cal.scaleMPerUnit,
        scaleMode: WPscale ? WPscale.scaleMode : cal.method,
        kinematicsSpace: WPscale ? 'Sagittal plane, oblique-corrected (3D camera-angle guide)' : '2D image landmarks',
        distanceMethod: WPscale ? 'Hip-relative corrected step length x cadence / 60' : 'Pelvis image displacement',
        walkingAxis: WPscale ? [round(WPscale.fwd2DX, 3), round(WPscale.fwd2DY, 3)] : null,
        facing: facing, distanceCoveredM: round(distance, 2), walkDuration_s: round(walkDur, 2)
      },
      quality: {
        frames: n, validFrames: validFrames, validPct: round(validPct, 1),
        meanVisibility: round(mean(Array.prototype.slice.call(S.vis, 0, n)), 3),
        cyclesLeft: cyclesL.length, cyclesRight: cyclesR.length, cyclesTotal: cyclesTotal,
        confidence: confidence, confidenceScore: conf,
        screeningQuality: screeningQuality, screeningIssues: screeningIssues,
        cameraObliquityDeg: cameraObliquityDeg, cameraViewAngleText: isNum(cameraObliquityDeg) ? (cameraObliquityDeg < 5 ? 'Side-on (0–5°)' : cameraObliquityDeg.toFixed(0) + '° oblique from side-on') : 'Not available',
        panningDetected: panningDetected, footVisibilityPct: footVisPct,
        filterCutoffHz: WPscale ? round(WP.cutoffHz, 2) : null, filterOrder: WPscale ? 'Zero-lag 4th-order Butterworth' : null,
        warnings: warnings, aspect: round(aspect, 4)
      },
      spatiotemporal: {
        speed_mps: round(speedV, 3), speed_kmh: isNum(speedV) ? round(speedV * 3.6, 2) : null,
        walkSpeed_mps: round(walkSpeed, 3),
        cadence_spm: round(cadence, 1),
        steps: steps.length, cycles: cyclesTotal,
        strideLength_m: { left: round(strideLenL, 3), right: round(strideLenR, 3), mean: round(strideLengthMean, 3) },
        stepLength_m: { LR: round(stepLRm, 3), RL: round(stepRLm, 3), mean: round(stepLengthMean, 3) },
        strideTime_s: { left: round(mean(cyclesL.map(function (c) { return c.strideTime; })), 3), right: round(mean(cyclesR.map(function (c) { return c.strideTime; })), 3), mean: round(mean(strideTimesAll), 3), sd: round(sd(strideTimesAll), 3) },
        stepTime_s: { mean: round(mean(stepTimesAll), 3), sd: round(sd(stepTimesAll), 3) },
        stanceTime_s: { left: round(stanceL, 3), right: round(stanceR, 3) },
        swingTime_s: { left: round(swingL, 3), right: round(swingR, 3) },
        stancePct: { left: round(stanceLp, 1), right: round(stanceRp, 1) },
        swingPct: { left: round(isNum(stanceLp) ? 100 - stanceLp : NaN, 1), right: round(isNum(stanceRp) ? 100 - stanceRp : NaN, 1) },
        doubleSupportPct: round(dblPct, 1),
        singleSupportPct: { left: round(singleLp, 1), right: round(singleRp, 1) },
        distance_m: round(distance, 2), walkDuration_s: round(walkDur, 2),
        method: WPscale ? 'Hip-relative 3D step length at heel strike; speed = step length x cadence / 60' : 'Pelvis image displacement',
        pelvisImageDistance_m: round(pelvisImageDistance, 2),
        speedSeries: { t: tGrid, v: speedSeries }
      },
      kinematics: K2,
      curves: curves,
      motion3d: motion3d,
      symmetry: {
        ssi: round(symmetry.ssi, 3), strideLengthRatio: round(symmetry.strideLengthRatio, 3), asymmetryPct: round(symmetry.asymmetryPct, 1),
        stepLengthRatio: round(symmetry.stepLengthRatio, 3), stepAsymPct: round(symmetry.stepAsymPct, 1),
        stanceTimeRatio: round(symmetry.stanceTimeRatio, 3), stanceAsymPct: round(symmetry.stanceAsymPct, 1),
        swingTimeRatio: round(symmetry.swingTimeRatio, 3), swingAsymPct: round(symmetry.swingAsymPct, 1),
        hipRomRatio: round(symmetry.hipRomRatio, 3), kneeRomRatio: round(symmetry.kneeRomRatio, 3), ankleRomRatio: round(symmetry.ankleRomRatio, 3),
        strideLengthSI: round(symmetry.strideLengthSI, 1), stepLengthSI: round(symmetry.stepLengthSI, 1), stanceTimeSI: round(symmetry.stanceTimeSI, 1),
        kneeRomSI: round(symmetry.kneeRomSI, 1), ankleRomSI: round(symmetry.ankleRomSI, 1), armSI: round(symmetry.armSI, 1),
        index: round(symmetry.index, 1), level: symmetry.level
      },
      variability: {
        strideTimeCV: round(variability.strideTimeCV, 2), strideLengthCV: round(variability.strideLengthCV, 2),
        stepTimeCV: round(variability.stepTimeCV, 2), speedCV: round(variability.speedCV, 2),
        strideTimeSD: round(variability.strideTimeSD, 3), stepTimeSD: round(variability.stepTimeSD, 3)
      },
      profile: {
        speed: round(profile.speed, 0), cadence: round(profile.cadence, 0), symmetry: round(profile.symmetry, 0),
        stability: round(profile.stability, 0), mobility: round(profile.mobility, 0), posture: round(profile.posture, 0),
        overall: null
      },
      events: {
        strikes: strikes.map(function (s) { return { t: round(s.t, 3), side: s.side }; }),
        cycles: allCycles.map(function (c) {
          return { side: c.side, tStart: round(c.tStart, 3), tEnd: round(c.tEnd, 3), toeOff: round(c.toeOff, 3), strideTime: round(c.strideTime, 3), strideLength: round(c.strideLength, 3), stanceTime: round(c.stanceTime, 3), swingTime: round(c.swingTime, 3), stancePct: round(c.stancePct, 1), speed: round(c.speed, 3) };
        }),
        walkStart: round(walkStart, 3), walkEnd: round(walkEnd, 3)
      }
    };
    return result;
  }

  global.GaitCore = {
    LM: LM, NORMS: NORMS, analyze: analyze,
    _internal: { buildSeries: buildSeries, detectHeelStrikes: detectHeelStrikes, fillSeries: fillSeries, smoothSeries: smoothSeries, medianSeries: medianSeries },
    helpers: { mean: mean, sd: sd, median: median, percentile: percentile, clamp: clamp, round: round, symIndex: symIndex, asymPct: asymPct, ratio: ratio, minOf: minOf, maxOf: maxOf }
  };
})(typeof window !== 'undefined' ? window : globalThis);
