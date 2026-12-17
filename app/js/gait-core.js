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
    const W = {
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
    const strikeOpts = { minSep: 0.55, promFactor: 0.2, minProm: 0.004 };
    let strikesL = detectHeelStrikes(S.t, S.ankRelL, strikeOpts);
    let strikesR = detectHeelStrikes(S.t, S.ankRelR, strikeOpts);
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
      while (changed && guard++ < 100) {
        changed = false;
        for (let i = 0; i + 1 < strikes.length; i++) {
          if (strikes[i].side === strikes[i + 1].side && (strikes[i + 1].t - strikes[i].t) < 0.8) {
            const drop = strikes[i].prom >= strikes[i + 1].prom ? i + 1 : i;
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

    /* ---------------- speed & lengths ---------------- */
    const pelXa = sampleAt(S.t, W.pelX.vals, walkStart);
    const pelXb = sampleAt(S.t, W.pelX.vals, walkEnd);
    let distance = isNum(pelXa) && isNum(pelXb) ? (pelXb - pelXa) * facing : 0;
    let walkSpeed = (!isTreadmill && distance > 0) ? distance / walkDur : (isTreadmill ? beltSpeed : NaN);
    if (!isTreadmill && !(distance > 0.05)) { distance = 0; walkSpeed = NaN; }

    function stepLengthFor(st) {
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

    function cycleLength(c) {
      if (isTreadmill) return beltSpeed * c.strideTime;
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

    const speedPrimary = isTreadmill ? beltSpeed :
      (cycleSpeeds.length >= 2 ? Math.abs(mean(cycleSpeeds)) : (isNum(walkSpeed) ? walkSpeed : Math.abs(mean(cycleSpeeds))));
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
    function amp(times, arr, t0, t1) {
      const v = [];
      for (let i = 0; i < times.length; i++) if (times[i] >= t0 && times[i] <= t1 && isNum(arr[i])) v.push(arr[i]);
      return v.length > 4 ? (percentile(v, 0.95) - percentile(v, 0.05)) * scale : NaN;
    }
    const armL = amp(S.t, W.wrelL.sm, walkStart, walkEnd);
    const armR = amp(S.t, W.wrelR.sm, walkStart, walkEnd);
    const trunk = {
      leanMean: mean(leanVals), leanAbsMean: mean(leanVals.map(Math.abs)),
      leanMax: maxOf(leanVals), leanMin: minOf(leanVals),
      tiltMean: mean(tiltVals), tiltMax: maxOf(tiltVals),
      oscillation_m: amp(S.t, W.pelY.sm, walkStart, walkEnd),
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

    /* ---------------- speed / velocity series (for timeline chart) ---------------- */
    const tGrid = [];
    const speedSeries = [];
    const stepT = Math.max(0.05, (S.t[n - 1] - S.t[0]) / 400);
    for (let tt = S.t[0]; tt <= S.t[n - 1] + 1e-9; tt += stepT) {
      const v = isTreadmill ? beltSpeed : (function () {
        const x1 = sampleAt(S.t, W.pelX.vals, tt - 0.15), x2 = sampleAt(S.t, W.pelX.vals, tt + 0.15);
        if (!isNum(x1) || !isNum(x2)) return NaN;
        return Math.abs(x2 - x1) * scale / 0.3;
      })();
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

    /* ---------------- confidence ---------------- */
    let conf = 0;
    const cyclesTotal = allCycles.length;
    if (validPct >= 85) conf += 35; else if (validPct >= 70) conf += 25; else if (validPct >= 50) conf += 12;
    if (cyclesTotal >= 4) conf += 35; else if (cyclesTotal >= 2) conf += 24; else if (cyclesTotal >= 1) conf += 12;
    if (isNum(cal.scaleMPerUnit) && cal.method.indexOf('fallback') < 0) conf += 15;
    if (isNum(symmetry.index)) conf += 15;
    const confidence = conf >= 75 ? 'High' : conf >= 50 ? 'Moderate' : 'Low';
    if (validPct < 70) warnings.push('Pose visibility was low in ' + (100 - validPct).toFixed(0) + '% of frames. Use a clear side view, full body in frame and even lighting.');
    if (cyclesTotal < 2) warnings.push('Only ' + cyclesTotal + ' complete gait cycle(s) detected. For reliable averages, record at least 3 walking trials or one 10 m walk.');
    if (isTreadmill) warnings.push('Treadmill mode: belt speed (' + cal.treadmillKmh + ' km/h) was used as walking speed; stride and step length are derived from it.');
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
        facing: facing, distanceCoveredM: round(distance, 2), walkDuration_s: round(walkDur, 2)
      },
      quality: {
        frames: n, validFrames: validFrames, validPct: round(validPct, 1),
        meanVisibility: round(mean(Array.prototype.slice.call(S.vis, 0, n)), 3),
        cyclesLeft: cyclesL.length, cyclesRight: cyclesR.length, cyclesTotal: cyclesTotal,
        confidence: confidence, confidenceScore: conf,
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
        speedSeries: { t: tGrid, v: speedSeries }
      },
      kinematics: K2,
      curves: curves,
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
