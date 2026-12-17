/* ============================================================================
 * Sakib Gait Analyzer — figures.js
 * Builds annotated analytical images for the Sakib Gait Report:
 *   - biomechanical marking: joint angles, ground line, plumb line, stride
 *   - kinesiological marking: muscle-group callouts pointing at the limbs
 *   - clinical marking: flagged finding, observed vs expected, percent change
 * Uses the real video frame (uploaded video) or the pose frame (live camera).
 * ========================================================================== */
(function (global) {
  'use strict';

  const W = 960;
  const COL = { L: '#38bdf8', R: '#fb923c', T: '#e2e8f0', teal: '#2dd4bf', ink: '#0f172a', warn: '#f59e0b', bad: '#ef4444', good: '#22c55e', violet: '#c4b5fd' };
  const CONN = [
    [11, 12, 'T'], [11, 23, 'T'], [12, 24, 'T'], [23, 24, 'T'],
    [11, 13, 'L'], [13, 15, 'L'], [15, 17, 'L'], [15, 19, 'L'], [15, 21, 'L'],
    [23, 25, 'L'], [25, 27, 'L'], [27, 29, 'L'], [29, 31, 'L'], [27, 31, 'L'],
    [12, 14, 'R'], [14, 16, 'R'], [16, 18, 'R'], [16, 20, 'R'], [16, 22, 'R'],
    [24, 26, 'R'], [26, 28, 'R'], [28, 30, 'R'], [30, 32, 'R'], [28, 32, 'R']
  ];
  const FONT = '"Segoe UI", "Inter", system-ui, -apple-system, Arial, sans-serif';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function cyc(a) { return (a.events && a.events.cycles) || []; }
  function sideCyc(a, s) { return cyc(a).filter(function (c) { return c.side === s; }); }
  function f(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 1 : d) : '—'; }
  function ts(t) { return isNum(t) ? t.toFixed(2) + ' s' : '—'; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* --------------------------- geometry helpers ----------------------------- */
  function px(pts, k, w, h) { const p = pts[k]; return p ? [p[0] * w, p[1] * h, p[2]] : null; }
  function angleAt(a, b, c) {
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]];
    const den = Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1;
    return Math.acos(clamp((u[0] * v[0] + u[1] * v[1]) / den, -1, 1)); // radians
  }
  function anglesFor(pts, w, h) {
    const out = {};
    [['L', 25, 23, 27, 11, 29, 31], ['R', 26, 24, 28, 12, 30, 32]].forEach(function (d) {
      const side = d[0], knee = px(pts, d[1], w, h), hip = px(pts, d[2], w, h), ank = px(pts, d[3], w, h), sho = px(pts, d[4], w, h), heel = px(pts, d[5], w, h), toe = px(pts, d[6], w, h);
      if (knee && hip && ank && knee[2] > 0.2 && hip[2] > 0.2 && ank[2] > 0.2) {
        out['knee' + side] = { deg: 180 - angleAt(hip, knee, ank) * 180 / Math.PI, at: knee, a: hip, b: ank };
      }
      if (hip && sho && knee && hip[2] > 0.2 && sho[2] > 0.2 && knee[2] > 0.2) {
        out['hip' + side] = { deg: 180 - angleAt(knee, hip, sho) * 180 / Math.PI, at: hip, a: sho, b: knee };
      }
      if (ank && knee && toe && ank[2] > 0.2 && knee[2] > 0.2 && toe[2] > 0.2) {
        const incl = angleAt(knee, ank, toe) * 180 / Math.PI;
        out['ankle' + side] = { deg: 90 - incl, at: ank, a: knee, b: toe };
      }
    });
    return out;
  }

  /* ---------------------------- drawing primitives -------------------------- */
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function pill(ctx, text, x, y, opts) {
    opts = opts || {};
    const size = opts.size || 15;
    ctx.font = (opts.weight || 700) + ' ' + size + 'px ' + FONT;
    const tw = ctx.measureText(text).width;
    const padX = opts.padX || 9, h = opts.h || Math.round(size * 1.55);
    const w = tw + padX * 2;
    let bx = x - w / 2;
    if (opts.align === 'left') bx = x;
    if (opts.align === 'right') bx = x - w;
    bx = clamp(bx, 4, opts.maxW ? opts.maxW - w - 4 : 1e9);
    const by = y - h / 2;
    rr(ctx, bx, by, w, h, 6);
    ctx.fillStyle = opts.bg || 'rgba(8,15,30,0.86)'; ctx.fill();
    if (opts.border) { ctx.strokeStyle = opts.border; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.fillStyle = opts.color || '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + padX, y + 1);
    return { x: bx, y: by, w: w, h: h };
  }
  function wrapLines(ctx, lines, maxW, font) {
    ctx.font = font;
    const out = [];
    lines.forEach(function (line) {
      const words = String(line).split(' ');
      let cur = '';
      words.forEach(function (wd) {
        const test = cur ? cur + ' ' + wd : wd;
        if (ctx.measureText(test).width > maxW && cur) { out.push(cur); cur = wd; } else cur = test;
      });
      if (cur) out.push(cur);
    });
    return out;
  }
  function callout(ctx, w, h, target, title, lines, color, opt) {
    opt = opt || {};
    const bw = opt.w || 232, pad = 10, titleSize = 14, lineSize = 12.5;
    const lh = 17;
    lines = wrapLines(ctx, lines, bw - 24, '600 ' + lineSize + 'px ' + FONT);
    const bh = pad * 2 + 19 + lines.length * lh + (opt.foot ? 17 : 0);
    // place the box on the side with more free space relative to the target
    let side = opt.side || (target[0] > w * 0.5 ? 'left' : 'right');
    let bx = side === 'left' ? Math.max(10, target[0] - bw - 90) : Math.min(w - bw - 10, target[0] + 90);
    bx = clamp(bx, 10, w - bw - 10);
    const desired = clamp(target[1] - bh / 2, 66, h - bh - 44);
    let by = desired;
    if (opt.occupied) {
      const occ = opt.occupied;
      const clash = function (y) { return occ.some(function (r) { return !(bx + bw + 8 <= r.x || bx >= r.x + r.w + 8 || y + bh + 6 <= r.y || y >= r.y + r.h + 6); }); };
      let bestY = null, bestD = 1e9;
      for (let y = 66; y <= h - bh - 44; y += 5) {
        if (clash(y)) continue;
        const d = Math.abs(y - desired);
        if (d < bestD) { bestD = d; bestY = y; }
      }
      if (bestY !== null) by = bestY;
      occ.push({ x: bx, y: by, w: bw, h: bh });
    }
    // leader line
    const lx = target[0] < bx ? bx : target[0] > bx + bw ? bx + bw : (target[0] < bx + bw / 2 ? bx : bx + bw);
    const ly = target[1] < by ? by : target[1] > by + bh ? by + bh : target[1];
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(target[0], target[1]); ctx.lineTo(lx, ly); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(target[0], target[1], 6, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    // box
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 14;
    rr(ctx, bx, by, bw, bh, 9); ctx.fillStyle = 'rgba(7,14,28,0.92)'; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = color; ctx.fillRect(bx, by, 4, bh);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = color; ctx.font = '800 ' + titleSize + 'px ' + FONT;
    ctx.fillText(title, bx + 12, by + pad);
    ctx.fillStyle = '#e2e8f0'; ctx.font = '600 ' + lineSize + 'px ' + FONT;
    lines.forEach(function (ln, i) { ctx.fillText(ln, bx + 12, by + pad + 21 + i * lh); });
    if (opt.foot) { ctx.fillStyle = '#94a3b8'; ctx.font = '600 10.5px ' + FONT; ctx.fillText(opt.foot, bx + 12, by + bh - 18); }
    ctx.restore();
  }
  function arcMark(ctx, j, color) {
    if (!j || !j.at) return;
    const r = 34;
    let a1 = Math.atan2(j.a[1] - j.at[1], j.a[0] - j.at[0]);
    let a2 = Math.atan2(j.b[1] - j.at[1], j.b[0] - j.at[0]);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    ctx.save();
    ctx.beginPath(); ctx.moveTo(j.at[0], j.at[1]); ctx.arc(j.at[0], j.at[1], r, a1, a1 + diff, diff < 0); ctx.closePath();
    ctx.fillStyle = 'rgba(45,212,191,0.18)'; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(j.at[0], j.at[1], r, a1, a1 + diff, diff < 0); ctx.stroke();
    ctx.restore();
  }
  function drawSkeleton(ctx, pts, w, h, opts) {
    opts = opts || {};
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // halo
    ctx.save(); ctx.shadowColor = 'rgba(45,212,191,0.85)'; ctx.shadowBlur = 10;
    CONN.forEach(function (c) {
      const a = px(pts, c[0], w, h), b = px(pts, c[1], w, h);
      if (!a || !b || a[2] < 0.25 || b[2] < 0.25) return;
      ctx.strokeStyle = COL[c[2]]; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    });
    ctx.restore();
    pts.forEach(function (p, i) {
      if (!p || p[2] < 0.25 || i <= 10) return;
      const x = p[0] * w, y = p[1] * h;
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.lineWidth = 2.2; ctx.strokeStyle = i % 2 === 1 ? '#0b6f8a' : '#9a3412';
      ctx.stroke();
    });
  }

  /* ------------------------------ figure plan ------------------------------- */
  function plan(a) {
    const cs = cyc(a);
    if (!cs.length) return [];
    const figs = [];
    const K = a.kinematics, st = a.spatiotemporal, sy = a.symmetry, tr = K.trunk, H = a.calibration.heightM || 1.7;
    const lc = sideCyc(a, 'left'), rc = sideCyc(a, 'right');
    const anyC = cs[Math.floor(cs.length / 2)];
    const mid = function (arr) { return arr.length ? arr[Math.floor(arr.length / 2)] : anyC; };
    const idxOf = function (c) { return cs.indexOf(c) + 1; };
    const sn = function (s) { return s === 'left' ? 'Left' : 'Right'; };
    function msT(c) { return c.tStart + (c.toeOff - c.tStart) * 0.45; }
    function swT(c) { return c.toeOff + (c.tEnd - c.toeOff) * 0.5; }
    function push(o) { o.no = figs.length + 1; figs.push(o); return o; }

    /* 1–2: heel strike (biomechanical) */
    ['left', 'right'].forEach(function (side) {
      const c = mid(side === 'left' ? lc : rc); if (!c) return;
      const kn = K.knee[side], hp = K.hip[side], an = K.ankle[side];
      push({
        kind: 'Biomechanical', title: sn(side) + ' heel strike — sagittal joint alignment at initial contact',
        t: c.tStart, side: side, cycle: idxOf(c), phase: 'Initial contact (heel strike, 0 % of cycle)',
        marks: ['angles', 'ground', 'plumb', 'stride'],
        callouts: [{ target: 'knee' + side[0].toUpperCase(), title: 'Knee at contact', lines: ['Joint angle marked on the limb', 'Reference 0–15° flexion'] }],
        caption: 'Skeleton and joint-angle arcs at ' + side + ' heel strike. Green dashed line = ground; orange dashed line = plumb line from the hip (line of gravity).',
        analysis: 'At ' + side + ' heel strike the knee is at ' + f(kn.atHS, 1) + '° flexion (reference 0–15°: ' + (isNum(kn.atHS) && kn.atHS <= 15 && kn.atHS >= -8 ? 'within range' : 'outside range') + '), the hip is at ' + f(hp.atHS, 1) + '° flexion (reference 20–35°) and the ankle is at ' + f(an.atHS, 1) + '° (reference −2° to +5°). The heel contacts first to start the loading response and absorb impact; reduced knee flexion at contact stiffens the limb, and hyperextension (negative value) stresses the posterior knee capsule. Suggested change: ' + (isNum(kn.atHS) && kn.atHS > 15 ? 'practise soft-knee landing and quadriceps control.' : isNum(kn.atHS) && kn.atHS < -4 ? 'avoid locking the knee back; strengthen quadriceps and stretch calf.' : 'keep this controlled heel strike; continue regular walking.')
      });
    });

    /* 3–4: toe-off (kinesiological) */
    ['left', 'right'].forEach(function (side) {
      const c = mid(side === 'left' ? lc : rc); if (!c) return;
      const an = K.ankle[side], hp = K.hip[side], kn = K.knee[side];
      push({
        kind: 'Kinesiological', title: sn(side) + ' toe-off — push-off and hip-flexor action',
        t: c.toeOff, side: side, cycle: idxOf(c), phase: 'Pre-swing / toe-off (about 60 % of cycle)',
        marks: ['angles', 'ground', 'kinesio'],
        callouts: [
          { target: 'calf', title: 'Gastrocnemius–soleus', lines: ['Concentric push-off at toe-off', 'Peak plantarflexion ' + f(an.plantarMax, 1) + '° (ref 8–22°)'] },
          { target: 'hip', title: 'Iliopsoas + rectus femoris', lines: ['Starts swing-phase hip flexion', 'Peak hip flexion ' + f(hp.max, 1) + '° (ref 20–40°)'] }
        ],
        caption: 'Kinesiological marking at toe-off. Callouts point to the muscle groups that generate push-off and start the swing phase; measured angles are marked on the limb.',
        analysis: sn(side) + ' push-off: peak plantarflexion is ' + f(an.plantarMax, 1) + '° (reference 8–22°, ' + (isNum(an.plantarMax) && an.plantarMax >= 8 && an.plantarMax <= 22 ? 'adequate' : 'outside range') + ') and peak hip flexion is ' + f(hp.max, 1) + '° (reference 20–40°). The calf drives forward propulsion while the hip flexors begin the swing. Suggested change: ' + (isNum(an.plantarMax) && an.plantarMax < 8 ? 'calf raises (3 × 12 slow) and push-off cueing.' : 'keep up calf and hip-flexor flexibility with daily stretching.')
      });
    });

    /* 5–6: mid-stance (kinesiological) */
    ['left', 'right'].forEach(function (side) {
      const c = mid(side === 'left' ? lc : rc); if (!c) return;
      const kn = K.knee[side];
      push({
        kind: 'Kinesiological', title: 'Mid-stance (' + side + ') — pelvic control and weight acceptance',
        t: msT(c), side: side, cycle: idxOf(c), phase: 'Mid-stance (single-limb support)',
        marks: ['angles', 'ground', 'plumb', 'kinesio'],
        callouts: [
          { target: 'hip', title: 'Gluteus medius / minimus', lines: ['Keeps the pelvis level in single support', 'Shoulder tilt ' + f(tr.tiltMean, 1) + '° (ref <5°)'] },
          { target: 'thigh', title: 'Quadriceps', lines: ['Controls knee yield during loading', 'Knee ROM ' + f(kn.rom, 1) + '° (ref 48–72°)'], side: side === 'left' ? 'right' : 'left' },
          { target: 'calf', title: 'Soleus', lines: ['Controls forward travel of the shank over the foot'], side: side === 'left' ? 'right' : 'left' }
        ],
        caption: 'Kinesiological marking in mid-stance. The plumb line from the hip shows how the body mass is balanced over the supporting foot.',
        analysis: 'In ' + side + ' mid-stance the body is supported on one limb. Mean shoulder tilt is ' + f(tr.tiltMean, 1) + '° (reference < 5°: ' + (isNum(tr.tiltMean) && tr.tiltMean <= 5 ? 'pelvic control looks adequate' : 'a Trendelenburg-type tilt suggests gluteus medius weakness') + '); ' + side + ' knee ROM is ' + f(kn.rom, 1) + '° and stance phase is ' + f(st.stancePct[side], 1) + ' % of the cycle. Suggested change: ' + (isNum(tr.tiltMean) && tr.tiltMean > 5 ? 'side-lying hip abduction, clam and side plank 3 × week; single-leg stance 3 × 30 s.' : 'keep gluteal and quadriceps strength with 2–3 weekly resistance sessions.')
      });
    });

    /* 7–8: mid-swing (biomechanical + kinesiological) */
    ['left', 'right'].forEach(function (side) {
      const c = mid(side === 'left' ? lc : rc); if (!c) return;
      const kn = K.knee[side], an = K.ankle[side];
      push({
        kind: 'Biomechanical + kinesiological', title: 'Mid-swing (' + side + ') — foot clearance mechanism',
        t: swT(c), side: side, cycle: idxOf(c), phase: 'Mid-swing (foot clearance)',
        marks: ['angles', 'ground', 'kinesio'],
        callouts: [
          { target: 'knee' + side[0].toUpperCase(), title: 'Knee flexion in swing', lines: ['Reference 50–72° for toe clearance', 'Observed peak ' + f(kn.peakSwing, 1) + '°'] },
          { target: 'ankle' + side[0].toUpperCase(), title: 'Tibialis anterior', lines: ['Lifts the foot in swing (dorsiflexion)', 'Lowest swing angle ' + f(an.swingMin, 1) + '°'], side: side === 'left' ? 'left' : 'right' }
        ],
        caption: 'Biomechanical and kinesiological marking in mid-swing. Reduced knee flexion or a plantarflexed ankle lowers toe clearance and increases trip risk.',
        analysis: sn(side) + ' mid-swing: peak knee flexion is ' + f(kn.peakSwing, 1) + '° (reference 50–72°: ' + (isNum(kn.peakSwing) && kn.peakSwing >= 50 ? 'adequate clearance' : 'reduced clearance') + ') and the lowest swing ankle angle is ' + f(an.swingMin, 1) + '° (reference ≥ 0°, no foot drop). Suggested change: ' + (isNum(kn.peakSwing) && kn.peakSwing < 50 ? 'hamstring curls, heel slides and obstacle-crossing drills 2 × 10 daily.' : isNum(an.swingMin) && an.swingMin < -5 ? 'tibialis anterior strengthening and gait retraining; check nerve function.' : 'maintain knee and ankle mobility; no specific change needed.')
      });
    });

    /* 9: loading response (shock absorption) */
    const lrSide = 'left', lrC = mid(lc) || anyC;
    if (lrC) {
      const kn = K.knee[lrSide];
      push({
        kind: 'Biomechanical', title: 'Loading response (' + lrSide + ') — knee yield and shock absorption',
        t: lrC.tStart + (lrC.toeOff - lrC.tStart) * 0.12, side: lrSide, cycle: idxOf(lrC), phase: 'Loading response (0–10 % of cycle)',
        marks: ['angles', 'ground', 'plumb', 'kinesio'],
        callouts: [{ target: 'thigh', title: 'Quadriceps (eccentric)', lines: ['Controls knee flexion after heel strike', 'Peak stance flexion ' + f(kn.peakStance, 1) + '° (ref 12–28°)'] }],
        caption: 'Loading response: the knee flexes slightly under body weight to absorb impact. Eccentric quadriceps action controls this flexion.',
        analysis: 'Peak knee flexion in stance is ' + f(kn.peakStance, 1) + '° (reference 12–28°: ' + (isNum(kn.peakStance) && kn.peakStance >= 12 && kn.peakStance <= 28 ? 'normal shock absorption' : 'outside range') + '). Too little flexion stiffens the limb and sends load to the hip and spine; too much requires quadriceps strength. Suggested change: ' + (isNum(kn.peakStance) && kn.peakStance < 12 ? 'quadriceps eccentric control and soft-knee landing practice.' : isNum(kn.peakStance) && kn.peakStance > 28 ? 'quadriceps strengthening (sit-to-stand, step-downs) 2–3 × week.' : 'keep normal knee control; no change needed.')
      });
    }

    /* 10: terminal stance (heel rise / propulsion) */
    const tsSide = 'right', tsC = mid(rc) || anyC;
    if (tsC) {
      const hp = K.hip[tsSide], an = K.ankle[tsSide];
      push({
        kind: 'Kinesiological', title: 'Terminal stance (' + tsSide + ') — heel rise, hip extension and propulsion',
        t: tsC.tStart + (tsC.toeOff - tsC.tStart) * 0.72, side: tsSide, cycle: idxOf(tsC), phase: 'Terminal stance (30–50 % of cycle)',
        marks: ['angles', 'ground', 'plumb', 'kinesio'],
        callouts: [
          { target: 'hip', title: 'Gluteus maximus + hip flexors stretched', lines: ['Hip reaches peak extension behind the body', 'Extension ' + f(isNum(hp.min) ? Math.abs(Math.min(0, hp.min)) : NaN, 1) + '° (ref 5–20°)'] },
          { target: 'calf', title: 'Gastrocnemius–soleus', lines: ['Heel rises, body moves forward over the forefoot'] }
        ],
        caption: 'Terminal stance: the heel lifts and the body is propelled forward. Hip extension and calf tension store and release energy.',
        analysis: 'Hip extension reaches ' + f(isNum(hp.min) ? Math.abs(Math.min(0, hp.min)) : NaN, 1) + '° (reference 5–20°: ' + (isNum(hp.min) && Math.abs(Math.min(0, hp.min)) >= 5 ? 'adequate' : 'limited') + ') and peak ankle plantarflexion is ' + f(an.plantarMax, 1) + '°. Limited hip extension shortens the step and increases lumbar loading. Suggested change: ' + (isNum(hp.min) && Math.abs(Math.min(0, hp.min)) < 5 ? 'hip flexor stretch (half-kneeling lunge 2 × 30 s) and glute bridge 2 × 10 daily.' : 'maintain hip extension and calf strength with regular walking and heel raises.')
      });
    }

    /* 11: posture & arm swing */
    push({
      kind: 'Kinesiological', title: 'Trunk posture and reciprocal arm swing — mid-cycle',
      t: anyC.tStart + (anyC.tEnd - anyC.tStart) * 0.5, side: anyC.side, cycle: idxOf(anyC), phase: 'Mid-cycle overview (posture, balance and energy efficiency)',
      marks: ['angles', 'ground', 'plumb', 'kinesio'],
      callouts: [
        { target: 'hip', title: 'Trunk extensors & abdominals', lines: ['Align the trunk over the base of support', 'Mean trunk lean ' + f(tr.leanMean, 1) + '° (ref −3° to 10°)'] },
        { target: 'shoulder', title: 'Reciprocal arm swing', lines: ['Left ' + f(tr.armLeft_m * 100, 0) + ' cm · Right ' + f(tr.armRight_m * 100, 0) + ' cm', 'Reference 15–40 cm each side'] }
      ],
      caption: 'Posture and arm swing: the plumb line from the hip shows how the trunk is aligned; callouts mark trunk control and arm swing.',
      analysis: 'Mean trunk lean is ' + f(tr.leanMean, 1) + '° (reference −3° to 10°: ' + (isNum(tr.leanMean) && tr.leanMean > 10 ? 'excess forward lean' : 'within range') + ') and arm swing is ' + f(tr.armLeft_m * 100, 0) + ' cm left / ' + f(tr.armRight_m * 100, 0) + ' cm right (reference 15–40 cm; asymmetry ' + f(tr.armAsymPct, 0) + ' %). Reduced or one-sided arm swing reduces balance and raises energy cost. Suggested change: ' + (isNum(tr.armAsymPct) && tr.armAsymPct > 25 ? 'conscious reciprocal arm-swing drills and neurological review if one arm is stiff.' : isNum(tr.leanMean) && tr.leanMean > 10 ? 'upright posture cueing and core/hip-extensor strengthening.' : 'keep upright posture and normal arm swing.')
    });

    /* 12–13: clinical findings (most severe two with timestamps) */
    const devs = ((a.advanced && a.advanced.deviations) || []).filter(function (d) { return isNum(d.time); });
    const sevScore = { severe: 0, moderate: 1, mild: 2 };
    const worstList = devs.slice().sort(function (x, y) { return (sevScore[x.severity] === undefined ? 3 : sevScore[x.severity]) - (sevScore[y.severity] === undefined ? 3 : sevScore[y.severity]); }).slice(0, 2);
    worstList.forEach(function (worst, wi) {
      const side = worst.side || 'left';
      const c = (sideCyc(a, side).find(function (x) { return Math.abs(x.tStart - worst.time) < 0.35 || (worst.time >= x.tStart - 0.2 && worst.time <= x.tEnd + 0.2); })) || mid(sideCyc(a, side)) || anyC;
      const t = c ? clamp(worst.time, c.tStart, c.tEnd) : worst.time;
      push({
        kind: 'Clinical finding marking', title: 'Finding ' + worst.no + ' — ' + worst.parameter,
        t: t, side: side, cycle: idxOf(c), phase: 'Flagged event (' + worst.category + ')',
        marks: ['angles', 'ground', 'plumb', 'clinical'],
        clinical: {
          id: worst.no, parameter: worst.parameter, observed: worst.observed, expected: worst.expected,
          percentText: worst.percentText, severity: worst.severity, reason: worst.significance,
          target: worst.category === 'Posture' ? 'trunk' : (worst.category === 'Symmetry' || worst.category === 'Variability' ? 'both' : (/ankle|foot/i.test(worst.parameter) ? 'ankle' + side[0].toUpperCase() : /hip/i.test(worst.parameter) ? 'hip' + side[0].toUpperCase() : 'knee' + side[0].toUpperCase()))
        },
        callouts: [],
        caption: 'Clinical finding marking for ' + worst.no + ': the flagged event is shown at the measured timestamp with the observed value, reference and percentage change.',
        analysis: 'Finding ' + worst.no + ' (' + worst.parameter + ', severity: ' + worst.severity + '): observed ' + worst.observed + ' against reference ' + worst.expected + ' — a change of ' + worst.percentText + ' from the normal limit at t = ' + ts(t) + '. ' + (worst.significance || '') + ' Suggested change: address this as priority ' + (wi + 1) + '. ' + (worst.category === 'Symmetry' || worst.category === 'Variability' ? 'Train the limiting limb and use rhythm cueing; re-test in 4–6 weeks.' : 'Target it with the physiotherapy plan in section 8 and re-test in 4–6 weeks.')
      });
    });

    /* 14–15: 3D skeletal motion views */
    const m3 = a.motion3d;
    if (m3) {
      const tMid = m3.cycle.tStart + (m3.cycle.tEnd - m3.cycle.tStart) * 0.5;
      push({
        kind: '3D skeletal view (side)', title: '3D motion reconstruction — sagittal sequence over one gait cycle',
        t: tMid, side: m3.cycle.side, cycle: idxOf(anyC), phase: '3D reconstruction: 0 %, 25 %, 50 %, 75 % of the cycle overlaid',
        marks: [], motion3d: true, yaw: 0, view: 'side', callouts: [],
        caption: 'True 3D skeleton (forward, lateral and vertical axes) reconstructed from filtered, oblique-corrected landmarks. Four phase poses of one complete cycle are overlaid from heel strike to heel strike.',
        analysis: 'The 3D reconstruction shows one complete gait cycle (stride time ' + f(m3.cycle.strideTime, 2) + ' s, stance ' + f(m3.cycle.stancePct, 1) + ' % of the cycle). Overlaid at 0 %, 25 %, 50 % and 75 % you can see the forward step span, the knee bend in swing, push-off at the rear and the vertical pelvis path. Walking speed is ' + f(st.speed_mps, 2) + ' m/s with stride length ' + f(st.strideLength_m.mean, 2) + ' m. Suggested change: ' + (isNum(st.speed_mps) && st.speed_mps < 1.0 ? 'work on step length and push-off to bring speed toward 1.0–1.3 m/s.' : 'gait timing and step span look functional; keep regular walking.')
      });
      push({
        kind: '3D skeletal view (oblique)', title: '3D motion reconstruction — oblique view showing limb separation and pelvic rotation',
        t: tMid, side: m3.cycle.side, cycle: idxOf(anyC), phase: '3D reconstruction: oblique view (about 35° yaw)',
        marks: [], motion3d: true, yaw: 0.62, view: 'oblique', callouts: [],
        caption: 'Oblique 3D view of the same cycle. Lateral offsets between left and right limbs make the step width, crossing-over and limb symmetry visible.',
        analysis: 'The oblique 3D view separates the left (blue) and right (orange) limbs. Step width is estimated (lateral hip/ankle offsets are scaled to body height), so use it to judge limb symmetry, crossing-over and stance width rather than absolute millimetres. Symmetry index is ' + f(sy.index, 1) + ' / 100 and stance asymmetry ' + f(sy.stanceAsymPct, 1) + ' %. Suggested change: ' + (isNum(sy.index) && sy.index < 90 ? 'unilateral strength and balance training on the weaker limb; check hip abductors.' : 'limb symmetry is good; maintain with balanced strength work.')
      });
    }
    return figs.slice(0, 20);
  }

  /* ------------------------------- annotate --------------------------------- */
  function annotate(ctx, bw, bh, pts, fig, analysis) {
    const ang = anglesFor(pts, bw, bh);
    const occupied = [];
    const marks = fig.marks || [];
    const sideCol = fig.side === 'left' ? COL.L : COL.R;

    // ground line
    if (marks.indexOf('ground') >= 0) {
      let gy = 0;
      [29, 30, 31, 32].forEach(function (k) { const p = px(pts, k, bw, bh); if (p && p[2] > 0.25) gy = Math.max(gy, p[1]); });
      if (gy > 0) {
        ctx.save(); ctx.strokeStyle = 'rgba(34,197,94,0.9)'; ctx.lineWidth = 2.4; ctx.setLineDash([10, 7]);
        ctx.beginPath(); ctx.moveTo(24, gy + 6); ctx.lineTo(bw - 24, gy + 6); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(34,197,94,0.95)'; ctx.font = '700 12px ' + FONT; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
        ctx.fillText('GROUND LINE', bw - 28, gy + 10);
        ctx.restore();
      }
    }
    // plumb line from hip midpoint
    if (marks.indexOf('plumb') >= 0) {
      const h1 = px(pts, 23, bw, bh), h2 = px(pts, 24, bw, bh);
      if (h1 && h2) {
        const hx = (h1[0] + h2[0]) / 2, hy = (h1[1] + h2[1]) / 2;
        let gy = hy;
        [29, 30, 31, 32].forEach(function (k) { const p = px(pts, k, bw, bh); if (p && p[2] > 0.25) gy = Math.max(gy, p[1]); });
        ctx.save(); ctx.strokeStyle = 'rgba(245,158,11,0.95)'; ctx.lineWidth = 2; ctx.setLineDash([7, 6]);
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx, gy + 6); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(245,158,11,0.95)'; ctx.font = '700 11.5px ' + FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText('LINE OF GRAVITY (hip plumb line)', hx + 6, hy - 6);
        ctx.restore();
      }
    }
    // stride line between feet
    if (marks.indexOf('stride') >= 0) {
      const f1 = px(pts, 29, bw, bh), f2 = px(pts, 30, bw, bh) || px(pts, 30, bw, bh);
      const lf = px(pts, 31, bw, bh) || f1, rf = px(pts, 32, bw, bh) || f2;
      if (lf && rf) {
        const y = Math.min(bh - 52, Math.max(lf[1], rf[1]) + 26);
        ctx.save(); ctx.strokeStyle = 'rgba(196,181,253,0.95)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(lf[0], y); ctx.lineTo(rf[0], y); ctx.stroke();
        [lf, rf].forEach(function (p) { ctx.beginPath(); ctx.moveTo(p[0], y - 6); ctx.lineTo(p[0], y + 6); ctx.stroke(); });
        ctx.fillStyle = 'rgba(196,181,253,0.98)'; ctx.font = '700 11.5px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText('STEP / STRIDE SPAN', (lf[0] + rf[0]) / 2, y - 4);
        ctx.restore();
      }
    }
    // angle arcs
    if (marks.indexOf('angles') >= 0) {
      ['hip', 'knee', 'ankle'].forEach(function (j) {
        ['L', 'R'].forEach(function (s) {
          const o = ang[j + s];
          if (!o) return;
          const isFigSide = (s === 'L') === (fig.side === 'left');
          arcMark(ctx, o, isFigSide ? sideCol : '#cbd5e1');
        });
      });
    }
    // clinical highlight
    if (fig.clinical) {
      const cl = fig.clinical;
      const targets = [];
      function T(key) {
        if (key === 'trunk') { const a1 = px(pts, 11, bw, bh), b1 = px(pts, 12, bw, bh); return a1 && b1 ? [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2] : null; }
        if (key === 'both') { const a1 = px(pts, 25, bw, bh), b1 = px(pts, 26, bw, bh); return a1 && b1 ? [(a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2] : null; }
        const map = { hipL: 23, hipR: 24, kneeL: 25, kneeR: 26, ankleL: 27, ankleR: 28 };
        const p = px(pts, map[key], bw, bh); return p ? [p[0], p[1]] : null;
      }
      const tg = T(cl.target) || T('kneeL') || [bw * 0.5, bh * 0.5];
      targets.push(tg);
      if (cl.target === 'both') {
        [T('kneeL'), T('kneeR'), T('ankleL'), T('ankleR')].forEach(function (p) {
          if (!p) return;
          ctx.save(); ctx.strokeStyle = 'rgba(239,68,68,0.95)'; ctx.lineWidth = 2.4; ctx.setLineDash([6, 5]);
          ctx.beginPath(); ctx.arc(p[0], p[1], 26, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        });
      } else {
        ctx.save(); ctx.strokeStyle = 'rgba(239,68,68,0.95)'; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.arc(tg[0], tg[1], 32, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      }
      const sevTxt = cl.severity ? cl.severity.toUpperCase() : '';
      callout(ctx, bw, bh, tg, cl.id + ' · ' + cl.parameter, [
        'Observed: ' + cl.observed,
        'Expected: ' + cl.expected,
        'Change vs normal limit: ' + cl.percentText,
        'Severity: ' + sevTxt
      ], COL.bad, { w: 250, occupied: occupied, foot: 'Flagged at t = ' + ts(fig.t) + ' · cycle ' + (fig.cycle || '—') });
    }
    // kinesiology / biomech callouts
    (fig.callouts || []).forEach(function (co, i) {
      let target = null;
      const key = co.target;
      if (key === 'calf') { const k = px(pts, fig.side === 'left' ? 27 : 28, bw, bh), h = px(pts, fig.side === 'left' ? 25 : 26, bw, bh); if (k && h) target = [k[0], (k[1] + h[1]) / 2]; }
      else if (key === 'thigh') { const k = px(pts, fig.side === 'left' ? 25 : 26, bw, bh), h = px(pts, fig.side === 'left' ? 23 : 24, bw, bh); if (k && h) target = [k[0], (k[1] + h[1]) / 2]; }
      else if (key === 'hip') { const h = px(pts, fig.side === 'left' ? 23 : 24, bw, bh); if (h) target = [h[0], h[1]]; }
      else if (key === 'shoulder') { const s1 = px(pts, 11, bw, bh), s2 = px(pts, 12, bw, bh); if (s1 && s2) target = [(s1[0] + s2[0]) / 2, (s1[1] + s2[1]) / 2]; }
      else if (/^knee[LR]$/.test(key)) { const k = px(pts, key === 'kneeL' ? 25 : 26, bw, bh); if (k) target = [k[0], k[1]]; }
      else if (/^ankle[LR]$/.test(key)) { const k = px(pts, key === 'ankleL' ? 27 : 28, bw, bh); if (k) target = [k[0], k[1]]; }
      if (!target) return;
      const paint = co.target === 'calf' ? '#fca5a5' : co.target === 'hip' || co.target === 'thigh' ? '#93c5fd' : '#86efac';
      callout(ctx, bw, bh, target, co.title, co.lines, co.target === 'calf' ? '#fb7185' : co.target === 'hip' || co.target === 'thigh' ? '#60a5fa' : '#4ade80',
        { side: co.side || (target[0] > bw * 0.5 ? 'left' : 'right'), w: 236, occupied: occupied });
    });

    // angle labels near joints
    if (marks.indexOf('angles') >= 0) {
      [['hipL', -40, -26, COL.L], ['hipR', 40, -26, COL.R], ['kneeL', -52, 8, COL.L], ['kneeR', 52, 8, COL.R], ['ankleL', -56, 16, COL.L], ['ankleR', 56, 16, COL.R]].forEach(function (d) {
        const o = ang[d[0]]; if (!o) return;
        const label = (d[0].indexOf('hip') === 0 ? 'Hip ' : d[0].indexOf('knee') === 0 ? 'Knee ' : 'Ankle ') + (o.deg >= 0 ? '' : '−') + Math.abs(o.deg).toFixed(0) + '°';
        pill(ctx, label, clamp(o.at[0] + d[1], 60, bw - 60), clamp(o.at[1] + d[2], 72, bh - 62), { size: 13, color: d[3], bg: 'rgba(8,15,30,0.86)', border: d[3] });
      });
    }
  }

  function frameHeaderFooter(ctx, bw, bh, fig, analysis, opts) {
    const a = analysis;
    const rep = opts.reportId || a.reportId || '';
    // header band
    const g = ctx.createLinearGradient(0, 0, bw, 0);
    g.addColorStop(0, 'rgba(6,14,28,0.94)'); g.addColorStop(1, 'rgba(9,32,48,0.90)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, bw, 58);
    ctx.fillStyle = COL.teal; ctx.fillRect(0, 56, bw, 2);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = COL.teal; ctx.font = '800 16px ' + FONT;
    ctx.fillText('FIG. ' + fig.no, 16, 29);
    ctx.fillStyle = '#ffffff'; ctx.font = '800 17px ' + FONT;
    const badge = 'FIG. ' + fig.no + '  ';
    ctx.fillText(fig.title, 16 + ctx.measureText(badge).width + 6, 21);
    ctx.fillStyle = '#a5f3fc'; ctx.font = '600 12.5px ' + FONT;
    ctx.fillText(fig.kind.toUpperCase() + '  ·  ' + fig.phase, 16 + ctx.measureText(badge).width + 6, 42);
    ctx.textAlign = 'right'; ctx.fillStyle = '#fde68a'; ctx.font = '800 15px ' + FONT;
    ctx.fillText('t = ' + ts(fig.t), bw - 16, 21);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '600 12px ' + FONT;
    ctx.fillText('Cycle ' + (fig.cycle || '—') + '  ·  ' + (fig.side ? fig.side + ' limb' : ''), bw - 16, 42);

    // footer band
    ctx.fillStyle = 'rgba(6,14,28,0.92)'; ctx.fillRect(0, bh - 40, bw, 40);
    ctx.fillStyle = COL.teal; ctx.fillRect(0, bh - 42, bw, 2);
    ctx.textAlign = 'left'; ctx.fillStyle = '#e2e8f0'; ctx.font = '600 12px ' + FONT;
    ctx.fillText('Sakib Gait Report · No. ' + rep + ' · © 2026 S M Nazmuz Sakib', 16, bh - 20);
    ctx.textAlign = 'right'; ctx.fillStyle = '#94a3b8'; ctx.font = '600 11.5px ' + FONT;
    ctx.fillText('Sakib Gait Analyzer · analytical marking (2D video' + (fig.motion3d ? ' + 3D motion' : '') + ')', bw - 16, bh - 20);
  }

  /* -------------------------------- render ---------------------------------- */
  function seekVideo(video, t) {
    return new Promise(function (resolve) {
      let done = false;
      const finish = function (ok) { if (done) return; done = true; cleanup(); setTimeout(function () { resolve(ok); }, 0); };
      const onSeeked = function () { finish(true); };
      const onErr = function () { finish(false); };
      const timer = setTimeout(function () { finish(false); }, 4000);
      function cleanup() { video.removeEventListener('seeked', onSeeked); video.removeEventListener('error', onErr); clearTimeout(timer); }
      video.addEventListener('seeked', onSeeked); video.addEventListener('error', onErr);
      try { video.currentTime = Math.max(0, Math.min(t, (video.duration || t + 1) - 0.02)); } catch (e) { finish(false); }
    });
  }

  /* ---------------------- 3D skeletal motion figure ------------------------- */
  function render3dFigure(fig, analysis, opts) {
    const m = analysis.motion3d;
    if (!m) return null;
    const bw = W, bh = Math.round(W / 1.6);
    const c = document.createElement('canvas'); c.width = bw; c.height = bh;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, bh);
    g.addColorStop(0, '#07182c'); g.addColorStop(0.6, '#0a2036'); g.addColorStop(1, '#05111f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, bw, bh);
    const yaw = fig.yaw || 0, cyw = Math.cos(yaw), syw = Math.sin(yaw), tilt = fig.yaw ? 0.30 : 0.0;
    const N = m.n || 21;
    function proj(p, ox, oy, sc) {
      const x = p[0] * cyw - p[1] * syw;
      const depth = p[0] * syw + p[1] * cyw;
      const y = -p[2] - depth * tilt;
      return [ox + x * sc, oy + y * sc];
    }
    const poseIdx = [0, Math.round((N - 1) * 0.25), Math.round((N - 1) * 0.5), Math.round((N - 1) * 0.75), N - 1];
    /* bounds over all samples */
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minU = Infinity;
    Object.keys(m.joints).forEach(function (k) {
      m.joints[k].forEach(function (p) {
        const q = proj(p, 0, 0, 1);
        if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0];
        if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1];
        if (p[2] < minU) minU = p[2];
      });
    });
    const top = 74, bottom = bh - 56;
    const sc = Math.min((bw - 150) / Math.max(0.2, maxX - minX), (bottom - top - 30) / Math.max(0.2, maxY - minY));
    const ox = bw / 2 - ((minX + maxX) / 2) * sc;
    const oy = top + ((bottom - top) - (maxY - minY) * sc) / 2 - minY * sc;
    /* floor grid */
    const gy = oy - minU * sc;
    ctx.save();
    ctx.strokeStyle = 'rgba(56,189,248,0.16)'; ctx.lineWidth = 1;
    for (let i = -8; i <= 8; i++) {
      const a0 = proj([i * 0.12, -0.5, minU], ox, oy, sc), a1 = proj([i * 0.12, 0.5, minU], ox, oy, sc);
      ctx.beginPath(); ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]); ctx.stroke();
    }
    for (let jx = -4; jx <= 4; jx++) {
      const a0 = proj([-1.0, jx * 0.12, minU], ox, oy, sc), a1 = proj([1.0, jx * 0.12, minU], ox, oy, sc);
      ctx.beginPath(); ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]); ctx.stroke();
    }
    ctx.restore();
    ctx.save(); ctx.fillStyle = 'rgba(148,197,255,0.75)'; ctx.font = '700 11px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText('3D MOTION SPACE · origin = hip centre · axes scaled to stature', bw / 2, 68);
    ctx.restore();
    const poseCols = ['#2dd4bf', '#38bdf8', '#fbbf24', '#c4b5fd', '#f472b6'];
    const poseLabs = ['0 % heel strike', '25 % midstance', '50 % toe-off region', '75 % mid-swing', '100 % heel strike'];
    poseIdx.forEach(function (pi, n) {
      const col = poseCols[n];
      const pts = {};
      Object.keys(m.joints).forEach(function (k) { pts[k] = proj(m.joints[k][pi], ox, oy, sc); });
      ctx.save(); ctx.globalAlpha = n === poseIdx.length - 1 ? 0.55 : 0.95; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      CONN.forEach(function (cn) {
        const a1 = pts[cn[0]], b1 = pts[cn[1]];
        if (!a1 || !b1) return;
        ctx.strokeStyle = cn[2] === 'L' ? '#38bdf8' : cn[2] === 'R' ? '#fb923c' : '#e2e8f0';
        ctx.lineWidth = cn[2] === 'T' ? 5 : 4;
        ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(b1[0], b1[1]); ctx.stroke();
      });
      Object.keys(pts).forEach(function (k) {
        const p = pts[k];
        ctx.beginPath(); ctx.arc(p[0], p[1], k === '0' ? 6 : 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
      });
      /* label at the nose */
      const nose = pts['0'];
      if (nose) {
        const lab = poseLabs[n];
        ctx.font = '700 11px ' + FONT; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(lab).width;
        const right = n % 2 === 0;
        const lx = right ? nose[0] + 9 : nose[0] - 9 - (tw + 12);
        const ly = nose[1] - 22 + n * 15;
        ctx.fillStyle = 'rgba(6,14,28,0.82)'; rr(ctx, lx, ly, tw + 12, 18, 5); ctx.fill();
        ctx.textAlign = 'left'; ctx.fillStyle = col; ctx.fillText(lab, lx + 6, ly + 10);
      }
      ctx.restore();
    });
    /* side legend */
    ctx.save();
    rr(ctx, 14, bh - 86, 300, 36, 7); ctx.fillStyle = 'rgba(6,14,28,0.84)'; ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.4)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.font = '700 11.5px ' + FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8'; ctx.fillText('LEFT limb', 24, bh - 68);
    ctx.fillStyle = '#fb923c'; ctx.fillText('RIGHT limb', 116, bh - 68);
    ctx.fillStyle = '#e2e8f0'; ctx.fillText('TRUNK', 212, bh - 68);
    ctx.restore();
    frameHeaderFooter(ctx, bw, bh, fig, analysis, opts || {});
    return c.toDataURL('image/jpeg', 0.86);
  }

  async function renderFigure(fig, job, analysis, opts) {
    if (fig.motion3d) return render3dFigure(fig, analysis, opts || {});
    const frames = job.frames || [];
    if (!frames.length) return null;
    let fr = frames[0];
    let best = Infinity;
    frames.forEach(function (x) { const d = Math.abs(x.t - fig.t); if (d < best) { best = d; fr = x; } });
    fig.t = fr.t;
    const aspect = job.aspect || (1.6);
    const bw = W, bh = Math.round(W / aspect);
    const c = document.createElement('canvas'); c.width = bw; c.height = bh;
    const ctx = c.getContext('2d');

    let drewVideo = false;
    const video = job.video;
    let camT = null;
    if (job.input && job.input.type === 'file' && video && video.readyState >= 2) {
      const ok = await seekVideo(video, fr.t);
      if (ok) {
        try {
          ctx.drawImage(video, 0, 0, bw, bh);
          drewVideo = true;
        } catch (e) { drewVideo = false; }
      }
    }
    if (!drewVideo) {
      const g = ctx.createLinearGradient(0, 0, bw, bh);
      g.addColorStop(0, '#0b1a2e'); g.addColorStop(0.55, '#0e2238'); g.addColorStop(1, '#07111f');
      ctx.fillStyle = g; ctx.fillRect(0, 0, bw, bh);
      ctx.strokeStyle = 'rgba(56,189,248,0.10)'; ctx.lineWidth = 1;
      for (let x = 0; x < bw; x += 40) { ctx.beginPath(); ctx.moveTo(x, 58); ctx.lineTo(x, bh - 40); ctx.stroke(); }
      for (let y = 58; y < bh - 40; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(bw, y); ctx.stroke(); }
      if (frames.length) {
        const p = fr.p; let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let i = 11; i < 33; i++) { if (!p[i] || p[i][2] < 0.2) continue; minX = Math.min(minX, p[i][0]); maxX = Math.max(maxX, p[i][0]); minY = Math.min(minY, p[i][1]); maxY = Math.max(maxY, p[i][1]); }
        if (isFinite(minX) && maxX > minX) {
          const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
          const scale = Math.min(bw * 0.52 / Math.max(0.05, maxX - minX), (bh * 0.72) / Math.max(0.05, maxY - minY));
          camT = { sx: bw / 2 - cx * scale, sy: bh * 0.53 - cy * scale, scale: scale };
        }
      }
    }
    // slight vignette for legibility
    const vg = ctx.createLinearGradient(0, 58, 0, bh - 40);
    vg.addColorStop(0, 'rgba(2,6,14,0.10)'); vg.addColorStop(0.5, 'rgba(2,6,14,0.0)'); vg.addColorStop(1, 'rgba(2,6,14,0.22)');
    ctx.fillStyle = vg; ctx.fillRect(0, 58, bw, bh - 98);

    let pts = fr.p;
    if (!drewVideo && camT) {
      // place the pose skeleton in the middle of the analysis plate
      pts = fr.p.map(function (q) { return q ? [(q[0] * camT.scale + camT.sx) / bw, (q[1] * camT.scale + camT.sy) / bh, q[2]] : q; });
    }
    drawSkeleton(ctx, pts, bw, bh);
    annotate(ctx, bw, bh, pts, fig, analysis);
    frameHeaderFooter(ctx, bw, bh, fig, analysis, opts || {});
    return c.toDataURL('image/jpeg', 0.82);
  }

  async function build(job, analysis) {
    let opts = {};
    try {
      opts.reportId = analysis.reportId;
      const planned = plan(analysis);
      const out = [];
      for (let i = 0; i < planned.length; i++) {
        try {
          const fig = planned[i];
          const img = await renderFigure(fig, job, analysis, opts);
          if (img) {
            delete fig.marks;
            out.push({ no: fig.no, kind: fig.kind, title: fig.title, t: Math.round(fig.t * 100) / 100, side: fig.side, cycle: fig.cycle, phase: fig.phase, caption: fig.caption, analysis: fig.analysis || '', image: img });
          }
        } catch (e) { console.warn('figure failed', e); }
      }
      return out;
    } catch (e) { console.warn('figures failed', e); return []; }
  }

  global.SakibFigures = { build: build, plan: plan };
})(typeof window !== 'undefined' ? window : globalThis);
