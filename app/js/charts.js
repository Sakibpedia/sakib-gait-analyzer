/* ============================================================================
 * Sakib Gait Analyzer — charts.js
 * Lightweight canvas chart renderer (no external dependencies) used by the
 * Sakib Gait Report. All charts render at 2x for crisp PDF output.
 * ========================================================================== */
(function (global) {
  'use strict';

  const C = {
    ink: '#0f172a', muted: '#64748b', faint: '#94a3b8', grid: '#e2e8f0', axis: '#cbd5e1',
    left: '#0284c7', right: '#ea580c', leftFill: 'rgba(2,132,199,0.16)', rightFill: 'rgba(234,88,12,0.16)',
    band: 'rgba(16,185,129,0.15)', bandEdge: 'rgba(16,185,129,0.45)', good: '#059669', warn: '#d97706', bad: '#dc2626',
    accent: '#0f766e', violet: '#7c3aed', teal: '#0d9488'
  };
  const FONT = '"Segoe UI", "Inter", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function prep(canvas, w, h) {
    const dpr = 2;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = '100%'; canvas.style.height = 'auto';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    return ctx;
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function niceTicks(min, max, count) {
    const span = max - min || 1;
    const step0 = span / Math.max(1, count);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step * 1e-6; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
    return { lo: lo, hi: hi, ticks: ticks };
  }
  function fmtTick(v) { return Math.abs(v) >= 100 ? v.toFixed(0) : (Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(1)); }

  /* ------------------------- gait-cycle joint angle chart ------------------ */
  function jointChart(canvas, curves, band, opts) {
    opts = opts || {};
    const W = 1000, H = 300;
    const ctx = prep(canvas, W, H);
    const pad = { l: 52, r: 18, t: 18, b: 40 };
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    let vals = [];
    ['left', 'right'].forEach(function (s) {
      const c = curves && curves[s]; if (!c) return;
      (c.mean || []).forEach(function (v) { if (isNum(v)) vals.push(v); });
    });
    if (band) vals.push(band[0], band[1]);
    if (!vals.length) { ctx.fillStyle = C.muted; ctx.font = '500 14px ' + FONT; ctx.fillText('No joint angle data available', pad.l, H / 2); return; }
    let vmin = Math.min.apply(null, vals), vmax = Math.max.apply(null, vals);
    const m = Math.max(4, (vmax - vmin) * 0.08);
    const tk = niceTicks(vmin - m, vmax + m, 5);
    const X = function (j) { return pad.l + pw * j / 100; };
    const Y = function (v) { return pad.t + ph * (1 - (v - tk.lo) / (tk.hi - tk.lo)); };

    /* horizontal grid + y labels */
    ctx.font = '500 12px ' + FONT; ctx.textAlign = 'right';
    tk.ticks.forEach(function (t) {
      const y = Y(t);
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.fillText(fmtTick(t) + '°', pad.l - 8, y);
    });
    /* normative band */
    if (band) {
      const y1 = Y(Math.min(tk.hi, band[1])), y2 = Y(Math.max(tk.lo, band[0]));
      ctx.fillStyle = C.band; ctx.fillRect(pad.l, y1, pw, y2 - y1);
      ctx.strokeStyle = C.bandEdge; ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, y1); ctx.lineTo(W - pad.r, y1); ctx.moveTo(pad.l, y2); ctx.lineTo(W - pad.r, y2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.good; ctx.textAlign = 'right'; ctx.font = '600 11px ' + FONT;
      ctx.fillText('Normal range ' + band[0] + '° to ' + band[1] + '°', W - pad.r - 6, Math.max(pad.t + 10, y1 + 10));
    }
    /* x axis labels */
    ctx.textAlign = 'center'; ctx.fillStyle = C.muted; ctx.font = '500 12px ' + FONT;
    [0, 25, 50, 75, 100].forEach(function (p) { ctx.fillText(p + '%', X(p), H - pad.b + 14); });
    ctx.fillStyle = C.ink; ctx.font = '600 12px ' + FONT;
    ctx.fillText('Gait cycle (% of stride: 0% = heel strike)', pad.l + pw / 2, H - 8);

    function drawSide(side, color, fill) {
      const c = curves && curves[side]; if (!c || !c.mean) return;
      const mean = c.mean, sd = c.sd || [];
      /* ±SD band */
      ctx.beginPath();
      let started = false, lastIdx = -1;
      for (let j = 0; j <= 100; j++) {
        if (!isNum(mean[j])) continue;
        const y = Y(mean[j] + (isNum(sd[j]) ? sd[j] : 0));
        if (!started) { ctx.moveTo(X(j), y); started = true; } else ctx.lineTo(X(j), y);
      }
      for (let j = 100; j >= 0; j--) {
        if (!isNum(mean[j])) continue;
        ctx.lineTo(X(j), Y(mean[j] - (isNum(sd[j]) ? sd[j] : 0)));
      }
      ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
      /* mean line */
      ctx.beginPath(); started = false;
      for (let j = 0; j <= 100; j++) {
        if (!isNum(mean[j])) { started = false; continue; }
        if (!started) { ctx.moveTo(X(j), Y(mean[j])); started = true; } else ctx.lineTo(X(j), Y(mean[j]));
        lastIdx = j;
      }
      ctx.strokeStyle = color; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    }
    drawSide('left', C.left, C.leftFill);
    drawSide('right', C.right, C.rightFill);
    /* legend */
    let lx = pad.l + 12;
    const ly = pad.t + 4;
    ctx.font = '600 12px ' + FONT; ctx.textAlign = 'left';
    [['Left', C.left], ['Right', C.right]].forEach(function (it) {
      ctx.fillStyle = it[1]; rr(ctx, lx, ly - 2, 18, 4, 2); ctx.fill();
      ctx.fillStyle = C.ink; ctx.fillText(it[0], lx + 24, ly); lx += 24 + ctx.measureText(it[0]).width + 18;
    });
    ctx.fillStyle = C.faint; ctx.font = '500 11px ' + FONT; ctx.fillText('mean ± SD', lx, ly);
  }

  /* ------------------------------- speed timeline -------------------------- */
  function speedChart(canvas, st, meanSpeed) {
    const W = 1000, H = 240;
    const ctx = prep(canvas, W, H);
    const pad = { l: 56, r: 18, t: 20, b: 38 };
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    const t = (st.speedSeries && st.speedSeries.t) || [], v = (st.speedSeries && st.speedSeries.v) || [];
    const vals = v.filter(isNum);
    if (vals.length < 2) { ctx.fillStyle = C.muted; ctx.font = '500 14px ' + FONT; ctx.fillText('Speed timeline not available', pad.l, H / 2); return; }
    const tmax = t[t.length - 1], tmin = t[0];
    const vmax = Math.max.apply(null, vals.concat([meanSpeed || 0])) * 1.25 + 0.1;
    const tk = niceTicks(0, Math.max(0.5, vmax), 4);
    const X = function (tt) { return pad.l + pw * (tt - tmin) / Math.max(1e-6, tmax - tmin); };
    const Y = function (vv) { return pad.t + ph * (1 - vv / tk.hi); };
    ctx.font = '500 12px ' + FONT; ctx.textAlign = 'right';
    tk.ticks.forEach(function (tick) {
      const y = Y(tick);
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.fillText(fmtTick(tick), pad.l - 8, y);
    });
    ctx.textAlign = 'center';
    const nx = 6;
    for (let k = 0; k <= nx; k++) {
      const tt = tmin + (tmax - tmin) * k / nx;
      ctx.fillStyle = C.muted; ctx.fillText(tt.toFixed(1) + ' s', X(tt), H - pad.b + 14);
    }
    ctx.fillStyle = C.ink; ctx.font = '600 12px ' + FONT; ctx.fillText('Time (s)', pad.l + pw / 2, H - 8);
    ctx.save(); ctx.translate(16, pad.t + ph / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillStyle = C.ink; ctx.fillText('Speed (m/s)', 0, 0); ctx.restore();
    /* area + line */
    const pts = [];
    for (let i = 0; i < t.length; i++) if (isNum(v[i])) pts.push([X(t[i]), Y(Math.max(0, v[i]))]);
    if (pts.length > 1) {
      ctx.beginPath(); ctx.moveTo(pts[0][0], Y(0));
      pts.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
      ctx.lineTo(pts[pts.length - 1][0], Y(0)); ctx.closePath();
      const g = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
      g.addColorStop(0, 'rgba(13,148,136,0.35)'); g.addColorStop(1, 'rgba(13,148,136,0.02)');
      ctx.fillStyle = g; ctx.fill();
      ctx.beginPath(); pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
      ctx.strokeStyle = C.teal; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.stroke();
    }
    if (isNum(meanSpeed)) {
      const y = Y(meanSpeed);
      ctx.strokeStyle = C.violet; ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.violet; ctx.font = '600 12px ' + FONT; ctx.textAlign = 'left';
      ctx.fillText('Mean ' + meanSpeed.toFixed(2) + ' m/s', pad.l + 8, y - 10);
    }
  }

  /* -------------------- normative comparison (lollipop) -------------------- */
  function normChart(canvas, rows) {
    const rowH = 40, top = 26, bottom = 14;
    const W = 1000, H = top + rows.length * rowH + bottom;
    const ctx = prep(canvas, W, H);
    const padL = 170, padR = 60;
    const pw = W - padL - padR;
    ctx.font = '600 12px ' + FONT; ctx.fillStyle = C.muted; ctx.textAlign = 'left';
    ctx.fillText('PARAMETER', 6, 12);
    ctx.fillText('NORMAL RANGE (green band)  ·  ● PATIENT VALUE', padL, 12);
    rows.forEach(function (row, i) {
      const y = top + i * rowH + rowH / 2;
      const X = function (v) { return padL + pw * Math.max(0, Math.min(1, (v - row.min) / (row.max - row.min))); };
      ctx.fillStyle = C.ink; ctx.font = '600 13px ' + FONT; ctx.textAlign = 'left';
      ctx.fillText(row.label, 6, y - 1);
      ctx.fillStyle = C.muted; ctx.font = '500 11px ' + FONT;
      ctx.fillText('normal ' + row.lo + '–' + row.hi + (row.unit ? ' ' + row.unit : ''), 6, y + 13);
      /* track */
      ctx.fillStyle = '#f1f5f9'; rr(ctx, padL, y - 5, pw, 10, 5); ctx.fill();
      /* normal band */
      const x1 = X(row.lo), x2 = X(row.hi);
      ctx.fillStyle = 'rgba(16,185,129,0.32)'; rr(ctx, x1, y - 5, Math.max(4, x2 - x1), 10, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(5,150,105,0.55)'; ctx.lineWidth = 1; ctx.stroke();
      /* marker */
      if (isNum(row.value)) {
        const xv = X(row.value);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xv, y - 12); ctx.lineTo(xv, y + 12); ctx.stroke();
        const inBand = row.value >= row.lo && row.value <= row.hi;
        ctx.beginPath(); ctx.arc(xv, y, 6, 0, Math.PI * 2); ctx.fillStyle = inBand ? C.good : (row.value < row.lo ? C.bad : C.warn); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = inBand ? C.good : (row.value < row.lo ? C.bad : C.warn); ctx.font = '700 12px ' + FONT;
        const label = (typeof row.value === 'number' ? row.value.toFixed(row.decimals === undefined ? 2 : row.decimals) : '—') + (row.unit ? ' ' + row.unit : '');
        ctx.textAlign = xv > padL + pw * 0.72 ? 'right' : 'left';
        ctx.fillText(label, xv + (xv > padL + pw * 0.72 ? -10 : 10), y - 12);
      }
    });
  }

  /* --------------------------- symmetry pair chart ------------------------- */
  function symmetryChart(canvas, pairs) {
    const rowH = 42, top = 26, bottom = 10;
    const W = 1000, H = top + pairs.length * rowH + bottom;
    const ctx = prep(canvas, W, H);
    const padL = 180, padR = 120;
    const pw = W - padL - padR;
    const maxV = Math.max.apply(null, pairs.map(function (p) { return Math.max(p.left || 0, p.right || 0); }).concat([0.001]));
    const scaleMax = maxV * 1.15;
    ctx.font = '600 12px ' + FONT; ctx.textAlign = 'left'; ctx.fillStyle = C.muted;
    ctx.fillText('PARAMETER', 6, 12);
    ctx.fillStyle = C.left; rr(ctx, padL, 8, 14, 5, 2); ctx.fill(); ctx.fillStyle = C.muted; ctx.fillText('Left', padL + 20, 11);
    ctx.fillStyle = C.right; rr(ctx, padL + 62, 8, 14, 5, 2); ctx.fill(); ctx.fillStyle = C.muted; ctx.fillText('Right', padL + 82, 11);
    ctx.textAlign = 'right'; ctx.fillStyle = C.muted; ctx.fillText('ASYMMETRY', W - 8, 12);

    pairs.forEach(function (p, i) {
      const y = top + i * rowH + rowH / 2;
      ctx.fillStyle = C.ink; ctx.font = '600 13px ' + FONT; ctx.textAlign = 'left';
      ctx.fillText(p.label, 6, y);
      const wL = isNum(p.left) ? pw * Math.abs(p.left) / scaleMax : 0;
      const wR = isNum(p.right) ? pw * Math.abs(p.right) / scaleMax : 0;
      ctx.fillStyle = C.left; rr(ctx, padL, y - 11, Math.max(2, wL), 9, 3); ctx.fill();
      ctx.fillStyle = C.right; rr(ctx, padL, y + 2, Math.max(2, wR), 9, 3); ctx.fill();
      ctx.font = '700 11px ' + FONT; ctx.textAlign = 'left';
      if (isNum(p.left)) { ctx.fillStyle = C.left; ctx.fillText(p.left.toFixed(p.decimals) + ' ' + (p.unit || ''), padL + wL + 6, y - 6.5); }
      if (isNum(p.right)) { ctx.fillStyle = C.right; ctx.fillText(p.right.toFixed(p.decimals) + ' ' + (p.unit || ''), padL + wR + 6, y + 6.5); }
      /* asymmetry chip */
      const a = p.asym;
      if (isNum(a)) {
        const col = a <= p.mildAt ? C.good : a <= p.modAt ? C.warn : C.bad;
        ctx.fillStyle = col; ctx.font = '700 12px ' + FONT; ctx.textAlign = 'right';
        const txt = p.mode === 'ratio' ? p.extra : a.toFixed(1) + ' %';
        ctx.fillText(txt, W - 8, y);
      }
    });
  }

  /* --------------------------- phase composition --------------------------- */
  function phaseChart(canvas, st) {
    const W = 1000, H = 190;
    const ctx = prep(canvas, W, H);
    const padL = 96, padR = 46;
    const pw = W - padL - padR;
    const rows = [
      { label: 'Left limb', stance: st.stancePct.left, swing: st.swingPct.left },
      { label: 'Right limb', stance: st.stancePct.right, swing: st.swingPct.right }
    ];
    const has = rows.every(function (r) { return isNum(r.stance) && isNum(r.swing); });
    if (!has) { ctx.fillStyle = C.muted; ctx.font = '500 14px ' + FONT; ctx.fillText('Phase data not available', padL, H / 2); return; }
    const barH = 34;
    rows.forEach(function (r, i) {
      const y = 26 + i * 62;
      const wS = pw * r.stance / 100, wW = pw * r.swing / 100;
      ctx.fillStyle = C.ink; ctx.font = '600 13px ' + FONT; ctx.textAlign = 'left';
      ctx.fillText(r.label, 6, y + barH / 2);
      ctx.fillStyle = '#0f766e'; rr(ctx, padL, y, wS, barH, 6); ctx.fill();
      ctx.fillStyle = '#f59e0b'; rr(ctx, padL + wS + 2, y, wW - 2, barH, 6); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '700 13px ' + FONT; ctx.textAlign = 'center';
      ctx.fillText('Stance ' + r.stance.toFixed(1) + '%', padL + wS / 2, y + barH / 2);
      ctx.fillText('Swing ' + r.swing.toFixed(1) + '%', padL + wS + 2 + (wW - 2) / 2, y + barH / 2);
      ctx.fillStyle = C.muted; ctx.font = '500 11px ' + FONT; ctx.textAlign = 'right';
      ctx.fillText(st.stanceTime_s[i === 0 ? 'left' : 'right'] !== null && isNum(st.stanceTime_s[i === 0 ? 'left' : 'right']) ? st.stanceTime_s[i === 0 ? 'left' : 'right'].toFixed(2) + ' s' : '', W - 6, y + barH / 2);
    });
    /* legend footer */
    const ly = 162;
    ctx.textAlign = 'left'; ctx.font = '600 12px ' + FONT;
    ctx.fillStyle = '#0f766e'; rr(ctx, padL, ly - 3, 16, 5, 2); ctx.fill(); ctx.fillStyle = C.ink; ctx.fillText('Stance phase', padL + 22, ly);
    ctx.fillStyle = '#f59e0b'; rr(ctx, padL + 130, ly - 3, 16, 5, 2); ctx.fill(); ctx.fillStyle = C.ink; ctx.fillText('Swing phase', padL + 152, ly);
    if (isNum(st.doubleSupportPct)) {
      ctx.fillStyle = C.violet; rr(ctx, padL + 262, ly - 3, 16, 5, 2); ctx.fill();
      ctx.fillStyle = C.ink; ctx.fillText('Double support ' + st.doubleSupportPct.toFixed(1) + '% of cycle', padL + 284, ly);
    }
    if (isNum(st.singleSupportPct.left)) {
      ctx.fillStyle = C.muted; ctx.font = '500 12px ' + FONT;
      ctx.fillText('Single support: L ' + st.singleSupportPct.left.toFixed(1) + '%  /  R ' + (isNum(st.singleSupportPct.right) ? st.singleSupportPct.right.toFixed(1) + '%' : '—'), padL + 560, ly);
    }
  }

  /* -------------------------------- profile radar -------------------------- */
  function radarChart(canvas, profile) {
    const W = 420, H = 330;
    const ctx = prep(canvas, W, H);
    const cx = W / 2, cy = H / 2 + 8, R = 112;
    const axes = [['Speed', profile.speed], ['Cadence', profile.cadence], ['Symmetry', profile.symmetry], ['Stability', profile.stability], ['Mobility', profile.mobility], ['Posture', profile.posture]];
    const n = axes.length;
    function pt(i, frac) {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
      return [cx + Math.cos(ang) * R * frac, cy + Math.sin(ang) * R * frac];
    }
    /* rings */
    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      for (let i = 0; i < n; i++) { const p = pt(i, ring / 4); if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); }
      ctx.closePath(); ctx.strokeStyle = ring === 4 ? C.axis : C.grid; ctx.lineWidth = 1; ctx.stroke();
    }
    for (let i = 0; i < n; i++) {
      const p = pt(i, 1); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(p[0], p[1]); ctx.strokeStyle = C.grid; ctx.stroke();
    }
    /* polygon */
    ctx.beginPath();
    axes.forEach(function (a, i) {
      const v = isNum(a[1]) ? Math.max(0, Math.min(100, a[1])) / 100 : 0.04;
      const p = pt(i, v);
      if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(13,148,136,0.22)'; ctx.fill();
    ctx.strokeStyle = C.teal; ctx.lineWidth = 2.4; ctx.stroke();
    axes.forEach(function (a, i) {
      const v = isNum(a[1]) ? Math.max(0, Math.min(100, a[1])) / 100 : 0.04;
      const p = pt(i, v);
      ctx.beginPath(); ctx.arc(p[0], p[1], 4.2, 0, Math.PI * 2); ctx.fillStyle = C.teal; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.stroke();
      /* labels */
      const lp = pt(i, 1.26);
      const dx = lp[0] - cx, dy = lp[1] - cy;
      ctx.textAlign = Math.abs(dx) < 8 ? 'center' : dx > 0 ? 'left' : 'right';
      ctx.fillStyle = C.ink; ctx.font = '600 12px ' + FONT;
      ctx.fillText(a[0], lp[0], lp[1] - 7);
      ctx.fillStyle = C.muted; ctx.font = '700 12px ' + FONT;
      ctx.fillText(isNum(a[1]) ? Math.round(a[1]) + '/100' : 'n/a', lp[0], lp[1] + 8);
    });
  }

  /* -------------------------------- score ring ----------------------------- */
  function ringChart(canvas, score, size) {
    const S = size || 150;
    const ctx = prep(canvas, S, S);
    canvas.style.width = S + 'px'; canvas.style.height = S + 'px';
    const cx = S / 2, cy = S / 2, R = S / 2 - 12;
    ctx.lineWidth = 12; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.strokeStyle = '#e2e8f0'; ctx.stroke();
    const col = score >= 85 ? C.good : score >= 65 ? C.warn : C.bad;
    ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(100, score)) / 100);
    ctx.strokeStyle = col; ctx.stroke();
    ctx.fillStyle = C.ink; ctx.font = '800 ' + Math.round(S * 0.24) + 'px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(score)), cx, cy - 4);
    ctx.fillStyle = C.muted; ctx.font = '600 ' + Math.round(S * 0.085) + 'px ' + FONT;
    ctx.fillText('GAIT HEALTH SCORE', cx, cy + S * 0.17);
  }

  global.GaitCharts = {
    jointChart: jointChart, speedChart: speedChart, normChart: normChart,
    symmetryChart: symmetryChart, phaseChart: phaseChart, radarChart: radarChart, ringChart: ringChart
  };
})(typeof window !== 'undefined' ? window : globalThis);
