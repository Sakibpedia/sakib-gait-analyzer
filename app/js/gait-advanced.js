/* ============================================================================
 * Sakib Gait Analyzer — gait-advanced.js
 * Advanced clinical reasoning layer for the Sakib Gait Report:
 *   - percentage deviations with timestamps (cycle / side / frame)
 *   - potential disease conditions with probability percentages and reasons
 *   - future disease risks if the gait pattern is maintained
 *   - possible previous conditions (history to confirm)
 *   - biomechanical, kinesiological, orthopaedic and other-factor analysis
 * All values are decision-support estimates, not diagnoses.
 * ========================================================================== */
(function (global) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function mean(arr) { const f = arr.filter(isNum); return f.length ? f.reduce(function (x, y) { return x + y; }, 0) / f.length : NaN; }
  function fmt(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 1 : d) : '—'; }
  function sgn(v, d) { const s = fmt(v, d); return (v > 0 ? '+' : '') + s; }
  function ts(t) { return isNum(t) ? Number(t).toFixed(2) + ' s' : 'throughout'; }
  function pctInt(v) { return Math.round(clamp(v, 0, 100)); }

  /* ============================ TIMESTAMP HELPERS ========================== */
  function cyclesOf(a) { return (a.events && a.events.cycles) || []; }
  function strikesOf(a) { return (a.events && a.events.strikes) || []; }
  function sideCycles(a, side) { return cyclesOf(a).filter(function (c) { return c.side === side; }); }

  function pickCycle(a, fn) {
    const cs = cyclesOf(a);
    if (!cs.length) return null;
    let best = null, bv = -Infinity;
    cs.forEach(function (c, i) {
      const v = fn(c, i, cs);
      if (isNum(v) && v > bv) { bv = v; best = c; }
    });
    return best;
  }
  function within(c, frac) { return c ? c.tStart + (c.tEnd - c.tStart) * frac : null; }
  function swingMid(c) { return c ? c.toeOff + (c.tEnd - c.toeOff) * 0.5 : null; }

  function timeInfo(a, t, cycle, side, note) {
    const fps = (a.input && a.input.fps) || 30;
    return {
      t: isNum(t) ? Math.round(t * 100) / 100 : null,
      frame: isNum(t) ? Math.round(t * fps) : null,
      cycle: cycle ? (cyclesOf(a).indexOf(cycle) + 1) : null,
      side: side || (cycle ? cycle.side : null),
      note: note || ''
    };
  }

  /* Returns a timestamp object for a clinical finding parameter. */
  function locate(a, category, parameter) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, cs = cyclesOf(a);
    const meanCycle = cs.length ? cs[Math.floor(cs.length / 2)] : null;
    const P = parameter || '';
    let c = null, t = null, side = null, note = '';
    const isLeftSide = /\(left/.test(P), isRightSide = /\(right/.test(P);

    if (/Gait speed/.test(P)) {
      const ss = st.speedSeries;
      if (ss && ss.t && ss.v && ss.t.length) {
        let idx = 0, ext = -Infinity;
        const wantMin = st.speed_mps < 1.0;
        ss.t.forEach(function (tt, i) {
          if (!isNum(ss.v[i])) return;
          const d = wantMin ? -ss.v[i] : ss.v[i];
          if (d > ext) { ext = d; idx = i; }
        });
        t = ss.t[idx]; note = (wantMin ? 'slowest point' : 'fastest point') + ' of the walk';
        if (!c) {
          c = cs.find(function (x) { return t >= x.tStart && t <= x.tEnd; }) || meanCycle;
        }
      }
    } else if (/Cadence|Stride time/.test(P)) {
      const slow = /Stride time/.test(P) ? (st.strideTime_s.mean > 1.35) : (st.cadence_spm < 90);
      c = pickCycle(a, function (x) { return slow ? x.strideTime : -x.strideTime; });
      t = c && c.tStart; note = slow ? 'longest stride time' : 'shortest stride time';
    } else if (/Stride length asymmetry/.test(P)) {
      c = pickCycle(a, function (x) { return Math.abs(x.strideLength - st.strideLength_m.mean); });
      t = c && c.tStart; side = c && c.side; note = 'widest stride-length difference';
    } else if (/Step length asymmetry/.test(P)) {
      const longSide = st.stepLength_m.LR >= st.stepLength_m.RL ? 'right' : 'left';
      const stk = strikesOf(a).find(function (s) { return s.side === longSide; }) || strikesOf(a)[0];
      if (stk) { t = stk.t; side = stk.side; }
      c = cs.find(function (x) { return isNum(t) && t >= x.tStart - 0.1 && t <= x.tEnd + 0.1; }) || meanCycle;
      note = 'longer step (' + (longSide === 'right' ? 'L→R' : 'R→L') + ')';
    } else if (/Step length|Stride length/.test(P)) {
      const short = /strideLength/.test(P) ? (st.strideLength_m.mean / (a.calibration.heightM || 1.7) < 0.74) : (st.stepLength_m.mean / (a.calibration.heightM || 1.7) < 0.37);
      c = pickCycle(a, function (x) { return short ? -x.strideLength : x.strideLength; });
      t = c && c.tStart; note = short ? 'shortest stride' : 'longest stride';
    } else if (/Double support|Stance phase/.test(P)) {
      c = pickCycle(a, function (x) { return x.stancePct; });
      t = c && c.tStart; note = 'longest stance / double-support phase';
    } else if (/Stance time asymmetry/.test(P)) {
      const meanSt = mean(cs.map(function (x) { return x.stanceTime; }));
      c = pickCycle(a, function (x) { return -Math.abs(x.stanceTime - meanSt); });
      t = c && c.tStart; side = c && c.side; note = c && c.stanceTime < meanSt ? 'shorter stance on this limb' : 'longer stance on this limb';
    } else if (/Swing time asymmetry/.test(P)) {
      const meanSw = mean(cs.map(function (x) { return x.swingTime; }));
      c = pickCycle(a, function (x) { return Math.abs(x.swingTime - meanSw); });
      t = c && c.toeOff; side = c && c.side; note = 'longest swing phase';
    } else if (/Knee ROM asymmetry/.test(P)) {
      side = K.knee.left.rom <= K.knee.right.rom ? 'left' : 'right';
      c = sideCycles(a, side)[Math.floor(sideCycles(a, side).length / 2)] || meanCycle;
      t = c && swingMid(c); side = side; note = 'side with smaller knee excursion';
    } else if (/Ankle ROM asymmetry/.test(P)) {
      side = K.ankle.left.rom <= K.ankle.right.rom ? 'left' : 'right';
      c = sideCycles(a, side)[Math.floor(sideCycles(a, side).length / 2)] || meanCycle;
      t = c && swingMid(c); side = side; note = 'side with smaller ankle excursion';
    } else if (/Knee|knee/.test(P)) {
      side = isLeftSide ? 'left' : isRightSide ? 'right' : (K.knee.left.rom <= K.knee.right.rom ? 'left' : 'right');
      const arr = sideCycles(a, side);
      c = arr[Math.floor(arr.length / 2)] || meanCycle;
      if (/swing-phase knee flexion/.test(P)) { t = c && swingMid(c); note = 'mid-swing, side with lower knee flexion'; }
      else if (/heel strike/.test(P)) { t = c && c.tStart; note = 'heel strike'; }
      else if (/hyperextension|flexion contracture/.test(P)) { t = c && (c.tStart + (c.toeOff - c.tStart) * 0.35); note = 'stance phase'; }
      else { t = c && c.tStart; note = 'heel strike'; }
    } else if (/Hip|hip/.test(P)) {
      side = isLeftSide ? 'left' : isRightSide ? 'right' : (K.hip.left.rom <= K.hip.right.rom ? 'left' : 'right');
      const arr = sideCycles(a, side);
      c = arr[Math.floor(arr.length / 2)] || meanCycle;
      if (/extension/.test(P)) { t = c && (c.toeOff - (c.toeOff - c.tStart) * 0.2); note = 'terminal stance'; }
      else if (/flexion/.test(P)) { t = c && (c.toeOff + (c.tEnd - c.toeOff) * 0.4); note = 'early swing (peak hip flexion)'; }
      else { t = c && c.tStart; note = 'heel strike'; }
    } else if (/Ankle|ankle|foot drop/.test(P)) {
      side = /\(left/.test(P) ? 'left' : isRightSide ? 'right' : (K.ankle.left.rom <= K.ankle.right.rom ? 'left' : 'right');
      const arr = sideCycles(a, side);
      c = arr[Math.floor(arr.length / 2)] || meanCycle;
      if (/swing/.test(P) || /foot drop/.test(P)) { t = c && swingMid(c); note = 'mid-swing'; }
      else if (/plantarflexion|toe-off/.test(P)) { t = c && c.toeOff; note = 'toe-off (push-off)'; }
      else if (/dorsiflexion/.test(P)) { t = c && (c.tStart + (c.toeOff - c.tStart) * 0.45); note = 'mid-stance'; }
      else { t = c && c.tStart; note = 'heel strike'; }
    } else if (/Trunk/.test(P)) {
      const lean = K.trunk.leanMean;
      c = pickCycle(a, function (x) { return lean > 10 ? x.strideTime : -x.strideTime; }) || meanCycle;
      t = within(c, 0.5); note = 'mid-cycle, trunk posture';
    } else if (/Shoulder tilt/.test(P)) {
      c = meanCycle; t = within(c, 0.5); note = 'mid-cycle, shoulder line';
    } else if (/pelvis oscillation/.test(P)) {
      c = meanCycle; t = within(c, 0.5); note = 'mid-cycle, vertical pelvis path';
    } else if (/Arm swing/.test(P)) {
      c = meanCycle; t = within(c, 0.5); note = 'mid-cycle, arm swing';
    } else if (/variability/.test(P)) {
      if (/Stride time/.test(P)) {
        const m = st.strideTime_s.mean;
        c = pickCycle(a, function (x) { return Math.abs(x.strideTime - m); });
        t = c && c.tStart; note = 'most deviant stride time';
      } else if (/Stride length/.test(P)) {
        const m = st.strideLength_m.mean;
        c = pickCycle(a, function (x) { return Math.abs(x.strideLength - m); });
        t = c && c.tStart; note = 'most deviant stride length';
      } else {
        const ss = st.speedSeries;
        if (ss && ss.t && ss.v) {
          const m = st.speed_mps; let idx = 0, ext = -1;
          ss.t.forEach(function (tt, i) { if (isNum(ss.v[i]) && Math.abs(ss.v[i] - m) > ext) { ext = Math.abs(ss.v[i] - m); idx = i; } });
          t = ss.t[idx]; note = 'most deviant speed point';
        }
        c = meanCycle;
      }
    }
    if (!isNum(t) && c) t = c.tStart;
    if (!isNum(t) && cs.length) t = cs[0].tStart;
    return timeInfo(a, t, c, side, note);
  }

  /* ============================== DEVIATIONS =============================== */
  function flagMetrics(a) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk, H = a.calibration.heightM || 1.70;
    const kL = K.knee.left, kR = K.knee.right, hL = K.hip.left, hR = K.hip.right, aL = K.ankle.left, aR = K.ankle.right;
    const m = {};
    function set(key, value, lo, hi, unit, ref) { m[key] = { value: value, lo: lo, hi: hi, unit: unit, ref: ref }; }
    set('Gait speed', st.speed_mps, 1.0, 1.6, 'm/s', '1.0–1.6 m/s');
    set('Stride length', st.strideLength_m.mean, 0.74 * H, 0.92 * H, 'm', '0.74–0.92 × height');
    set('Step length', st.stepLength_m.mean, 0.37 * H, 0.46 * H, 'm', '0.37–0.46 × height');
    set('Cadence', st.cadence_spm, 90, 125, 'steps/min', '90–125 steps/min');
    set('Double support', st.doubleSupportPct, 18, 26, '%', '18–26 %');
    set('Stance phase', mean([st.stancePct.left, st.stancePct.right]), 56, 64, '%', '56–64 %');
    set('Stride time', st.strideTime_s.mean, 0.85, 1.30, 's', '0.85–1.30 s');
    set('Knee range of motion', mean([kL.rom, kR.rom]), 48, 72, '°', '48–72°');
    set('Peak swing-phase knee flexion', mean([kL.peakSwing, kR.peakSwing]), 50, 72, '°', '50–72°');
    set('Knee flexion at heel strike', mean([kL.atHS, kR.atHS]), 0, 15, '°', '0–15°');
    set('Knee hyperextension (genu recurvatum)', mean([kL.min, kR.min]), -3, 10, '°', '≥ −3°');
    set('Knee extension (flexion contracture / crouch)', mean([kL.min, kR.min]), 0, 12, '°', 'knee reaches 0–10°');
    set('Hip range of motion', mean([hL.rom, hR.rom]), 30, 50, '°', '30–50°');
    set('Hip extension', mean([Math.abs(Math.min(0, hL.min)), Math.abs(Math.min(0, hR.min))]), 5, 20, '°', '5–20°');
    set('Peak hip flexion', mean([hL.max, hR.max]), 20, 40, '°', '20–40°');
    set('Ankle range of motion', mean([aL.rom, aR.rom]), 20, 38, '°', '20–38°');
    set('Peak ankle dorsiflexion', mean([aL.dorsiMax, aR.dorsiMax]), 5, 18, '°', '5–18°');
    set('Peak plantarflexion (push-off)', mean([aL.plantarMax, aR.plantarMax]), 8, 22, '°', '8–22°');
    set('Ankle position in swing (left foot drop)', aL.swingMin, 0, 25, '°', '≥ 0° in swing');
    set('Ankle position in swing (right foot drop)', aR.swingMin, 0, 25, '°', '≥ 0° in swing');
    set('Trunk forward lean', tr.leanMean, -3, 10, '°', '< 10°');
    set('Trunk backward lean', tr.leanMean, -4, 15, '°', '−3° to 10°');
    set('Shoulder tilt', tr.tiltMean, 0, 5, '°', '< 5°');
    set('Vertical pelvis oscillation', tr.oscillation_m, 0.02, 0.06, 'm', '2–6 cm');
    set('Arm swing asymmetry', tr.armAsymPct, 0, 25, '%', '< 25 %');
    set('Arm swing amplitude', mean([tr.armLeft_m, tr.armRight_m]), 0.15, 0.40, 'm', '15–40 cm');
    set('Stride length asymmetry (SSI)', sy.asymmetryPct, 0, 10, '%', '< 10 %');
    set('Step length asymmetry', sy.stepAsymPct, 0, 10, '%', '< 10 %');
    set('Stance time asymmetry', sy.stanceAsymPct, 0, 8, '%', '< 8 %');
    set('Swing time asymmetry', sy.swingAsymPct, 0, 12, '%', '< 12 %');
    set('Knee ROM asymmetry', isNum(sy.kneeRomRatio) ? Math.abs(1 - sy.kneeRomRatio) * 100 : NaN, 0, 15, '%', '< 15 %');
    set('Ankle ROM asymmetry', isNum(sy.ankleRomRatio) ? Math.abs(1 - sy.ankleRomRatio) * 100 : NaN, 0, 20, '%', '< 20 %');
    set('Stride time variability (CV)', va.strideTimeCV, 0, 4, '%', '< 4 %');
    set('Stride length variability (CV)', va.strideLengthCV, 0, 4.5, '%', '< 4.5 %');
    set('Walking speed variability (CV)', va.speedCV, 0, 12, '%', '< 12 %');
    return m;
  }

  function percentBeyond(value, lo, hi, unit) {
    if (!isNum(value)) return { pct: NaN, dir: '' };
    const isDeg = unit === '°';
    if (value < lo) {
      const base = Math.max(Math.abs(lo), isDeg ? 5 : Math.abs(lo) * 0.5 || 1);
      return { pct: -((lo - value) / base) * 100, dir: 'low' };
    }
    if (value > hi) {
      const base = Math.max(Math.abs(hi), isDeg ? 5 : Math.abs(hi) * 0.5 || 1);
      return { pct: ((value - hi) / base) * 100, dir: 'high' };
    }
    return { pct: 0, dir: 'within' };
  }

  function deviations(a) {
    const flags = (a.clinical && a.clinical.flags) || [];
    const metrics = flagMetrics(a);
    const order = { severe: 0, moderate: 1, mild: 2, info: 3 };
    const sorted = flags.slice().sort(function (x, y) { return order[x.severity] - order[y.severity]; });
    return sorted.map(function (fl, i) {
      const mt = metrics[fl.parameter];
      const loc = locate(a, fl.category, fl.parameter);
      let pb = { pct: NaN, dir: '' };
      if (mt && isNum(mt.value)) pb = percentBeyond(mt.value, mt.lo, mt.hi, mt.unit);
      const reason = fl.significance || '';
      return {
        no: 'F' + String(i + 1).padStart(2, '0'),
        severity: fl.severity,
        category: fl.category,
        parameter: fl.parameter,
        observed: fl.observed,
        expected: fl.expected,
        advice: fl.advice || '',
        significance: fl.significance || '',
        value: mt ? mt.value : NaN,
        unit: mt ? mt.unit : '',
        refLo: mt ? mt.lo : NaN,
        refHi: mt ? mt.hi : NaN,
        refText: mt ? mt.ref : fl.expected,
        percentChange: pb.pct,
        direction: pb.dir,
        percentText: isNum(pb.pct) ? (pb.pct > 0 ? '+' : '') + pb.pct.toFixed(1) + ' %' : '—',
        time: loc.t,
        frame: loc.frame,
        cycle: loc.cycle,
        side: loc.side,
        timeNote: loc.note,
        reason: reason
      };
    });
  }

  /* ========================== CONDITION RULE ENGINE ========================= */
  function evidenceLine(text, t) { return { text: text, time: isNum(t) ? Math.round(t * 100) / 100 : null }; }

  function buildConditions(a, devs) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk, cal = a.calibration, H = cal.heightM || 1.70;
    const kL = K.knee.left, kR = K.knee.right, hL = K.hip.left, hR = K.hip.right, aL = K.ankle.left, aR = K.ankle.right;
    const kneeRomM = mean([kL.rom, kR.rom]), kneeSwingM = mean([kL.peakSwing, kR.peakSwing]), kneeHSM = mean([kL.atHS, kR.atHS]), kneeMinM = mean([kL.min, kR.min]);
    const hipRomM = mean([hL.rom, hR.rom]), hipExtM = mean([hL.min, hR.min]), hipFlexM = mean([hL.max, hR.max]);
    const ankleRomM = mean([aL.rom, aR.rom]), dorsiM = mean([aL.dorsiMax, aR.dorsiMax]), plantarM = mean([aL.plantarMax, aR.plantarMax]);
    const ankleReliable = !(isNum(ankleRomM) && ankleRomM > 55);
    const qa = a.quality || {};
    const speed = st.speed_mps, cad = st.cadence_spm, strideM = st.strideLength_m.mean, asym = sy.asymmetryPct;
    const armAbsM = mean([tr.armLeft_m, tr.armRight_m]);
    const imps = ((a.clinical && a.clinical.impressions) || []).map(function (p) { return p.id; });
    const hasP = function (id) { return imps.indexOf(id) >= 0; };
    const patScore = function (id) { const p = ((a.clinical && a.clinical.impressions) || []).find(function (x) { return x.id === id; }); return p ? clamp((p.confidence - 40) / 10, 0, 5) : 0; };
    const age = parseFloat(a.patient && a.patient.age) || 0;
    const devBy = {}; (devs || []).forEach(function (d) { devBy[d.parameter] = d; });
    function evFor(param) {
      const d = devBy[param];
      if (d) return evidenceLine(param + ' ' + d.observed + ' (' + d.expected + ')' + (isNum(d.time) ? ' at t = ' + ts(d.time) : ''), d.time);
      return null;
    }
    function pushEvidence(list, param, text) {
      const d = devBy[param];
      if (d) list.push(evidenceLine((text || param) + ': ' + d.observed + ' (ref ' + d.expected + ')' + (d.cycle ? ' · cycle ' + d.cycle : '') + (d.side ? ' · ' + d.side : ''), d.time));
      else if (text) list.push(evidenceLine(text, null));
    }
    function addList(list, params) { params.forEach(function (p) { pushEvidence(list, p); }); }

    const rules = [];
    function rule(group, id, condition, score, evidence, reason, action, question) {
      if (score > 0) rules.push({ group: group, id: id, condition: condition, score: score, evidence: evidence.filter(Boolean), reason: reason, action: action, question: question || '' });
    }

    /* ---------------- current / potential conditions ---------------- */
    let ev, sc;
    ev = []; sc = 0;
    if (hasP('antalgic')) { sc += patScore('antalgic') + 1.5; ev.push(evidenceLine('Antalgic gait pattern recognized (leading/visible impression)', devs.length ? devs[0].time : null)); }
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8) { sc += sy.stanceAsymPct > 20 ? 2.2 : 1.2; pushEvidence(ev, 'Stance time asymmetry'); }
    if (isNum(sy.stepAsymPct) && sy.stepAsymPct > 10) { sc += 1.0; pushEvidence(ev, 'Step length asymmetry'); }
    rule('current', 'limb-pain', 'Lower-limb pain / antalgic weight-bearing syndrome (hip, knee, ankle or foot pain)', sc, ev,
      'Stance time is shorter on one limb with a shorter step on the opposite side. This is the typical protective strategy used to avoid loading a painful or unstable joint.',
      'Identify the painful limb, review pain scores and imaging, refer for orthopaedic or rheumatology review if pain is persistent, and progress graded weight-bearing.', '');

    ev = []; sc = 0;
    if (isNum(kneeMinM) && kneeMinM < -4.5) { sc += kneeMinM < -8 ? 2.4 : 1.5; pushEvidence(ev, 'Knee hyperextension (genu recurvatum)'); }
    if (isNum(kneeRomM) && kneeRomM < 48) { sc += kneeRomM < 38 ? 1.8 : 1.0; pushEvidence(ev, 'Knee range of motion'); }
    if (isNum(kneeHSM) && kneeHSM > 15) { sc += 0.8; pushEvidence(ev, 'Knee flexion at heel strike'); }
    if (isNum(sy.kneeRomRatio) && Math.abs(1 - sy.kneeRomRatio) > 0.15) { sc += 0.8; pushEvidence(ev, 'Knee ROM asymmetry'); }
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 10) { sc += 0.6; pushEvidence(ev, 'Stance time asymmetry'); }
    if (age >= 45) { sc += 0.5; ev.push(evidenceLine('Age ' + age + ' years (degenerative joint change more likely)', null)); }
    rule('current', 'knee-oa', 'Knee osteoarthritis or patellofemoral overload (present or developing)', sc, ev,
      'Altered knee excursion, hyperextension or excess flexion at contact changes load sharing across the knee joint. Over time this accelerates cartilage wear, especially with asymmetric weight-bearing.',
      'Orthopaedic knee examination; weight-bearing knee X-ray if pain or stiffness; quadriceps strengthening, knee control retraining and load management.', 'Knee pain, swelling, morning stiffness, crepitus or previous knee injury?');

    ev = []; sc = 0;
    if (isNum(hipRomM) && hipRomM < 30) { sc += hipRomM < 22 ? 2.2 : 1.4; pushEvidence(ev, 'Hip range of motion'); }
    if (isNum(hipExtM) && hipExtM > -4) { sc += 1.4; pushEvidence(ev, 'Hip extension'); }
    if (isNum(hipFlexM) && hipFlexM > 45) { sc += 0.6; pushEvidence(ev, 'Peak hip flexion'); }
    if (isNum(asym) && asym > 10) { sc += 0.6; pushEvidence(ev, 'Stride length asymmetry (SSI)'); }
    rule('current', 'hip-oa', 'Hip osteoarthritis or hip joint stiffness', sc, ev,
      'Reduced hip excursion and limited terminal-stance hip extension shorten the stride and increase load on the hip joint and lumbar spine.',
      'Hip examination and imaging if indicated; hip mobility, gluteal strengthening and stride-length retraining.', 'Hip or groin pain, stiffness, or previous hip injury/surgery?');

    ev = []; sc = 0;
    if (isNum(tr.leanMean) && tr.leanMean > 10) { sc += 1.8; pushEvidence(ev, 'Trunk forward lean'); }
    if (isNum(tr.leanMean) && tr.leanMean < -4) { sc += 1.0; pushEvidence(ev, 'Trunk backward lean'); }
    if (isNum(hipExtM) && hipExtM > -4) { sc += 1.0; pushEvidence(ev, 'Hip extension'); }
    if (isNum(asym) && asym > 10) { sc += 0.8; pushEvidence(ev, 'Stride length asymmetry (SSI)'); }
    if (isNum(tr.oscillation_m) && tr.oscillation_m > 0.065) { sc += 0.6; pushEvidence(ev, 'Vertical pelvis oscillation'); }
    rule('current', 'lumbar', 'Lumbar spine dysfunction / degenerative low-back strain', sc, ev,
      'A stooped or backward trunk lean with limited hip extension shifts the centre of mass and increases the moment arm on the lumbar spine. Asymmetric loading adds rotational stress.',
      'Lumbar spine examination; core and hip extensor strengthening, hip flexor stretching and posture re-education.', 'Low-back pain, sciatica, previous back injury or prolonged sitting?');

    ev = []; sc = 0;
    if (hasP('footDrop')) { sc += 2.6; ev.push(evidenceLine('Foot-drop pattern recognized in swing phase', null)); }
    [['left', aL], ['right', aR]].forEach(function (q) {
      if (ankleReliable && isNum(q[1].swingMin) && q[1].swingMin < -5) {
        sc += q[1].swingMin < -12 ? 1.6 : 0.8;
        const loc = locate(a, 'Kinematics', 'Ankle position in swing (' + q[0] + ' foot drop)');
        ev.push(evidenceLine(q[0] + ' ankle ' + fmt(q[1].swingMin, 1) + '° in swing (plantarflexed)' + (loc.cycle ? ' · cycle ' + loc.cycle : ''), loc.t));
      }
    });
    if (ankleReliable && isNum(dorsiM) && dorsiM < 5) { sc += 0.8; pushEvidence(ev, 'Peak ankle dorsiflexion'); }
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 6) { sc += 0.6; pushEvidence(ev, 'Stride time variability (CV)'); }
    rule('current', 'neuropathy', 'Peripheral neuropathy / dorsiflexor weakness (foot drop)', sc, ev,
      'The foot stays pointed down during swing, which reduces toe clearance and increases tripping. Common causes are common peroneal nerve compression, L5 radiculopathy or diabetic peripheral neuropathy.',
      'Test ankle dorsiflexor power, sensation and nerve conduction if indicated; consider functional electrical stimulation or an ankle-foot orthosis (AFO).', 'Diabetes, numbness or tingling in the feet, previous leg or nerve injury?');

    ev = []; sc = 0;
    if (hasP('parkinsonian')) { sc += patScore('parkinsonian') + 1.6; ev.push(evidenceLine('Parkinsonian pattern recognized (short strides, stooped posture, reduced arm swing)', null)); }
    if (isNum(armAbsM) && armAbsM < 0.10) { sc += 1.0; pushEvidence(ev, 'Arm swing amplitude'); }
    if (isNum(tr.leanMean) && tr.leanMean > 12) { sc += 0.6; pushEvidence(ev, 'Trunk forward lean'); }
    if (isNum(cad) && cad > 125 && isNum(strideM) && strideM / H < 0.80) { sc += 0.8; ev.push(evidenceLine('Rapid short-stepping rhythm (' + fmt(cad, 0) + ' steps/min)', null)); }
    rule('current', 'parkinson', 'Parkinsonian / basal-ganglia movement disorder (to be confirmed)', sc, ev,
      'Short strides, reduced arm swing, stooped posture and reduced joint excursion with a rapid or irregular rhythm are typical of basal-ganglia dysfunction.',
      'Neurological examination; if features are new or progressive, refer to neurology and start cueing-based gait and balance training.', 'Tremor, slowness, rigidity, small handwriting or difficulty turning?');

    ev = []; sc = 0;
    if (hasP('hemiparetic')) { sc += patScore('hemiparetic') + 1.6; ev.push(evidenceLine('Hemiparetic / asymmetric pattern recognized', null)); }
    if (isNum(asym) && asym > 15) { sc += 1.2; pushEvidence(ev, 'Stride length asymmetry (SSI)'); }
    if (isNum(tr.armAsymPct) && tr.armAsymPct > 30) { sc += 0.8; pushEvidence(ev, 'Arm swing asymmetry'); }
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 12) { sc += 0.6; pushEvidence(ev, 'Stance time asymmetry'); }
    /* v2.0 cross-check: do not flag post-stroke hemiparesis when bilateral knee and ankle
       ROM symmetry are both high (> 90/100) and arm swing is symmetric. */
    const romSymBilateral = isNum(sy.kneeRomSI) && isNum(sy.ankleRomSI) && sy.kneeRomSI > 90 && sy.ankleRomSI > 90;
    const armAsymMarked = isNum(tr.armAsymPct) && tr.armAsymPct > 25;
    if (romSymBilateral && !armAsymMarked) sc *= 0.3;
    rule('current', 'stroke', 'Unilateral neurological deficit / post-stroke hemiparesis (to be confirmed)', sc, ev,
      'Marked side-to-side difference in stride, stance and arm swing suggests reduced motor control on one side. Stroke is the most common cause, but any unilateral brain or spinal lesion can produce this pattern.',
      'Neurological assessment; neuro-rehabilitation review with symmetry-focused gait training.', 'Weakness or numbness on one side, speech difficulty, or previous stroke/TIA?');

    ev = []; sc = 0;
    if (hasP('ataxic')) { sc += patScore('ataxic') + 1.6; ev.push(evidenceLine('Ataxic / variable pattern recognized', null)); }
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 6) { sc += 1.0; pushEvidence(ev, 'Stride time variability (CV)'); }
    if (isNum(va.strideLengthCV) && va.strideLengthCV > 7) { sc += 0.8; pushEvidence(ev, 'Stride length variability (CV)'); }
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > 28) { sc += 0.5; pushEvidence(ev, 'Double support'); }
    rule('current', 'balance', 'Balance / coordination disorder (cerebellar, vestibular or sensory ataxia)', sc, ev,
      'High stride-to-stride variability in timing and step placement reflects impaired locomotor control and is strongly linked to falls.',
      'Comprehensive balance and neurological assessment; falls-prevention programme.', 'Dizziness, unsteadiness, alcohol use, head injury or neurological history?');

    ev = []; sc = 0;
    if (ankleReliable && isNum(dorsiM) && dorsiM < 5) { sc += 1.6; pushEvidence(ev, 'Peak ankle dorsiflexion'); }
    if (ankleReliable && isNum(plantarM) && plantarM < 8) { sc += 1.2; pushEvidence(ev, 'Peak plantarflexion (push-off)'); }
    if (ankleReliable && isNum(ankleRomM) && ankleRomM < 20) { sc += 1.0; pushEvidence(ev, 'Ankle range of motion'); }
    if (ankleReliable && isNum(ankleRomM) && ankleRomM >= 20) {
      const loc = locate(a, 'Kinematics', 'Peak ankle dorsiflexion');
      ev.push(evidenceLine('Calf–ankle complex load is increased during push-off (peak plantarflexion ' + fmt(plantarM, 1) + '°' + (loc.cycle ? ' · cycle ' + loc.cycle : '') + ')', loc.t));
      sc += isNum(plantarM) && plantarM > 22 ? 1.0 : 0;
    }
    rule('current', 'calf', 'Calf tightness / Achilles tendinopathy or plantar heel pain (plantar fasciitis)', sc, ev,
      'Limited dorsiflexion or weak push-off increases load on the Achilles tendon and plantar fascia during terminal stance.',
      'Calf and plantar fascia examination; calf stretching, ankle mobility and progressive plantarflexor strengthening.', 'Heel pain in the morning, calf tightness or Achilles pain?');

    ev = []; sc = 0;
    if (isNum(kneeMinM) && kneeMinM < -4.5 && isNum(kneeSwingM) && kneeSwingM < 50) { sc += 1.8; pushEvidence(ev, 'Knee hyperextension (genu recurvatum)'); pushEvidence(ev, 'Peak swing-phase knee flexion'); }
    if (hasP('crouch')) { sc += patScore('crouch') + 1.0; ev.push(evidenceLine('Crouch / flexed-knee pattern recognized', null)); }
    if (isNum(kneeSwingM) && kneeSwingM < 48) { sc += 1.0; pushEvidence(ev, 'Peak swing-phase knee flexion'); }
    if (isNum(tr.oscillation_m) && tr.oscillation_m > 0.07) { sc += 0.6; pushEvidence(ev, 'Vertical pelvis oscillation'); }
    rule('current', 'quad', 'Quadriceps weakness / poor eccentric knee control', sc, ev,
      'The knee either locks into hyperextension or stays flexed because the quadriceps cannot control loading and stance. Both patterns increase joint stress and energy cost.',
      'Quadriceps strength testing and progressive eccentric loading; avoid locked-knee stance; gait retraining.', 'Difficulty rising from a chair, knee giving way, or knee weakness?');

    ev = []; sc = 0;
    if (isNum(speed) && speed < 1.0) { sc += speed < 0.7 ? 2.2 : 1.4; pushEvidence(ev, 'Gait speed'); }
    if (isNum(strideM) && strideM / H < 0.74) { sc += 1.0; pushEvidence(ev, 'Stride length'); }
    if (isNum(cad) && cad < 90) { sc += 0.6; pushEvidence(ev, 'Cadence'); }
    if (isNum(armAbsM) && armAbsM < 0.12) { sc += 0.4; pushEvidence(ev, 'Arm swing amplitude'); }
    if (age >= 65) { sc += 0.6; ev.push(evidenceLine('Age ' + age + ' years', null)); }
    rule('current', 'frailty', 'Sarcopenia / physical frailty / deconditioning', sc, ev,
      'Slow walking speed with a short stride is a marker of reduced muscle strength and endurance, and predicts loss of independence and falls.',
      'Strength and endurance programme (resistance + aerobic + balance); nutrition review; repeat gait speed after 6–8 weeks.', 'Recent weight loss, tiredness, falls or reduced daily activity?');

    ev = []; sc = 0;
    const umn = [hasP('stiffKnee'), hasP('footDrop'), hasP('crouch'), hasP('hemiparetic') && isNum(speed) && speed < 0.9, isNum(hipFlexM) && hipFlexM > 45].filter(Boolean).length;
    if (umn >= 2) { sc += umn * 1.1; ev.push(evidenceLine(umn + ' upper-motor-neuron gait signs present (stiff knee, foot drop, crouch, reduced speed or hip hiking)', null)); }
    if (hasP('stiffKnee')) { sc += 0.6; pushEvidence(ev, 'Peak swing-phase knee flexion'); }
    rule('current', 'umn', 'Upper motor neuron pattern (spasticity — e.g. cerebral palsy, multiple sclerosis, spinal cord)', sc, ev,
      'Several features together — stiff knee, foot drop, crouch or reduced hip/knee excursion — point to spastic or upper-motor-neuron involvement.',
      'Neurological/physiotherapy assessment for spasticity, contracture and orthotic needs.', 'Known cerebral palsy, multiple sclerosis, spinal cord injury or spasticity?');

    /* ---------------- possible underlying causes (shorter list) ---------------- */
    ev = []; sc = 0;
    if (hasP('footDrop') && isNum(asym) && asym > 10) { sc += 2.0; ev.push(evidenceLine('Unilateral foot drop with asymmetric gait', null)); }
    if (isLeftSideOnly(aL, aR) && isNum(aL.swingMin) && aL.swingMin < -8) { sc += 1.2; ev.push(evidenceLine('Left ankle plantarflexed in swing (' + fmt(aL.swingMin, 1) + '°)', null)); }
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 5) { sc += 0.5; }
    rule('underlying', 'radiculopathy', 'Lumbar radiculopathy (L5 nerve root) or sciatic nerve involvement', sc, ev,
      'A unilateral foot drop with reduced hip/knee control can come from L5 nerve root compression in the lumbar spine.',
      'Lumbar spine examination, straight-leg raise test and imaging if indicated; neurology/orthopaedic referral.', 'Leg pain radiating from the back, numbness on the top of the foot?');

    ev = []; sc = 0;
    if (isNum(kneeRomM) && kneeRomM < 48 && (isNum(sy.kneeRomRatio) && Math.abs(1 - sy.kneeRomRatio) > 0.15)) { sc += 1.8; pushEvidence(ev, 'Knee range of motion'); }
    if (isNum(kneeMinM) && kneeMinM < -6) { sc += 1.2; pushEvidence(ev, 'Knee hyperextension (genu recurvatum)'); }
    rule('underlying', 'knee-history', 'Old knee injury or knee surgery (meniscus, ACL, fracture or replacement)', sc, ev,
      'One knee moves less and has an altered end-range; this is frequent after previous knee injury or surgery.',
      'Review knee history and previous imaging; targeted knee mobility and strength programme.', 'Previous knee injury, arthroscopy or knee replacement?');

    ev = []; sc = 0;
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 15 && isNum(sy.swingAsymPct) && sy.swingAsymPct > 15) { sc += 1.6; ev.push(evidenceLine('Both stance and swing timing are asymmetric', locate(a, 'Symmetry', 'Stance time asymmetry').t)); }
    if (isNum(asym) && asym > 15 && isNum(tr.tiltMean) && tr.tiltMean > 5) { sc += 1.2; pushEvidence(ev, 'Shoulder tilt'); }
    rule('underlying', 'leg-length', 'Leg-length difference or pelvic/hip asymmetry', sc, ev,
      'Consistent difference in stance/swing timing with a tilted shoulder line can come from a real or functional leg-length difference.',
      'Measure true and apparent leg length; hip/pelvis assessment; consider shoe raise if confirmed.', 'Known leg-length difference, scoliosis or pelvic problem?');

    /* ---------------- future risks if pattern maintained ---------------- */
    function future(id, condition, score, evidence, reason, timeframe, prevention) {
      if (score > 0) rules.push({ group: 'future', id: id, condition: condition, score: score, evidence: evidence.filter(Boolean), reason: reason, timeframe: timeframe, action: prevention, question: '' });
    }
    ev = []; sc = 0;
    if (isNum(asym) && asym > 10) { sc += asym > 20 ? 2.2 : 1.2; pushEvidence(ev, 'Stride length asymmetry (SSI)'); }
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8) { sc += 1.4; pushEvidence(ev, 'Stance time asymmetry'); }
    if (isNum(sy.kneeRomRatio) && Math.abs(1 - sy.kneeRomRatio) > 0.15) { sc += 0.6; pushEvidence(ev, 'Knee ROM asymmetry'); }
    future('f-oa-contra', 'Osteoarthritis of the opposite (overloaded) knee or hip', sc, ev,
      'The limb that bears load longer and takes the longer step absorbs more cumulative force. Over years this raises the risk of cartilage wear and pain on that side.',
      '6–24 months if asymmetry persists', 'Correct the asymmetry now (strengthening of the limiting limb, step-length training, pain control).');

    ev = []; sc = 0;
    const fr = a.clinical && a.clinical.classification ? a.clinical.classification.fallRisk : 'Low';
    if (fr === 'High') sc += 2.6; else if (fr === 'Moderate') sc += 1.6;
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 4) { sc += 0.8; pushEvidence(ev, 'Stride time variability (CV)'); }
    if (isNum(speed) && speed < 0.9) { sc += 0.8; pushEvidence(ev, 'Gait speed'); }
    if (isNum(kneeSwingM) && kneeSwingM < 48) { sc += 0.6; pushEvidence(ev, 'Peak swing-phase knee flexion'); }
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > 27) { sc += 0.6; pushEvidence(ev, 'Double support'); }
    future('f-fall', 'Falls, fall-related fractures and loss of confidence', sc, ev,
      'Fall risk is ' + String(fr).toLowerCase() + '. Slow, variable or poorly clearing gait reduces the ability to recover from a stumble.',
      'Short term (weeks to months)', 'Balance and strength programme, home hazard review, vision and medication review, review of walking aids.');

    ev = []; sc = 0;
    if (isNum(hipRomM) && hipRomM < 30) { sc += 1.4; pushEvidence(ev, 'Hip range of motion'); }
    if (isNum(kneeRomM) && kneeRomM < 48) { sc += 1.2; pushEvidence(ev, 'Knee range of motion'); }
    if (ankleReliable && isNum(ankleRomM) && ankleRomM < 20) { sc += 1.0; pushEvidence(ev, 'Ankle range of motion'); }
    if (isNum(hipExtM) && hipExtM > -4) { sc += 0.8; pushEvidence(ev, 'Hip extension'); }
    future('f-contracture', 'Soft-tissue tightness and fixed joint contracture', sc, ev,
      'Joints that are not moved through their full range during daily walking gradually lose range. Limited hip extension and ankle dorsiflexion tighten first.',
      '3–12 months', 'Daily stretching and full-range mobility work; physiotherapy review of joint range.');

    ev = []; sc = 0;
    if (isNum(tr.leanMean) && (tr.leanMean > 10 || tr.leanMean < -4)) { sc += tr.leanMean > 15 ? 2.0 : 1.2; pushEvidence(ev, tr.leanMean > 0 ? 'Trunk forward lean' : 'Trunk backward lean'); }
    if (isNum(hipExtM) && hipExtM > -4) { sc += 1.0; pushEvidence(ev, 'Hip extension'); }
    if (isNum(asym) && asym > 10) { sc += 0.8; pushEvidence(ev, 'Stride length asymmetry (SSI)'); }
    future('f-back', 'Chronic low-back pain and lumbar degeneration', sc, ev,
      'A sustained trunk lean and asymmetric loading increase compressive and shear load on the lumbar discs and facet joints.',
      '6–24 months', 'Posture re-education, hip flexor stretching, gluteal and trunk extensor strengthening.');

    ev = []; sc = 0;
    if (ankleReliable && isNum(dorsiM) && dorsiM < 5) { sc += 1.6; pushEvidence(ev, 'Peak ankle dorsiflexion'); }
    if (ankleReliable && isNum(plantarM) && plantarM < 8) { sc += 1.2; pushEvidence(ev, 'Peak plantarflexion (push-off)'); }
    future('f-calf', 'Achilles tendinopathy and plantar heel pain (plantar fasciitis)', sc, ev,
      'A stiff calf–ankle complex concentrates load on the Achilles tendon and plantar fascia at every step.',
      '3–12 months', 'Calf stretching, progressive heel-raise strengthening and footwear review.');

    ev = []; sc = 0;
    if (isNum(speed) && speed < 0.9) { sc += 1.6; pushEvidence(ev, 'Gait speed'); }
    if (isNum(strideM) && strideM / H < 0.70) { sc += 1.0; pushEvidence(ev, 'Stride length'); }
    if (isNum(cad) && cad < 85) { sc += 0.8; pushEvidence(ev, 'Cadence'); }
    future('f-decline', 'Sarcopenia, functional decline and loss of independence', sc, ev,
      'Walking speed below 0.8–0.9 m/s is a recognised threshold for frailty, hospitalisation and loss of independence in older adults.',
      '1–3 years if inactivity continues', 'Supervised resistance, aerobic and balance training; protein and vitamin D review.');

    ev = []; sc = 0;
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 5) { sc += 1.2; pushEvidence(ev, 'Stride time variability (CV)'); }
    if (isNum(va.strideLengthCV) && va.strideLengthCV > 6) { sc += 0.8; pushEvidence(ev, 'Stride length variability (CV)'); }
    if (isNum(sy.stepAsymPct) && sy.stepAsymPct > 12) { sc += 0.8; pushEvidence(ev, 'Step length asymmetry'); }
    future('f-overuse', 'Muscle strain and overuse soft-tissue injury (calf, hamstring, hip flexor)', sc, ev,
      'Sudden step-length or timing changes create irregular eccentric loads on the leg muscles.',
      'Weeks to months', 'Gait consistency and cueing training; progressive strengthening.');

    /* ---------------- possible previous conditions ---------------- */
    function prior(id, condition, score, evidence, question, note) {
      if (score > 0) rules.push({ group: 'prior', id: id, condition: condition, score: score, evidence: evidence.filter(Boolean), question: question, reason: note, action: 'Confirm from medical history and old records.' });
    }
    ev = []; sc = 0;
    if (hasP('hemiparetic')) { sc += 2.0; ev.push(evidenceLine('Hemiparetic pattern on this recording', null)); }
    if (isNum(asym) && asym > 15) { sc += 1.0; pushEvidence(ev, 'Stride length asymmetry (SSI)'); }
    if (isNum(tr.armAsymPct) && tr.armAsymPct > 30) { sc += 0.8; pushEvidence(ev, 'Arm swing asymmetry'); }
    prior('p-stroke', 'Previous stroke, TIA or other brain injury', sc, ev, 'Any previous stroke, transient weakness, or head injury?',
      'Unilateral limb and arm-swing difference can persist for years after a stroke.');

    ev = []; sc = 0;
    if (isNum(sy.kneeRomRatio) && Math.abs(1 - sy.kneeRomRatio) > 0.15) { sc += 1.2; pushEvidence(ev, 'Knee ROM asymmetry'); }
    if (isNum(kneeMinM) && kneeMinM < -5) { sc += 1.0; pushEvidence(ev, 'Knee hyperextension (genu recurvatum)'); }
    if (isNum(kneeRomM) && kneeRomM < 48) { sc += 0.8; pushEvidence(ev, 'Knee range of motion'); }
    prior('p-knee', 'Previous knee injury or knee surgery', sc, ev, 'Any past meniscus/ACL injury, fracture or knee operation?',
      'Old knee trauma commonly leaves a smaller knee arc and altered end-range.');

    ev = []; sc = 0;
    if (isNum(hipRomM) && hipRomM < 30) { sc += 1.2; pushEvidence(ev, 'Hip range of motion'); }
    if (isNum(hipExtM) && hipExtM > -4) { sc += 0.8; pushEvidence(ev, 'Hip extension'); }
    prior('p-hip', 'Previous hip injury, surgery or hip disease', sc, ev, 'Any hip pain, childhood hip problem or hip surgery?',
      'Reduced hip excursion can persist after old hip problems.');

    ev = []; sc = 0;
    if (ankleReliable && isNum(sy.ankleRomRatio) && Math.abs(1 - sy.ankleRomRatio) > 0.20) { sc += 1.2; pushEvidence(ev, 'Ankle ROM asymmetry'); }
    if (hasP('footDrop') || (ankleReliable && isFamilyDrop(aL, aR))) { sc += 1.4; if (!ev.length) ev.push(evidenceLine('Plantarflexed foot in swing (foot drop)', null)); }
    if (ankleReliable && isNum(ankleRomM) && ankleRomM < 20) { sc += 0.8; pushEvidence(ev, 'Ankle range of motion'); }
    prior('p-ankle', 'Previous ankle sprain, fracture or Achilles injury', sc, ev, 'Any previous ankle sprain, fracture, surgery or Achilles rupture?',
      'Ankle stiffness after old injury changes push-off and foot clearance.');

    ev = []; sc = 0;
    if (fr !== 'Low') { sc += 1.2; ev.push(evidenceLine('Fall risk rated ' + fr.toLowerCase() + ' on this analysis', null)); }
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 5) { sc += 0.8; pushEvidence(ev, 'Stride time variability (CV)'); }
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > 28) { sc += 0.6; pushEvidence(ev, 'Double support'); }
    prior('p-falls', 'Previous falls or previous balance problem', sc, ev, 'Any fall in the last 12 months, or fear of falling?',
      'A cautious, slow, wide-based pattern often follows a previous fall.');

    ev = []; sc = 0;
    if (hasP('footDrop')) { sc += 1.2; ev.push(evidenceLine('Foot-drop features', null)); }
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 5) { sc += 0.6; pushEvidence(ev, 'Stride time variability (CV)'); }
    if (age >= 55) { sc += 0.4; ev.push(evidenceLine('Age ' + age + ' years', null)); }
    prior('p-diabetes', 'Diabetes mellitus with peripheral neuropathy', sc, ev, 'Diabetes, numb feet or poor sensation in the feet?',
      'Diabetic neuropathy causes foot drop, reduced push-off and high gait variability.');

    ev = []; sc = 0;
    if (hasP('parkinsonian')) { sc += 1.8; ev.push(evidenceLine('Parkinsonian gait features', null)); }
    if (isNum(armAbsM) && armAbsM < 0.10) { sc += 0.8; pushEvidence(ev, 'Arm swing amplitude'); }
    prior('p-parkinson', 'Existing Parkinson disease or other movement disorder', sc, ev, 'Known Parkinson disease, essential tremor or other movement disorder?',
      'The short-stride, reduced-arm-swing pattern suggests basal-ganglia involvement.');

    ev = []; sc = 0;
    if (isNum(tr.leanMean) && (tr.leanMean > 10 || tr.leanMean < -4)) { sc += 1.0; ev.push(evidenceLine('Altered trunk posture (' + fmt(tr.leanMean, 1) + '°)', null)); }
    if (isNum(hipExtM) && hipExtM > -4) { sc += 0.8; pushEvidence(ev, 'Hip extension'); }
    prior('p-back', 'Chronic low-back pain or sciatica', sc, ev, 'Long-standing back pain, sciatica or previous spinal problem?',
      'Back problems restrict hip extension and trunk posture during walking.');

    ev = []; sc = 0;
    if (isNum(speed) && speed < 0.9) { sc += 1.0; pushEvidence(ev, 'Gait speed'); }
    if (isNum(strideM) && strideM / H < 0.70) { sc += 0.8; pushEvidence(ev, 'Stride length'); }
    if (age >= 65) { sc += 0.6; ev.push(evidenceLine('Age ' + age + ' years', null)); }
    prior('p-frailty', 'Age-related decline or previous prolonged illness / hospital stay', sc, ev, 'Recent illness, hospital admission, surgery or bed rest?',
      'Deconditioning after illness or surgery reduces speed and stride length.');

    /* v2.0 bounded probability mapping (saturating exponential curve) with a screening-quality
       dampener: suboptimal perspective/motion pulls every non-history probability toward low confidence. */
    const suboptimal = /Suboptimal/i.test(qa.screeningQuality || '');
    return rules.map(function (r) {
      let prob;
      if (r.group === 'future') prob = 8 + 72 * (1 - Math.exp(-r.score / 4.5));
      else if (r.group === 'underlying') prob = 8 + 76 * (1 - Math.exp(-r.score / 4.5));
      else if (r.group === 'prior') prob = 10 + 72 * (1 - Math.exp(-r.score / 4.5));
      else prob = 10 + 78 * (1 - Math.exp(-r.score / 4.8));
      if (r.group === 'current' && a.clinical && a.clinical.classification && a.clinical.classification.isNormal) prob -= 8;
      if (suboptimal && r.group !== 'prior') prob = 15 + Math.max(0, prob - 15) * 0.65;
      const cap = r.group === 'future' ? 80 : 88;
      prob = pctInt(clamp(prob, 0, cap));
      return {
        group: r.group, id: r.id, condition: r.condition, probability: prob, score: Math.round(r.score * 10) / 10,
        evidence: r.evidence, reason: r.reason, action: r.action, timeframe: r.timeframe || '', question: r.question || ''
      };
    }).filter(function (r) { return r.probability >= 20; });
  }

  function isLeftSideOnly(aL, aR) { return isNum(aL.swingMin) && isNum(aR.swingMin) && aL.swingMin < aR.swingMin - 4; }
  function isFamilyDrop(aL, aR) { return (isNum(aL.swingMin) && aL.swingMin < -5) || (isNum(aR.swingMin) && aR.swingMin < -5); }

  /* ============================== BIOMECHANICS ============================= */
  function biomechanics(a) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk, H = a.calibration.heightM || 1.7;
    const kL = K.knee.left, kR = K.knee.right, hL = K.hip.left, hR = K.hip.right, aL = K.ankle.left, aR = K.ankle.right;
    const kneeRomM = mean([kL.rom, kR.rom]), kneeSwingM = mean([kL.peakSwing, kR.peakSwing]), kneeMinM = mean([kL.min, kR.min]);
    const hipExtM = mean([hL.min, hR.min]), hipRomM = mean([hL.rom, hR.rom]);
    const ankleRomM = mean([aL.rom, aR.rom]), dorsiM = mean([aL.dorsiMax, aR.dorsiMax]), plantarM = mean([aL.plantarMax, aR.plantarMax]);
    const rows = [];
    function row(system, measure, observed, reference, status, interpretation) {
      rows.push({ system: system, measure: measure, observed: observed, reference: reference, status: status, interpretation: interpretation });
    }
    const ok = function (cond) { return cond ? 'within' : 'outside'; };
    row('Weight acceptance', 'Shock absorption (knee flexion range)', fmt(kneeRomM, 1) + '°', '48–72°', ok(kneeRomM >= 48 && kneeRomM <= 72),
      kneeRomM < 48 ? 'Reduced knee yield at loading increases impact transmitted to the knee and hip.' : 'Adequate knee yield during loading.');
    row('Weight acceptance', 'Knee alignment at contact', 'minimum ' + fmt(kneeMinM, 1) + '°', '0–10° (no hyperextension)', ok(kneeMinM >= -3 && kneeMinM <= 12),
      kneeMinM < -3 ? 'Knee hyperextension places tensile load on the posterior capsule and calf.' : 'Knee stays within a safe extension range.');
    row('Single-limb support', 'Vertical pelvis excursion', fmt(tr.oscillation_m * 100, 1) + ' cm', '2–6 cm', ok(tr.oscillation_m >= 0.02 && tr.oscillation_m <= 0.06),
      tr.oscillation_m > 0.06 ? 'Excess vertical bounce raises energy cost and shows weak stance-limb extensors.' : tr.oscillation_m < 0.02 ? 'Flat pelvis path suggests a shuffling gait with little push-off.' : 'Efficient vertical displacement.');
    row('Single-limb support', 'Lateral trunk / shoulder tilt', fmt(tr.tiltMean, 1) + '°', '< 5°', ok(tr.tiltMean <= 5),
      tr.tiltMean > 5 ? 'Trunk lean toward the stance limb suggests hip abductor weakness or compensation.' : 'Trunk remains centred over the stance limb.');
    row('Propulsion', 'Push-off (peak plantarflexion)', fmt(plantarM, 1) + '°', '8–22°', ok(plantarM >= 8 && plantarM <= 22),
      plantarM < 8 ? 'Weak plantarflexor push-off reduces step length and speed.' : 'Adequate ankle power generation at toe-off.');
    row('Propulsion', 'Forward progression (hip extension)', fmt(Math.abs(Math.min(0, hipExtM)), 1) + '°', '5–20°', ok(Math.abs(Math.min(0, hipExtM)) >= 5),
      Math.abs(Math.min(0, hipExtM)) < 5 ? 'Limited hip extension shortens the step and increases lumbar load.' : 'Hip extends adequately in terminal stance.');
    row('Foot clearance', 'Swing knee flexion / ankle position', fmt(kneeSwingM, 1) + '° knee', '50–72°', ok(kneeSwingM >= 50),
      kneeSwingM < 50 ? 'Reduced swing flexion increases trip risk and promotes compensatory circumduction or hip hiking.' : 'Adequate knee flexion for foot clearance.');
    row('Energy cost', 'Mechanical work proxy (speed × cadence × stride)', fmt(st.speed_mps, 2) + ' m/s · ' + fmt(st.cadence_spm, 0) + ' spm', 'speed 1.0–1.6 m/s', ok(st.speed_mps >= 1.0 && st.speed_mps <= 1.6),
      st.speed_mps < 1.0 ? 'Low speed with short steps means higher energy cost per metre walked.' : 'Walking speed supports efficient locomotion.');
    row('Symmetry / load sharing', 'Bilateral load distribution', 'asymmetry ' + fmt(sy.asymmetryPct, 1) + ' %', '< 10 %', ok(sy.asymmetryPct <= 10),
      sy.asymmetryPct > 10 ? 'Unequal step length and stance time concentrate load on one limb.' : 'Load is shared evenly between limbs.');
    row('Stability', 'Stride-to-stride control (CV)', fmt(va.strideTimeCV, 1) + ' % stride time', '< 4 %', ok(va.strideTimeCV <= 4),
      va.strideTimeCV > 4 ? 'High timing variability means poorer dynamic balance control.' : 'Consistent gait rhythm.');
    return rows;
  }

  /* =============================== KINESIOLOGY ============================== */
  function kinesiology(a) {
    const st = a.spatiotemporal, K = a.kinematics, tr = K.trunk, sy = a.symmetry;
    const kL = K.knee.left, kR = K.knee.right, hL = K.hip.left, hR = K.hip.right, aL = K.ankle.left, aR = K.ankle.right;
    const kneeHSM = mean([kL.atHS, kR.atHS]), kneeSwingM = mean([kL.peakSwing, kR.peakSwing]), kneeMinM = mean([kL.min, kR.min]);
    const hipExtM = mean([hL.min, hR.min]), hipFlexM = mean([hL.max, hR.max]);
    const plantarM = mean([aL.plantarMax, aR.plantarMax]), dorsiM = mean([aL.dorsiMax, aR.dorsiMax]);
    const swingMin = Math.min(isNum(aL.swingMin) ? aL.swingMin : 0, isNum(aR.swingMin) ? aR.swingMin : 0);
    const armAbs = mean([tr.armLeft_m, tr.armRight_m]);
    const rows = [];
    function row(phase, muscles, expected, observed, status, note) {
      rows.push({ phase: phase, muscles: muscles, expected: expected, observed: observed, status: status, note: note });
    }
    row('Initial contact (heel strike, 0–2 %)',
      'Tibialis anterior (dorsiflexion), quadriceps, gluteus maximus, hamstrings',
      'Heel strike with knee nearly straight (0–15°) and ankle near neutral; hip flexed about 20–30°.',
      'Knee ' + fmt(kneeHSM, 1) + '° · hip flexion ' + fmt(hipFlexM, 1) + '° · dorsiflexion capacity ' + fmt(dorsiM, 1) + '°',
      kneeHSM > 15 ? 'excess' : kneeHSM < 0 ? 'reduced' : 'adequate',
      kneeHSM > 15 ? 'Landing with a bent knee increases quadriceps demand (crouch tendency).' : 'Contact posture is close to the normal heel-strike pattern.');
    row('Loading response (0–10 %)',
      'Quadriceps (eccentric), hip abductors, tibialis anterior (eccentric)',
      'Controlled knee flexion of 12–20° to absorb impact; pelvis stays level.',
      'Knee range ' + fmt(mean([kL.rom, kR.rom]), 1) + '° · pelvis bounce ' + fmt(tr.oscillation_m * 100, 1) + ' cm',
      (mean([kL.rom, kR.rom]) < 48 || tr.oscillation_m > 0.065) ? 'reduced' : 'adequate',
      mean([kL.rom, kR.rom]) < 48 ? 'Limited knee yield means impact is absorbed passively by the joint.' : tr.oscillation_m > 0.065 ? 'Knee yield is adequate but excess vertical bounce raises impact load and energy cost.' : 'Shock absorption is adequate.');
    row('Mid-stance (10–30 %)',
      'Gluteus medius and minimus (hip abduction), quadriceps, soleus',
      'Pelvis level in the frontal plane; trunk upright; single-limb support stable.',
      'Shoulder tilt ' + fmt(tr.tiltMean, 1) + '° · trunk lean ' + fmt(tr.leanMean, 1) + '° · single support L ' + fmt(st.singleSupportPct.left, 1) + ' % / R ' + fmt(st.singleSupportPct.right, 1) + ' %',
      (tr.tiltMean > 5 || tr.leanMean > 10) ? 'excess' : 'adequate',
      tr.tiltMean > 5 ? 'Lateral trunk shift suggests hip abductor weakness (Trendelenburg compensation).' : 'Pelvic and trunk control in single support look adequate.');
    row('Terminal stance (30–50 %)',
      'Hip extensors (gluteus maximus), gastrocnemius–soleus, toe flexors',
      'Hip extends 5–20° while the heel rises; body moves ahead of the supporting foot.',
      'Hip extension ' + fmt(Math.abs(Math.min(0, hipExtM)), 1) + '° · hip ROM ' + fmt(mean([hL.rom, hR.rom]), 1) + '°',
      Math.abs(Math.min(0, hipExtM)) < 5 ? 'reduced' : 'adequate',
      Math.abs(Math.min(0, hipExtM)) < 5 ? 'Hip flexor tightness or weak gluteus maximus limits progression.' : 'Hip extension and forward progression are adequate.');
    row('Pre-swing / toe-off (50–62 %)',
      'Iliopsoas, rectus femoris, gastrocnemius–soleus, flexor hallucis longus',
      'Plantarflexion 8–22° generates push-off; knee flexes 35–40° to start swing.',
      'Peak plantarflexion ' + fmt(plantarM, 1) + '° · cadence ' + fmt(st.cadence_spm, 0) + ' spm',
      plantarM < 8 ? 'reduced' : 'adequate',
      plantarM < 8 ? 'Weak plantarflexor push-off reduces speed and step length.' : 'Push-off power appears sufficient.');
    row('Initial and mid-swing (62–85 %)',
      'Iliopsoas (hip flexion), hamstrings, tibialis anterior (dorsiflexion), quadriceps',
      'Knee flexes 50–72° for clearance; ankle dorsiflexes to at least 0°; hip flexes to 20–40°.',
      'Swing knee flexion ' + fmt(kneeSwingM, 1) + '° · lowest swing ankle angle ' + fmt(swingMin, 1) + '°',
      (kneeSwingM < 50 || swingMin < -5) ? 'reduced' : 'adequate',
      swingMin < -5 ? 'Foot points down in swing (foot drop) — tibialis anterior weakness or stiffness.' : kneeSwingM < 50 ? 'Stiff-knee swing reduces toe clearance.' : 'Foot clearance mechanism is adequate.');
    row('Terminal swing (85–100 %)',
      'Hamstrings (eccentric), quadriceps, tibialis anterior',
      'Knee extends to 0–15°; hamstrings decelerate the leg before contact.',
      'Knee at heel strike ' + fmt(kneeHSM, 1) + '° · stride symmetry ' + fmt(sy.ssi, 2) + ' · arm swing ' + fmt(armAbs * 100, 1) + ' cm',
      (kneeHSM > 15 || sy.asymmetryPct > 10) ? 'excess' : 'adequate',
      sy.asymmetryPct > 10 ? 'Asymmetric terminal swing suggests unequal hamstring/knee control between sides.' : 'Terminal swing deceleration appears balanced.');
    return rows;
  }

  /* ============================== ORTHOPAEDICS ============================= */
  function orthopaedics(a, devs) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk;
    const kL = K.knee.left, kR = K.knee.right, hL = K.hip.left, hR = K.hip.right, aL = K.ankle.left, aR = K.ankle.right;
    const kneeRomM = mean([kL.rom, kR.rom]), kneeSwingM = mean([kL.peakSwing, kR.peakSwing]), kneeMinM = mean([kL.min, kR.min]);
    const hipRomM = mean([hL.rom, hR.rom]), hipExtM = mean([hL.min, hR.min]);
    const ankleRomM = mean([aL.rom, aR.rom]), dorsiM = mean([aL.dorsiMax, aR.dorsiMax]), plantarM = mean([aL.plantarMax, aR.plantarMax]);
    const ankleReliable = !(isNum(ankleRomM) && ankleRomM > 55);
    const rows = [];
    function row(region, finding, concern, action) { rows.push({ region: region, finding: finding, concern: concern, action: action }); }
    const dFor = function (p) { return devs.find(function (d) { return d.parameter === p; }); };
    const tFor = function (p) { const d = dFor(p); return d && isNum(d.time) ? ' (t = ' + ts(d.time) + ')' : ''; };
    if (isNum(kneeMinM) && kneeMinM < -4.5) row('Knee', 'Hyperextension ' + fmt(kneeMinM, 1) + '° in stance' + tFor('Knee hyperextension (genu recurvatum)'), 'Posterior capsule strain, popliteal pain, accelerated knee osteoarthritis', 'Orthopaedic knee review; weight-bearing X-ray if painful; quadriceps eccentric control; consider knee brace/orthosis.');
    if (isNum(kneeRomM) && kneeRomM < 48) row('Knee', 'Reduced knee excursion ' + fmt(kneeRomM, 1) + '° vs 48–72°' + tFor('Knee range of motion'), 'Stiff knee, joint stiffness, quadriceps inhibition', 'Knee joint assessment; mobility and quadriceps/hamstring programme.');
    if (isNum(kneeSwingM) && kneeSwingM < 48) row('Knee', 'Stiff-knee swing ' + fmt(kneeSwingM, 1) + '°' + tFor('Peak swing-phase knee flexion'), 'Foot clearance failure, tripping, compensatory hip hike', 'Physiotherapy for swing-phase knee flexion; orthotic review if persistent.');
    if (isNum(hipRomM) && hipRomM < 30) row('Hip', 'Reduced hip excursion ' + fmt(hipRomM, 1) + '° vs 30–50°' + tFor('Hip range of motion'), 'Hip osteoarthritis, hip flexor tightness, labral irritation', 'Hip examination and X-ray if indicated; hip mobility and gluteal strengthening.');
    if (isNum(hipExtM) && hipExtM > -4) row('Hip', 'Limited hip extension ' + fmt(Math.abs(Math.min(0, hipExtM)), 1) + '°' + tFor('Hip extension'), 'Hip flexion contracture, lumbar overload', 'Hip flexor stretching; gluteus maximus strengthening.');
    if (ankleReliable && isNum(dorsiM) && dorsiM < 5) row('Ankle / foot', 'Limited dorsiflexion ' + fmt(dorsiM, 1) + '°' + tFor('Peak ankle dorsiflexion'), 'Calf tightness, Achilles tendinopathy, plantar fasciitis, metatarsalgia', 'Calf stretching, ankle mobilisation, heel-raise strengthening; footwear review.');
    if (ankleReliable && isNum(plantarM) && plantarM < 8) row('Ankle / foot', 'Weak push-off ' + fmt(plantarM, 1) + '°' + tFor('Peak plantarflexion (push-off)'), 'Soleus/gastrocnemius weakness, posterior tibial tendon dysfunction', 'Progressive calf strengthening; assess tendon integrity if pain present.');
    if (ankleReliable && isNum(aL.swingMin) && aL.swingMin < -5) row('Left ankle / peroneal', 'Foot drop in swing ' + fmt(aL.swingMin, 1) + '°', 'Peroneal nerve palsy, L5 radiculopathy, drop-foot deformity', 'Orthopaedic/neurology review; AFO or functional electrical stimulation.');
    if (ankleReliable && isNum(aR.swingMin) && aR.swingMin < -5) row('Right ankle / peroneal', 'Foot drop in swing ' + fmt(aR.swingMin, 1) + '°', 'Peroneal nerve palsy, L5 radiculopathy, drop-foot deformity', 'Orthopaedic/neurology review; AFO or functional electrical stimulation.');
    if (isNum(sy.asymmetryPct) && sy.asymmetryPct > 10) row('Limb alignment / length', 'Stride length asymmetry ' + fmt(sy.asymmetryPct, 1) + ' %' + tFor('Stride length asymmetry (SSI)'), 'Leg-length difference, unilateral joint disease, pelvic obliquity', 'Measure leg length; orthopaedic and pelvic assessment.');
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8) row('Weight-bearing limb', 'Stance time asymmetry ' + fmt(sy.stanceAsymPct, 1) + ' %' + tFor('Stance time asymmetry'), 'Painful or unstable limb (antalgic unloading)', 'Identify and examine the painful/unstable limb; orthopaedic review if pain persists.');
    if (isNum(tr.leanMean) && tr.leanMean > 10) row('Spine / posture', 'Forward trunk lean ' + fmt(tr.leanMean, 1) + '°' + tFor('Trunk forward lean'), 'Lumbar spondylosis, hip flexion contracture, thoracic kyphosis', 'Spine and hip examination; posture and core programme.');
    if (ankleReliable && isNum(ankleRomM) && ankleRomM < 20) row('Ankle / foot', 'Reduced ankle ROM ' + fmt(ankleRomM, 1) + '°' + tFor('Ankle range of motion'), 'Ankle osteoarthritis or post-traumatic stiffness', 'Ankle examination; joint mobility and orthotic review.');
    if (!rows.length) rows.push({ region: 'All regions', finding: 'No orthopaedic red flag in the measured parameters', concern: 'None identified', action: 'Continue routine physical activity; repeat assessment if pain or stiffness appears.' });
    return rows;
  }

  /* ============================ OTHER FACTORS =============================== */
  function otherFactors(a) {
    const st = a.spatiotemporal, it = a.input || {}, q = a.quality || {}, cal = a.calibration || {};
    const rows = [];
    function row(factor, relevance, question) { rows.push({ factor: factor, relevance: relevance, question: question }); }
    row('Pain', 'Pain changes stance time, step length and walking speed. The measured asymmetry may be pain-related.', 'Pain location and severity (0–10), worse with walking or after rest?');
    row('Footwear', 'Shoe type, heel height and worn soles change ankle mechanics and balance.', 'What shoes were worn during the recording? Any orthotics or insoles?');
    row('Fatigue', 'Tiredness increases stride variability and reduces speed and clearance.', 'Walking distance before the recording? Any leg tiredness?');
    row('Vision and hearing', 'Poor vision or inner-ear problems reduce walking confidence and increase double support.', 'Any vision or balance problems, dizziness or hearing loss?');
    row('Medication', 'Sedatives, blood-pressure drugs and antiparkinsonian drugs affect gait, balance and speed.', 'Any current medicines (especially sedatives or Parkinson medicines) and timing of the last dose?');
    row('Mood and cognition', 'Fear of falling, anxiety, depression and cognitive impairment slow walking and shorten steps.', 'Fear of falling, low mood, memory problems or confusion?');
    row('Environment', 'Floor surface, obstacles, lighting and space affect walking pattern.', 'Recording surface and room: floor type, obstacles, space available?');
    row('Recording quality', (q.confidence ? 'Analysis confidence: ' + q.confidence + '. ' : '') + (q.screeningQuality ? 'Screening quality: ' + q.screeningQuality + '. ' : '') + (isNum(q.cameraObliquityDeg) ? 'Camera viewing angle: ' + fmt(q.cameraObliquityDeg, 0) + '° from side-on. ' : '') + (q.panningDetected ? 'Moving/panning camera detected (compensated by hip-relative 3D step length). ' : '') + (isNum(q.footVisibilityPct) ? 'Foot landmark confidence: ' + fmt(q.footVisibilityPct, 0) + '%. ' : '') + (it.width ? 'Video ' + it.width + '×' + it.height + ' at ' + fmt(it.fps, 0) + ' fps. ' : '') + 'Camera angle, distance, frame rate and scale calibration (' + (cal.scaleMode || cal.method || 'height') + ') affect the accuracy of angles and lengths.', 'Was the camera perpendicular to the walkway, side-on, about 1 m high, with the whole body and both feet in view?');
    row('Gait aids', 'A cane, walker, brace or AFO changes asymmetry, speed and stance time.', 'Was a walking aid, brace or orthosis used during this trial?');
    return rows;
  }

  /* ================================ SUMMARY ================================= */
  function headline(a, rules) {
    const cur = rules.filter(function (r) { return r.group === 'current'; }).slice().sort(function (x, y) { return y.probability - x.probability; });
    const fut = rules.filter(function (r) { return r.group === 'future'; }).slice().sort(function (x, y) { return y.probability - x.probability; });
    const lines = [];
    if (cur.length) lines.push('Most likely current condition to confirm: ' + cur[0].condition.toLowerCase() + ' (probability ' + cur[0].probability + '%).');
    if (cur[1]) lines.push('Second consideration: ' + cur[1].condition.toLowerCase() + ' (' + cur[1].probability + '%).');
    if (fut.length) lines.push('Highest future risk if this gait pattern is maintained: ' + fut[0].condition.toLowerCase() + ' (' + fut[0].probability + '%).');
    return lines;
  }

  function evaluate(a) {
    const devs = deviations(a);
    const rulesAll = buildConditions(a, devs);
    const groups = { current: [], underlying: [], future: [], prior: [] };
    rulesAll.forEach(function (r) { groups[r.group].push(r); });
    Object.keys(groups).forEach(function (g) {
      groups[g].sort(function (x, y) { return y.probability - x.probability; });
      groups[g] = groups[g].slice(0, g === 'prior' ? 6 : 7);
    });
    const out = {
      deviations: devs,
      conditions: groups,
      headline: headline(a, rulesAll),
      biomechanics: biomechanics(a),
      kinesiology: kinesiology(a),
      orthopaedics: orthopaedics(a, devs),
      otherFactors: otherFactors(a),
      riskSummary: {
        topCurrent: groups.current[0] ? groups.current[0].condition + ' (' + groups.current[0].probability + '%)' : 'None identified',
        topFuture: groups.future[0] ? groups.future[0].condition + ' (' + groups.future[0].probability + '%)' : 'None identified'
      }
    };
    return out;
  }

  global.GaitAdvanced = { evaluate: evaluate, _internal: { deviations: deviations, locate: locate } };
})(typeof window !== 'undefined' ? window : globalThis);
