/* ============================================================================
 * Sakib Gait Analyzer — gait-extended.js (v2.0)
 * Extended analysis modules for the Sakib Gait Report:
 *   physiotherapy plan, kinesiology (muscle length / tension), extra biomechanics,
 *   hip shape & hip analysis, gluteal strength, neurological screening,
 *   psychological / psychosocial factors, specialized clinical screening,
 *   appearance / clothing / footwear / dermatology / anthropology,
 *   and per-section "what to change / ideal" suggestions.
 * All outputs are rule-based screening estimates from video, not diagnoses.
 * ========================================================================== */
(function (global) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function mean(arr) { const f = arr.filter(isNum); return f.length ? f.reduce(function (x, y) { return x + y; }, 0) / f.length : NaN; }
  function f(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 1 : d) : '—'; }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]); }); }
  function chip(text, tone) { return '<span class="ext-chip ext-' + (tone || 'info') + '">' + esc(text) + '</span>'; }
  function table(head, rows) {
    let h = '<table class="data-table"><thead><tr>' + head.map(function (x) { return '<th>' + x + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) { h += '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; });
    return h + '</tbody></table>';
  }
  function box(title, items, tone) {
    if (!items || !items.length) return '';
    return '<div class="callout' + (tone ? ' callout-' + tone : '') + '"><b>' + esc(title) + '</b><ul>' + items.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
  }
  function sec(no, title, lead, body) {
    return '<section class="sec"><h2><span class="sec-no">' + no + '</span>' + title + '</h2>' + (lead ? '<p class="sec-lead">' + esc(lead) + '</p>' : '') + body + '</section>';
  }

  /* ============================ PER-SECTION SUGGESTIONS ==================== */
  function suggestionsFor(key, a) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk, H = a.calibration.heightM || 1.7;
    const q = a.quality || {}; const out = [];
    function add(topic, now, ideal, action) { out.push({ topic: topic, now: now, ideal: ideal, action: action }); }
    if (key === 'spatiotemporal') {
      add('Walking speed', f(st.speed_mps, 2) + ' m/s', '1.0–1.6 m/s (comfortable adult)', 'Build walking tolerance with 10–20 min daily walks and interval speed practice (3 × 3 min brisk).');
      add('Cadence', f(st.cadence_spm, 0) + ' steps/min', '90–125 steps/min', 'Use a metronome or music at the target cadence for 5 min per session.');
      add('Step / stride length', f(st.stepLength_m.mean, 2) + ' / ' + f(st.strideLength_m.mean, 2) + ' m', f(0.4 * H, 2) + ' m step; ' + f(0.8 * H, 2) + ' m stride', 'Use floor markers or tape lines spaced at the target step length; practise 10 passes.');
      add('Double support', f(st.doubleSupportPct, 1) + ' %', '18–26 %', st.doubleSupportPct > 26 ? 'Dynamic balance and weight-shift drills; review fear of falling and walking aids.' : 'Keep normal rhythm; avoid rushing.');
      add('Recording set-up', q.screeningQuality || 'Good', 'Side-on view, steady camera, feet visible', 'Place the camera 3–4 m away, about 1 m high, perpendicular to the walkway.');
    } else if (key === 'cycle') {
      add('Stance / swing balance', f(st.stancePct.left, 1) + ' / ' + f(st.stancePct.right, 1) + ' %', '56–64 % stance, 36–44 % swing', 'Single-leg stance training 3 × 30 s each side, then step-ups.');
      add('Symmetry of stance time', f(sy.stanceAsymPct, 1) + ' %', '< 8 %', 'Shift weight onto the shorter-stance limb with a mirror or bathroom scale feedback (5 × 20 s).');
    } else if (key === 'kinematics') {
      const kneeRomM = mean([K.knee.left.rom, K.knee.right.rom]);
      add('Knee flexion in swing', f(mean([K.knee.left.peakSwing, K.knee.right.peakSwing]), 1) + '°', '50–72°', 'Obstacle-crossing drills, heel slides and hamstring mobility; 2 × 10 reps daily.');
      add('Knee range of motion', f(kneeRomM, 1) + '°', '48–72°', 'Knee mobility and quadriceps control; if stiff, 5 min cycling warm-up before walking.');
      add('Hip range of motion / extension', f(mean([K.hip.left.rom, K.hip.right.rom]), 1) + '° / ' + f(Math.abs(Math.min(0, mean([K.hip.left.min, K.hip.right.min]))), 1) + '°', '30–50° ROM; 5–20° extension', 'Hip flexor stretch 2 × 30 s; glute bridge and prone hip extension 2 × 10.');
      add('Ankle dorsiflexion / push-off', f(mean([K.ankle.left.dorsiMax, K.ankle.right.dorsiMax]), 1) + '° / ' + f(mean([K.ankle.left.plantarMax, K.ankle.right.plantarMax]), 1) + '°', '5–18° dorsiflexion; 8–22° plantarflexion', 'Calf stretch 2 × 30 s and heel raises 3 × 12 slow reps.');
      add('Trunk & arm swing', f(tr.leanMean, 1) + '° lean; arm swing ' + f(tr.armLeft_m * 100, 0) + '/' + f(tr.armRight_m * 100, 0) + ' cm', 'Lean −3° to 10°; arm swing 15–40 cm', 'Upright posture cue, reciprocal arm swing practice while walking slowly.');
    } else if (key === 'symmetry') {
      add('Limb symmetry', f(sy.index, 1) + ' / 100', '≥ 90 / 100', 'Identify the limiting limb and train strength, mobility and step length on that side first.');
      add('Stride-to-stride variability', f(va.strideTimeCV, 1) + ' % CV', '< 4 %', 'Rhythm and cueing training, balance drills and 10 m repeated walks at a steady pace.');
    } else if (key === 'findings') {
      add('Findings count', String(a.clinical.flags.length) + ' finding(s)', 'No moderate or severe finding', 'Address the highest-severity findings first; repeat the gait test after 4–6 weeks of targeted therapy.');
    } else if (key === 'deviations') {
      add('Condition probabilities', 'See table', 'Review after targeted therapy', 'Use probabilities as prompts for clinical examination; confirm with history, physical tests and, where needed, imaging.');
    } else if (key === 'future') {
      add('Future risk reduction', 'Risks listed below', 'Healthy ageing & mobility', 'Weekly 150 min moderate activity, 2 × resistance training, balance work 3 × week, protein 1.0–1.2 g/kg, vitamin D if deficient, regular footwear review.');
    } else if (key === 'prior') {
      add('History to confirm', 'Questions listed below', 'Complete medical history', 'Ask about previous injuries, surgery, falls, stroke/TIA, diabetes and neurological symptoms; compare with old records.');
    } else if (key === 'other') {
      add('Recording & environment', q.screeningQuality || 'Good', 'Even light, plain background, flat surface', 'Record on the same walkway and camera position for follow-up so changes are comparable.');
      add('Pain & fatigue', 'Not measured in video', 'Pain ≤ 2/10 during walking', 'Use a 0–10 pain scale before and after walking; repeat the test when rested if fatigue is high.');
    } else if (key === 'recommendations') {
      add('Follow-up plan', 'Single assessment', 'Re-assess in 4–6 weeks', 'Repeat under the same conditions; compare Gait Health Score and the flagged parameters.');
    }
    return out;
  }

  function suggestionBox(key, a) {
    const list = suggestionsFor(key, a);
    if (!list.length) return '';
    let h = '<div class="ext-sugg"><div class="ext-sugg-h">What to change / ideal targets</div><table class="data-table"><thead><tr><th>Topic</th><th>Now</th><th>Ideal / target</th><th>What to change</th></tr></thead><tbody>';
    list.forEach(function (s) {
      h += '<tr><td><b>' + esc(s.topic) + '</b></td><td>' + esc(s.now) + '</td><td>' + esc(s.ideal) + '</td><td>' + esc(s.action) + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  /* ============================== HIP ANALYSIS ============================= */
  function hipAnalysis(a) {
    const K = a.kinematics, sy = a.symmetry, tr = K.trunk, ap = a.appearance || {};
    const anth = ap.anthropometry || {};
    const HW = anth.hipWidthM, SW = anth.shoulderWidthM, H = a.calibration.heightM || 1.7;
    const hr = isNum(HW) ? HW / H : NaN, hs = (isNum(HW) && isNum(SW) && SW > 0) ? HW / SW : NaN;
    let type = 'Not classifiable', why = 'Body widths could not be measured reliably from this video.';
    if (isNum(hs)) {
      if (hs >= 0.95) { type = 'Gynoid / gynecoid-like (pear-shaped) — visual estimate'; why = 'Measured hip width (' + f(HW, 2) + ' m) is equal to or greater than shoulder width (' + f(SW, 2) + ' m); hip/shoulder ratio ' + f(hs, 2) + '. In body-shape terms this is a wider-hip (gynoid) pattern, common in female body habitus and associated with a wider pelvic base in walking.'; }
      else if (hs <= 0.80) { type = 'Android-like (apple / straight) — visual estimate'; why = 'Shoulder width (' + f(SW, 2) + ' m) is clearly larger than hip width (' + f(HW, 2) + ' m); hip/shoulder ratio ' + f(hs, 2) + '. This pattern is called android-like and is common with central weight distribution.'; }
      else if (isNum(hr) && hr < 0.185) { type = 'Anthropoid-like (narrow, long-legged) — visual estimate'; why = 'Hip width is small relative to height (' + f(hr, 3) + ' × height) while the hip/shoulder ratio is balanced (' + f(hs, 2) + '). This is a narrow-hipped (anthropoid-like) body build.'; }
      else { type = 'Platypelloid-like / balanced (straight) — visual estimate'; why = 'Hip and shoulder widths are close (ratio ' + f(hs, 2) + ') and hip width relative to height is ' + f(hr, 3) + '. This is a balanced, straighter body build (platypelloid-like in shape terms).'; }
    }
    const hipRomL = K.hip.left.rom, hipRomR = K.hip.right.rom;
    const extL = Math.abs(Math.min(0, K.hip.left.min)), extR = Math.abs(Math.min(0, K.hip.right.min));
    const hipExtM = mean([extL, extR]);
    const findings = [];
    findings.push({ area: 'Hip range of motion', value: 'Left ' + f(hipRomL, 1) + '° / Right ' + f(hipRomR, 1) + '°', ref: '30–50°', status: (isNum(mean([hipRomL, hipRomR])) && mean([hipRomL, hipRomR]) < 30) ? 'outside' : 'within', note: mean([hipRomL, hipRomR]) < 30 ? 'Reduced hip excursion — hip flexor tightness, capsular stiffness or osteoarthritis are possible.' : 'Hip excursion is adequate for level walking.' });
    findings.push({ area: 'Terminal-stance hip extension', value: 'Left ' + f(extL, 1) + '° / Right ' + f(extR, 1) + '°', ref: '5–20°', status: hipExtM < 5 ? 'outside' : 'within', note: hipExtM < 5 ? 'Limited hip extension shortens the step and increases lumbar load.' : 'Hip extends adequately in terminal stance.' });
    findings.push({ area: 'Frontal-plane control (Trendelenburg proxy)', value: 'Shoulder tilt ' + f(tr.tiltMean, 1) + '°, trunk lean ' + f(tr.leanMean, 1) + '°', ref: 'Tilt < 5°, lean −3° to 10°', status: (tr.tiltMean > 5 || Math.abs(tr.leanMean) > 10) ? 'outside' : 'within', note: (tr.tiltMean > 5 || tr.leanMean > 10) ? 'Trunk shift / shoulder tilt suggests hip abductor (gluteus medius) weakness or hip joint restriction on the stance side.' : 'Pelvic control in single support looks adequate.' });
    findings.push({ area: 'Hip loading symmetry', value: f(sy.stanceAsymPct, 1) + ' % stance difference', ref: '< 8 %', status: (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8) ? 'outside' : 'within', note: sy.stanceAsymPct > 8 ? 'Unequal weight-bearing time on the hips — consider pain, hip joint stiffness or leg-length difference.' : 'Load is shared evenly between hips.' });
    let h = table(['Hip measure', 'Observed', 'Reference', 'Status', 'Interpretation'], findings.map(function (r) {
      return ['<b>' + esc(r.area) + '</b>', esc(r.value), esc(r.ref), r.status === 'within' ? chip('Within range', 'good') : chip('Review', 'warn'), esc(r.note)];
    }));
    const gaitLink = 'Hip shape and width alone do not cause gait abnormality. This recording shows hip ROM ' + f(mean([hipRomL, hipRomR]), 1) + '° and hip extension ' + f(hipExtM, 1) + '°. ' + (sy.stanceAsymPct > 8 || tr.tiltMean > 5 ? 'Together with the observed asymmetry/trunk tilt, an orthopaedic hip and leg-length examination is advised.' : 'No clear hip-related gait flag was found; keep hip mobility and gluteal strength exercises.');
    h += '<div class="callout"><b>Hip body-shape type: ' + esc(type) + '</b><p>' + esc(why) + '</p><p><b>Gait link:</b> ' + esc(gaitLink) + '</p><p class="ext-note">Gynecoid, android, anthropoid and platypelloid are classical pelvic-shape categories. This is a visual body-shape estimate from video, not a pelvic examination or X-ray measurement.</p></div>';
    h += box('What to change / ideal hip targets', [
      'Hip range of motion goal: 30–50°; terminal-stance extension 5–20°.',
      'Do hip flexor stretches (half-kneeling lunge, 2 × 30 s each side) daily if extension is limited.',
      'Strengthen gluteus medius and maximus: side-lying hip abduction, clam, glute bridge, step-ups (2–3 × 10–12).',
      'If groin or hip pain limits walking, request an orthopaedic hip examination and weight-bearing X-ray if indicated.',
      'Measure true and apparent leg length if stance asymmetry persists with a tilted shoulder line.'
    ]);
    return { html: h, type: type, why: why, ratios: { hipShoulder: hs, hipHeight: hr } };
  }

  /* =========================== GLUTEAL STRENGTH ============================ */
  function gluteStrength(a) {
    const K = a.kinematics, sy = a.symmetry, st = a.spatiotemporal, tr = K.trunk;
    const hipExtL = Math.abs(Math.min(0, K.hip.left.min)), hipExtR = Math.abs(Math.min(0, K.hip.right.min));
    const hipExtM = mean([hipExtL, hipExtR]);
    const booty = Math.abs(Math.min(0, mean([K.hip.left.min, K.hip.right.min])));
    /* gluteus medius score */
    const medFind = [];
    let med = 100;
    if (isNum(tr.tiltMean) && tr.tiltMean > 5) { med -= clamp((tr.tiltMean - 4) * 7, 5, 35); medFind.push('Shoulder tilt ' + f(tr.tiltMean, 1) + '° (> 5°): the trunk tilts toward the stance limb in single support, a Trendelenburg-type compensation.'); }
    if (isNum(tr.leanMean) && Math.abs(tr.leanMean) > 10) { med -= clamp((Math.abs(tr.leanMean) - 8) * 4, 4, 25); medFind.push('Trunk lean ' + f(tr.leanMean, 1) + '°: lateral or forward trunk shift to keep balance over the stance limb.'); }
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 5) { med -= clamp((sy.stanceAsymPct - 4) * 1.8, 2, 25); medFind.push('Stance-time asymmetry ' + f(sy.stanceAsymPct, 1) + ' %: reduced single-limb support on one side.'); }
    if (isNum(st.singleSupportPct.left) && isNum(st.singleSupportPct.right)) {
      const ssd = Math.abs(st.singleSupportPct.left - st.singleSupportPct.right);
      if (ssd > 3) { med -= clamp((ssd - 2) * 3, 2, 20); medFind.push('Single-support asymmetry ' + f(ssd, 1) + ' % (L ' + f(st.singleSupportPct.left, 1) + ' % / R ' + f(st.singleSupportPct.right, 1) + ' %).'); }
    }
    med = Math.round(clamp(med, 20, 100));
    const medGrade = med >= 85 ? 'Adequate (no frontal-plane weakness sign)' : med >= 70 ? 'Mild weakness sign' : med >= 50 ? 'Moderate weakness sign' : 'Marked weakness sign';
    /* gluteus maximus score */
    let max = 100; const maxFind = [];
    if (hipExtM < 5) { max -= clamp((5 - hipExtM) * 6, 5, 30); maxFind.push('Hip extension ' + f(hipExtM, 1) + '° (< 5°): the hip does not extend fully in terminal stance, so the gluteus maximus is not contributing normal push-off.'); }
    if (isNum(tr.leanMean) && tr.leanMean > 10) { max -= clamp((tr.leanMean - 8) * 3, 3, 20); maxFind.push('Forward trunk lean ' + f(tr.leanMean, 1) + '°: a common compensation for weak hip extensors (the trunk falls forward to help the hip extend).'); }
    const plantar = mean([K.ankle.left.plantarMax, K.ankle.right.plantarMax]);
    if (isNum(plantar) && plantar < 8) { max -= clamp((8 - plantar) * 2, 2, 15); maxFind.push('Low push-off (plantarflexion ' + f(plantar, 1) + '°): reduced propulsion, often paired with weak hip extension.'); }
    if (isNum(tr.oscillation_m) && tr.oscillation_m > 0.07) { max -= 10; maxFind.push('Excess vertical bounce ' + f(tr.oscillation_m * 100, 1) + ' cm: weak stance-limb extensors let the pelvis drop and rebound.'); }
    if (isNum(tr.oscillation_m) && tr.oscillation_m < 0.015) { max -= 6; maxFind.push('Flat pelvis path ' + f(tr.oscillation_m * 100, 1) + ' cm: little push-off from hip or calf.'); }
    max = Math.round(clamp(max, 20, 100));
    const maxGrade = max >= 85 ? 'Adequate (no clear extensor weakness sign)' : max >= 70 ? 'Mild weakness sign' : max >= 50 ? 'Moderate weakness sign' : 'Marked weakness sign';
    const sideHint = isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8 ? 'The shorter-stance limb is likely the weaker side — confirm with single-leg stance time.' : '';
    let h = table(['Muscle group', 'Video-based strength estimate', 'Grade', 'Observed gait signs'], [
      ['<b>Gluteus medius & minimus</b><div class="td-sub">Hip abduction / pelvic stabilisation</div>', '<b>' + med + ' / 100</b>', chip(medGrade, med >= 85 ? 'good' : med >= 70 ? 'warn' : 'bad'), medFind.length ? medFind.map(esc).join('<br>') : 'Pelvis and trunk stay controlled in single support.'],
      ['<b>Gluteus maximus</b><div class="td-sub">Hip extension / push-off</div>', '<b>' + max + ' / 100</b>', chip(maxGrade, max >= 85 ? 'good' : max >= 70 ? 'warn' : 'bad'), maxFind.length ? maxFind.map(esc).join('<br>') : 'Hip extension and push-off appear adequate.']
    ]);
    h += '<p class="ext-note">Strength is estimated indirectly from walking mechanics (Trendelenburg-type trunk tilt, single-support time, hip extension, push-off and vertical bounce). It is not a dynamometer or manual muscle test.</p>';
    h += box('What to change / ideal gluteal plan', [
      'Confirm with clinical tests: 30-second single-leg stance, Trendelenburg test, 5-times sit-to-stand, prone hip extension.',
      'Gluteus medius: side-lying hip abduction, clam, side plank (2–3 × 10–15 reps, 3–4 days/week).',
      'Gluteus maximus: glute bridge, hip thrust, sit-to-stand, step-ups with slow lowering (2–3 × 10).',
      'Ideal: equal stance time left/right, shoulder tilt < 5°, hip extension 5–20°, and symmetrical push-off.',
      sideHint
    ].filter(Boolean));
    return { html: h, medius: med, maximus: max, mediusGrade: medGrade, maximusGrade: maxGrade };
  }

  /* ============================= PHYSIOTHERAPY ============================= */
  function physiotherapy(a) {
    const cl = a.clinical, st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk, H = a.calibration.heightM || 1.7;
    const imps = (cl.impressions || []).map(function (p) { return p.name; });
    const flags = (cl.flags || []).slice().sort(function (x, y) { const o = { severe: 0, moderate: 1, mild: 2 }; return (o[x.severity] || 3) - (o[y.severity] || 3); });
    const problems = flags.slice(0, 8).map(function (fl) { return { problem: fl.parameter + ' — ' + fl.observed, target: fl.expected, severity: fl.severity }; });
    const goals = [];
    if (isNum(st.speed_mps) && st.speed_mps < 1.0) goals.push('Increase comfortable walking speed toward 1.0–1.3 m/s over 4–8 weeks.');
    if (isNum(st.stepLength_m.mean) && st.stepLength_m.mean / H < 0.37) goals.push('Restore step length toward 0.37–0.46 × height (~' + f(0.41 * H, 2) + ' m).');
    if (isNum(mean([K.knee.left.rom, K.knee.right.rom])) && mean([K.knee.left.rom, K.knee.right.rom]) < 48) goals.push('Improve knee excursion to ≥ 48° during walking.');
    if (isNum(sy.index) && sy.index < 90) goals.push('Improve left–right symmetry index to ≥ 90 / 100.');
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 4) goals.push('Reduce stride-time variability below 4 % with rhythm and balance training.');
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > 26) goals.push('Reduce prolonged double support toward 18–26 % with dynamic balance training.');
    if (!goals.length) goals.push('Maintain current walking speed, step length and symmetry; continue regular aerobic and strengthening exercise.');
    const plan = [];
    function phase(p, focus, content, dose) { plan.push({ phase: p, focus: focus, content: content, dose: dose }); }
    phase('Phase 1 — Week 1–2', 'Mobility, pain relief & awareness',
      'Gentle ROM for hip, knee and ankle; posture and walking cues; balance in standing (feet together, tandem stance); pain monitoring.',
      '10–15 min daily; 2 sets × 10 reps per exercise; avoid pain > 3/10.');
    phase('Phase 2 — Week 3–6', 'Strength & motor control',
      'Progressive resistance for quadriceps, gluteals, calf and trunk; step-length and cadence drills with floor markers; single-leg stance progression.',
      '3 sessions/week, 30–40 min; 2–3 sets × 8–12 reps; brisk walking 15–20 min.');
    phase('Phase 3 — Week 7–12', 'Speed, endurance & community walking',
      'Interval walking (3 × 3 min brisk with 2 min easy), obstacle crossing, stair practice, turning and dual-task walking.',
      '3–5 sessions/week; 20–40 min walking; progress speed every 2 weeks.');
    const home = [
      'Hip flexor stretch: half-kneeling lunge, 2 × 30 s each side.',
      'Calf stretch: wall stretch, 2 × 30 s each side.',
      'Sit-to-stand: 2–3 × 8–10 slow reps, arms crossed if safe.',
      'Glute bridge: 2 × 10 reps with 2 s hold.',
      'Heel raises: 2 × 12 slow reps holding a support.',
      'Single-leg stance near a counter: 3 × 20–30 s each side.'
    ];
    const impsText = imps.length ? 'Pattern recognition suggests: ' + imps.join('; ') + '. ' : '';
    let h = '<div class="callout"><b>Physiotherapy summary:</b> ' + esc(impsText + 'Gait Health Score ' + cl.classification.score + '/100, fall risk ' + cl.classification.fallRisk.toLowerCase() + '. ' + (cl.classification.isNormal ? 'No moderate or severe deviation was found; the plan below is preventive and maintenance-focused.' : 'The findings above guide a targeted plan. Re-assess walking every 2 weeks.')) + '</div>';
    h += '<h3 class="sub-h">Problem list & targets</h3>';
    h += table(['Problem (from findings)', 'Reference / target', 'Priority'], problems.length ? problems.map(function (p) { return [esc(p.problem), esc(p.target), chip(p.severity, p.severity === 'severe' ? 'bad' : p.severity === 'moderate' ? 'warn' : 'info')]; }) : [['No specific problem flagged', 'Keep within reference ranges', chip('Routine', 'good')]]);
    h += '<h3 class="sub-h">SMART goals</h3>' + box('Goals for this plan', goals);
    h += '<h3 class="sub-h">Progressive rehabilitation plan</h3>';
    h += table(['Phase', 'Focus', 'Content', 'Dose / progression'], plan.map(function (p) { return ['<b>' + esc(p.phase) + '</b>', esc(p.focus), esc(p.content), esc(p.dose)]; }));
    h += '<h3 class="sub-h">Home exercise programme</h3>' + box('Daily / alternate-day home programme', home);
    h += box('Suggested changes & safety', [
      'Stop and rest if pain increases beyond 3/10 during or after exercise; persistent pain needs clinical review.',
      'Walk with a supportive, flat shoe; use a walking aid if balance is poor.',
      'Re-test gait after 4–6 weeks in the same camera set-up to measure progress.',
      'Physiotherapy must be individualised and supervised by a licensed physiotherapist after their own assessment.'
    ], 'warn');
    return { html: h, problems: problems, goals: goals, plan: plan, home: home };
  }

  /* ============================== KINESIOLOGY ============================== */
  function kinesiology(a) {
    const K = a.kinematics, st = a.spatiotemporal, tr = K.trunk, sy = a.symmetry;
    const kneeRomM = mean([K.knee.left.rom, K.knee.right.rom]);
    const kneeSwingM = mean([K.knee.left.peakSwing, K.knee.right.peakSwing]);
    const kneeHSM = mean([K.knee.left.atHS, K.knee.right.atHS]);
    const kneeMinM = mean([K.knee.left.min, K.knee.right.min]);
    const hipExtM = Math.abs(Math.min(0, mean([K.hip.left.min, K.hip.right.min])));
    const hipFlexM = mean([K.hip.left.max, K.hip.right.max]);
    const ankleDorsi = mean([K.ankle.left.dorsiMax, K.ankle.right.dorsiMax]);
    const plantarM = mean([K.ankle.left.plantarMax, K.ankle.right.plantarMax]);
    const ankleRomM = mean([K.ankle.left.rom, K.ankle.right.rom]);
    const swingMinL = K.ankle.left.swingMin, swingMinR = K.ankle.right.swingMin;
    const armAbs = mean([tr.armLeft_m, tr.armRight_m]);
    const rows = [];
    function row(muscle, action, finding, status, suggestion) { rows.push([muscle, action, finding, status, suggestion]); }
    row('Iliopsoas / hip flexors', 'Hip flexion in swing', 'Hip flexion ' + f(hipFlexM, 1) + '° (ref 20–40°); hip extension ' + f(hipExtM, 1) + '° (ref 5–20°)', hipExtM < 5 ? 'warn' : hipFlexM > 45 ? 'warn' : 'good', hipExtM < 5 ? 'Stretch hip flexors; train hip extension (glute bridge, prone hip extension).' : 'Maintain hip mobility with daily lunges and walking.');
    row('Gluteus maximus', 'Hip extension & push-off', 'Hip extension ' + f(hipExtM, 1) + '°; trunk lean ' + f(tr.leanMean, 1) + '°', (hipExtM < 5 || tr.leanMean > 10) ? 'warn' : 'good', 'Glute bridge, hip thrust, stair climbing; avoid forward trunk lean.');
    row('Gluteus medius / minimus', 'Pelvic stability in single support', 'Shoulder tilt ' + f(tr.tiltMean, 1) + '°, stance asymmetry ' + f(sy.stanceAsymPct, 1) + ' %', (tr.tiltMean > 5 || (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8)) ? 'warn' : 'good', 'Side-lying abduction, clam, side plank; single-leg stance balance.');
    row('Quadriceps', 'Knee extension control / shock absorption', 'Knee range ' + f(kneeRomM, 1) + '°, knee at heel strike ' + f(kneeHSM, 1) + '°, min ' + f(kneeMinM, 1) + '°', (kneeRomM < 48 || kneeHSM > 15 || kneeMinM < -4.5) ? 'warn' : 'good', 'Sit-to-stand, step-downs, knee extension exercises; control landing with slight knee bend.');
    row('Hamstrings', 'Knee flexion in swing / terminal swing deceleration', 'Peak swing knee flexion ' + f(kneeSwingM, 1) + '°, knee at heel strike ' + f(kneeHSM, 1) + '°', (kneeSwingM < 48 || kneeHSM > 15) ? 'warn' : 'good', 'Hamstring curl, heel slides, hamstring stretch 2 × 30 s; terminal-swing control drills.');
    row('Tibialis anterior', 'Ankle dorsiflexion & foot clearance', 'Dorsiflexion ' + f(ankleDorsi, 1) + '°, lowest swing ankle L ' + f(swingMinL, 1) + '° / R ' + f(swingMinR, 1) + '°', ((isNum(swingMinL) && swingMinL < -5) || (isNum(swingMinR) && swingMinR < -5)) ? 'warn' : 'good', 'Ankle dorsiflexor strengthening (banded dorsiflexion, heel walking); assess nerve function if foot drop.');
    row('Gastrocnemius / soleus', 'Push-off (plantarflexion)', 'Peak plantarflexion ' + f(plantarM, 1) + '°, ankle ROM ' + f(ankleRomM, 1) + '° (ref 20–38°); ankle findings ' + (ankleRomM > 55 ? 'unstable' : 'usable'), (plantarM < 8 || ankleRomM < 20 || ankleRomM > 55) ? 'warn' : 'good', 'Calf stretch 2 × 30 s; heel raises 3 × 12 slow reps; push-off cueing at toe-off.');
    row('Trunk extensors / abdominals', 'Posture & trunk control', 'Trunk lean ' + f(tr.leanMean, 1) + '° (ref −3° to 10°); arm swing ' + f(armAbs * 100, 0) + ' cm', Math.abs(tr.leanMean) > 10 ? 'warn' : 'good', 'Core stability (bird-dog, dead-bug, plank), upright posture cueing, hip flexor stretch.');
    row('Upper limb reciprocal swing', 'Balance & energy efficiency', 'Arm swing L ' + f(tr.armLeft_m * 100, 0) + ' cm / R ' + f(tr.armRight_m * 100, 0) + ' cm; asymmetry ' + f(tr.armAsymPct, 0) + ' %', (isNum(tr.armAsymPct) && tr.armAsymPct > 25) || (isNum(armAbs) && armAbs < 0.10) ? 'warn' : 'good', 'Conscious reciprocal arm swing drills, shoulder mobility, neurological review if one arm is stiff.');
    let h = table(['Muscle group', 'Main walking action', 'Observed finding', 'Status', 'Suggested change / exercise'], rows.map(function (r) {
      return ['<b>' + esc(r[0]) + '</b>', esc(r[1]), esc(r[2]), chip(r[3] === 'good' ? 'Within range' : 'Review', r[3] === 'good' ? 'good' : 'warn'), esc(r[4])];
    }));
    h += '<p class="ext-note">Muscle activity is inferred from joint motion and phases. No electromyography (EMG) or dynamometry was recorded.</p>';
    return { html: h, rows: rows };
  }

  /* ============================== BIOMECHANICS ============================= */
  function biomechanics(a) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk, H = a.calibration.heightM || 1.7;
    const speed = st.speed_mps, cad = st.cadence_spm;
    const asym = sy.asymmetryPct;
    const rows = [];
    function row(measure, observed, reference, status, interpretation, suggestion) {
      rows.push(['<b>' + esc(measure) + '</b>', esc(observed), esc(reference), chip(status === 'within' ? 'Within range' : 'Review', status === 'within' ? 'good' : 'warn'), esc(interpretation + ' ' + suggestion)]);
    }
    /* estimated energy cost proxy: metabolic cost rises steeply as speed drops below ~1.0 m/s */
    const energyIdx = isNum(speed) && speed > 0.1 ? clamp(1.6 - speed * 0.4, 0.5, 2.5) : NaN;
    row('Energy cost proxy', isNum(energyIdx) ? f(energyIdx, 2) + ' × baseline (est.)' : '—', '< 1.2 × baseline', (isNum(energyIdx) && energyIdx > 1.2) ? 'outside' : 'within',
      isNum(energyIdx) && energyIdx > 1.2 ? 'Slow, short-stepped walking raises energy cost per metre.' : 'Walking speed supports efficient locomotion.', 'Build aerobic walking tolerance and step length.');
    const loadIdx = isNum(asym) ? asym / 10 : NaN;
    row('Asymmetric joint loading proxy', isNum(loadIdx) ? f(loadIdx, 1) + ' / 10 (from stride asymmetry)' : '—', '< 1.0', (isNum(loadIdx) && loadIdx > 1) ? 'outside' : 'within',
      isNum(loadIdx) && loadIdx > 1 ? 'Repeated asymmetric loading concentrates stress on the overused limb.' : 'Load is shared evenly between limbs.', 'Correct asymmetry with unilateral strength and step-length training.');
    row('Balance demand (double support)', f(st.doubleSupportPct, 1) + ' %', '18–26 %', (isNum(st.doubleSupportPct) && (st.doubleSupportPct > 26 || st.doubleSupportPct < 14)) ? 'outside' : 'within',
      st.doubleSupportPct > 26 ? 'Prolonged double support increases stability but costs speed and energy.' : st.doubleSupportPct < 14 ? 'Very short double support reduces stability margin.' : 'Double support is in the efficient range.', 'Dynamic balance and weight-shift drills.');
    row('Shock absorption (knee yield)', f(mean([a.kinematics.knee.left.rom, a.kinematics.knee.right.rom]), 1) + '° knee ROM', '48–72°', (isNum(mean([a.kinematics.knee.left.rom, a.kinematics.knee.right.rom])) && mean([a.kinematics.knee.left.rom, a.kinematics.knee.right.rom]) < 48) ? 'outside' : 'within',
      mean([a.kinematics.knee.left.rom, a.kinematics.knee.right.rom]) < 48 ? 'Reduced knee excursion limits impact absorption.' : 'Knee yield during loading is adequate.', 'Quadriceps eccentric control and knee mobility.');
    row('Propulsion (push-off)', f(mean([a.kinematics.ankle.left.plantarMax, a.kinematics.ankle.right.plantarMax]), 1) + '° plantarflexion', '8–22°', (isNum(mean([a.kinematics.ankle.left.plantarMax, a.kinematics.ankle.right.plantarMax])) && mean([a.kinematics.ankle.left.plantarMax, a.kinematics.ankle.right.plantarMax]) < 8) ? 'outside' : 'within',
      mean([a.kinematics.ankle.left.plantarMax, a.kinematics.ankle.right.plantarMax]) < 8 ? 'Weak push-off reduces speed and stride length.' : 'Push-off power appears sufficient.', 'Calf strengthening and push-off retraining.');
    row('Dynamic stability (stride-time CV)', f(va.strideTimeCV, 1) + ' %', '< 4 %', (isNum(va.strideTimeCV) && va.strideTimeCV > 4) ? 'outside' : 'within',
      va.strideTimeCV > 4 ? 'High stride-to-stride variability means less stable rhythm control.' : 'Gait rhythm is consistent.', 'Rhythm cueing, balance and coordination training.');
    row('Vertical centre-of-mass control', f(tr.oscillation_m * 100, 1) + ' cm pelvis oscillation', '2–6 cm', (isNum(tr.oscillation_m) && (tr.oscillation_m > 0.06 || tr.oscillation_m < 0.02)) ? 'outside' : 'within',
      tr.oscillation_m > 0.06 ? 'Excess vertical bounce raises energy cost.' : tr.oscillation_m < 0.02 ? 'Flat pelvis path suggests reduced push-off.' : 'Efficient vertical displacement.', 'Smooth weight transfer and calf/hip extensor strengthening.');
    let h = table(['Biomechanical measure', 'Observed', 'Reference', 'Status', 'Interpretation & suggested change'], rows);
    h += '<p class="ext-note">Biomechanical values are estimates from video landmarks. Ground reaction forces and joint moments require a force plate or instrumented walkway.</p>';
    return { html: h, rows: rows };
  }

  /* ============================== NEUROLOGICAL ============================= */
  function neurological(a) {
    const K = a.kinematics, st = a.spatiotemporal, sy = a.symmetry, va = a.variability, tr = K.trunk;
    const imps = ((a.clinical && a.clinical.impressions) || []).map(function (p) { return p.id; });
    const hasI = function (id) { return imps.indexOf(id) >= 0; };
    const conds = ((a.advanced && a.advanced.conditions && a.advanced.conditions.current) || []);
    function condProb(id) { const c = conds.find(function (x) { return x.id === id; }); return c ? c.probability : 0; }
    const q = a.quality || {};
    const sub = /Suboptimal/i.test(q.screeningQuality || '');
    const rows = [];
    function row(screen, status, evidence, advice, tone) { rows.push([ '<b>' + esc(screen) + '</b>', chip(status, tone), esc(evidence), esc(advice) ]); }
    const speed = st.speed_mps, cad = st.cadence_spm, asym = sy.asymmetryPct, cv = va.strideTimeCV;
    const stride = st.strideLength_m.mean;
    const armAsym = tr.armAsymPct, armAbs = mean([tr.armLeft_m, tr.armRight_m]);
    /* stroke / hemiparesis */
    const romSym = isNum(sy.kneeRomSI) && isNum(sy.ankleRomSI) && sy.kneeRomSI > 90 && sy.ankleRomSI > 90;
    const strokeEv = [];
    if (isNum(asym) && asym > 15) strokeEv.push('stride asymmetry ' + f(asym, 1) + ' %');
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 12) strokeEv.push('stance asymmetry ' + f(sy.stanceAsymPct, 1) + ' %');
    if (isNum(armAsym) && armAsym > 30) strokeEv.push('arm-swing asymmetry ' + f(armAsym, 0) + ' %');
    if (isNum(sy.kneeRomRatio) && Math.abs(1 - sy.kneeRomRatio) > 0.2) strokeEv.push('knee ROM difference');
    let strokeStatus = 'Not supported in this recording', strokeTone = 'good';
    if (hasI('hemiparetic') || condProb('stroke') >= 35) { strokeStatus = 'Pattern suggested — screening only'; strokeTone = 'warn'; }
    if (strokeEv.length >= 2 && !romSym) { strokeStatus = 'Some unilateral features'; strokeTone = 'warn'; }
    if (romSym) strokeEv.push('bilateral knee/ankle ROM symmetry is high — unilateral neurological pattern not supported by joint kinematics');
    row('Stroke / post-stroke hemiparesis (unilateral weakness)', strokeStatus + (sub ? ' · low confidence' : ''),
      strokeEv.length ? strokeEv.join('; ') : 'No unilateral asymmetry or arm-swing difference above threshold.',
      hasI('hemiparetic') || strokeEv.length >= 2 ? 'Neurological examination: power, tone, reflexes, sensation, gait; brain imaging if new. Neuro-rehabilitation with symmetry training.' : 'No action needed unless clinical symptoms (weakness, numbness, speech change) are present.', strokeTone);
    /* parkinsonism */
    const parkEv = [];
    if (isNum(stride) && stride / (a.calibration.heightM || 1.7) < 0.7) parkEv.push('short stride');
    if (isNum(speed) && speed < 0.9) parkEv.push('slow speed ' + f(speed, 2) + ' m/s');
    if (isNum(cad) && cad > 115) parkEv.push('rapid cadence ' + f(cad, 0));
    if (isNum(armAbs) && armAbs < 0.10) parkEv.push('reduced arm swing ' + f(armAbs * 100, 0) + ' cm');
    if (isNum(tr.leanMean) && tr.leanMean > 12) parkEv.push('stooped posture ' + f(tr.leanMean, 0) + '°');
    const parkStatus = (hasI('parkinsonian') || condProb('parkinson') >= 35) ? 'Pattern suggested — screening only' : (parkEv.length >= 2 ? 'Some features — low specificity' : 'Not supported in this recording');
    row('Parkinsonian / basal-ganglia features', parkStatus + (sub ? ' · low confidence' : ''),
      parkEv.length ? parkEv.join('; ') : 'No short-stride, reduced-arm-swing or stooped-posture cluster.',
      parkStatus.indexOf('Not supported') === 0 ? 'No action unless tremor, rigidity, slowness or turning difficulty are reported.' : 'Neurological examination for bradykinesia, rigidity, tremor, postural instability; cueing-based gait physiotherapy; confirm with neurology.', parkStatus.indexOf('Not supported') === 0 ? 'good' : 'warn');
    /* foot drop / neuropathy */
    const dropEv = [];
    if (isNum(K.ankle.left.swingMin) && K.ankle.left.swingMin < -5) dropEv.push('left swing ankle ' + f(K.ankle.left.swingMin, 1) + '°');
    if (isNum(K.ankle.right.swingMin) && K.ankle.right.swingMin < -5) dropEv.push('right swing ankle ' + f(K.ankle.right.swingMin, 1) + '°');
    const ankleRomM = mean([K.ankle.left.rom, K.ankle.right.rom]);
    if (isNum(ankleRomM) && ankleRomM > 55) { dropEv.push('ankle landmarks unstable — foot-drop screen unreliable'); dropEv.length = 0; }
    const dropStatus = (hasI('footDrop') || condProb('neuropathy') >= 35) ? 'Foot-drop pattern suggested — screening only' : (dropEv.length ? 'Mild plantarflexed swing noted' : 'Not supported in this recording');
    row('Peripheral neuropathy / dorsiflexor weakness (foot drop)', dropStatus,
      dropEv.length ? dropEv.join('; ') : (isNum(ankleRomM) && ankleRomM > 55 ? 'Ankle landmarks were unstable, so foot clearance could not be assessed reliably.' : 'Foot is dorsiflexed in swing on both sides.'),
      dropStatus.indexOf('Not supported') === 0 ? 'No action unless numbness, tingling or tripping are reported.' : 'Test ankle dorsiflexor power, sensation and vibration; screen for diabetes; consider nerve conduction study, AFO or functional electrical stimulation.', dropStatus.indexOf('Not supported') === 0 ? 'good' : 'warn');
    /* ataxia / cerebellar */
    const ataxStatus = (hasI('ataxic') || condProb('balance') >= 35) ? 'Variable/ataxic pattern suggested — screening only' : ((isNum(cv) && cv > 6) ? 'Mild variability noted' : 'Not supported in this recording');
    row('Cerebellar / vestibular ataxia & coordination', ataxStatus + (sub ? ' · low confidence' : ''),
      'Stride time CV ' + f(cv, 1) + ' %, stride length CV ' + f(va.strideLengthCV, 1) + ' %, double support ' + f(st.doubleSupportPct, 1) + ' %' + (sub ? '; camera/recording quality may add artificial variability' : ''),
      ataxStatus.indexOf('Not supported') === 0 ? 'No action unless dizziness, unsteadiness or incoordination are reported.' : 'Balance and neurological assessment; falls-prevention programme; check vision, proprioception, medication and alcohol.', ataxStatus.indexOf('Not supported') === 0 ? 'good' : 'warn');
    /* UMN / spasticity */
    const umnEv = [];
    if (hasI('stiffKnee')) umnEv.push('stiff-knee pattern');
    if (hasI('crouch')) umnEv.push('crouch pattern');
    if (hasI('footDrop')) umnEv.push('foot drop');
    if (hasI('hemiparetic')) umnEv.push('hemiparetic pattern');
    row('Upper motor neuron / spasticity pattern', umnEv.length >= 2 ? 'Features present — screening only' : umnEv.length === 1 ? 'Single feature' : 'Not supported in this recording',
      umnEv.length ? umnEv.join('; ') : 'No stiff-knee, crouch or foot-drop cluster.',
      umnEv.length >= 2 ? 'Physiotherapy/neurology review for tone, contracture and orthotic needs (e.g., AFO, botulinum toxin assessment).' : 'No specific action unless spasticity is known or suspected.', umnEv.length >= 2 ? 'warn' : 'good');
    /* general observations */
    let h = table(['Neurological screen', 'Status', 'Observed evidence', 'Suggested action'], rows);
    h += '<div class="callout"><b>General neurological observations:</b> ' + esc('Gait speed ' + f(speed, 2) + ' m/s, cadence ' + f(cad, 0) + ' steps/min, arm swing ' + f(armAbs * 100, 0) + ' cm (asymmetry ' + f(armAsym, 0) + ' %), stance asymmetry ' + f(sy.stanceAsymPct, 1) + ' %.' + (sub ? ' Screening quality was suboptimal, so neurological probabilities are dampened.' : '')) + '</div>';
    h += box('What to change / ideal neurological review', [
      'Red flags that need urgent medical review: sudden one-sided weakness or numbness, new speech or vision change, severe dizziness, repeated falls or new confusion.',
      'If any screen is positive, arrange a neurological examination (power, tone, reflexes, coordination, sensation) before starting advanced gait training.',
      'Ideal gait targets: symmetric stride and stance time (asymmetry < 10 %), arm swing 15–40 cm both sides, stride-time CV < 4 %, and clear foot lift in swing.',
      'Keep balance and coordination training 3 × week (tandem stance, single-leg stance, heel-to-toe walking).'
    ], 'warn');
    return { html: h, screens: rows };
  }

  /* ============================ PSYCHOLOGICAL ============================== */
  function psychological(a) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, tr = K.trunk, cl = a.clinical;
    const speed = st.speed_mps, cad = st.cadence_spm, ds = st.doubleSupportPct, cv = va.strideTimeCV, asym = sy.asymmetryPct;
    const imps = (cl.impressions || []).map(function (p) { return p.id; });
    const cautious = imps.indexOf('cautious') >= 0 || (isNum(speed) && speed < 0.85 && isNum(ds) && ds > 27);
    const festination = isNum(cad) && cad > 125 && isNum(speed) && speed < 0.9;
    const rows = [];
    function row(domain, finding, status, advice) { rows.push(['<b>' + esc(domain) + '</b>', esc(finding), chip(status, status.indexOf('Not') === 0 ? 'good' : 'warn'), esc(advice)]); }
    row('Fear of falling / walking confidence',
      cautious ? 'Cautious gait pattern: slow speed ' + f(speed, 2) + ' m/s, prolonged double support ' + f(ds, 1) + ' %, short steps. This can reflect fear of falling, low confidence or pain.' : 'Gait pattern does not show a clear cautious (fear-related) strategy.',
      cautious ? 'Review' : 'Not indicated',
      cautious ? 'Ask about falls in the last year and fear of falling (e.g., Falls Efficacy Scale–International). Graded exposure: walk with support on short distances, progress to busier environments. Balance exercises build confidence.' : 'Keep walking regularly; ask about fear of falling if symptoms change.');
    row('Anxiety / tension',
      (festination || (isNum(cv) && cv > 8)) ? 'Rapid or irregular stepping' + (festination ? ' (cadence ' + f(cad, 0) + ' steps/min)' : '') + (isNum(cv) ? ', stride-time variability ' + f(cv, 1) + ' %' : '') + '. Anxiety can speed up and destabilise walking.' : 'Steady rhythm without clear anxiety-related gait signs.',
      (festination || (isNum(cv) && cv > 8)) ? 'Review' : 'Not indicated',
      'Ask about worry, panic or stress. Teach slow breathing, paced walking with a metronome and relaxation before walking tasks. Consider validated anxiety screening (GAD-2/PHQ-4) by a clinician if concerns persist.');
    row('Mood / motivation',
      (isNum(speed) && speed < 0.7) ? 'Slow walking may accompany low mood, fatigue or deconditioning.' : 'No direct mood information in a gait video.',
      'Not measurable', 'Gait video cannot diagnose depression or low mood. Ask about mood, sleep, appetite and interest; use PHQ-9 if a clinician suspects depression; encourage pleasant daily activity and social walking.');
    row('Attention / dual-task ability',
      isNum(cv) && cv > 6 ? 'High stride-to-stride variability can increase when attention is divided.' : 'Gait rhythm is relatively consistent.',
      isNum(cv) && cv > 6 ? 'Review' : 'Not indicated',
      'Practise walking while talking or carrying a light object only after basic balance is good; assess dual-task cost formally if cognitive concerns exist.');
    row('Pain-related avoidance',
      isNum(asym) && asym > 15 ? 'Marked gait asymmetry (' + f(asym, 1) + ' %) can reflect pain avoidance (antalgic behaviour), where the person protects one limb.' : 'No marked protective asymmetry.',
      isNum(asym) && asym > 15 ? 'Review' : 'Not indicated',
      'Use a pain scale (0–10) and fear-avoidance questions. Address pain first; then graded weight-bearing and confidence-building on the affected limb.');
    row('Body image / social participation',
      'Not measurable from gait video. Note visible footwear/clothing and walking aid use; ask how walking limits work, family and social life.',
      'Not measurable', 'Discuss goals and participation (shopping, work, prayer, community walking). Refer to counselling if distress or social withdrawal is present.');
    let h = table(['Psychological / psychosocial domain', 'Observed gait clue', 'Status', 'Suggested change / support'], rows);
    h += box('What to change / ideal', [
      'Reassure: the report is a screening aid, not a psychological diagnosis.',
      'Set small walking goals and celebrate progress; 10–20 minutes of pleasant outdoor walking most days supports both mood and mobility.',
      'If fear of falling, low mood, anxiety or pain-related worry is significant, ask for referral to a clinical psychologist or counsellor.',
      'Ideal: comfortable walking speed ≥ 1.0 m/s without cautious short steps, steady rhythm (CV < 4 %) and no marked protective asymmetry.'
    ]);
    return { html: h, cautious: cautious, flags: rows };
  }

  /* ============================== SPECIALIZED ============================== */
  function specialized(a) {
    const cl = a.clinical, adv = a.advanced || {}, K = a.kinematics, st = a.spatiotemporal, sy = a.symmetry, va = a.variability, tr = K.trunk;
    const imps = (cl.impressions || []).map(function (p) { return p.id; });
    const hasI = function (id) { return imps.indexOf(id) >= 0; };
    const cur = (adv.conditions && adv.conditions.current) || [];
    const fut = (adv.conditions && adv.conditions.future) || [];
    const prob = function (arr, id) { const c = arr.find(function (x) { return x.id === id; }); return c ? c.probability : 0; };
    const rows = [];
    function row(area, status, evidence, whatToChange, tone) { rows.push(['<b>' + esc(area) + '</b>', chip(status, tone), esc(evidence), esc(whatToChange)]); }
    function add(area, present, some, evidence, advice, p) {
      const status = present ? 'Pattern consistent — screening' : (some ? 'Limited / possible features' : 'Not supported in this recording');
      row(area, status, evidence || 'No supporting feature above threshold.', advice, present ? 'warn' : (some ? 'info' : 'good'));
    }
    add('Stroke / hemiparesis', hasI('hemiparetic') || prob(cur, 'stroke') >= 35, (isNum(sy.asymmetryPct) && sy.asymmetryPct > 15) || (isNum(tr.armAsymPct) && tr.armAsymPct > 30), 'Asymmetry ' + f(sy.asymmetryPct, 1) + ' %, arm swing asymmetry ' + f(tr.armAsymPct, 0) + ' %, knee ROM symmetry ' + f(sy.kneeRomSI, 0) + '/100', 'Neurological assessment; neuro-rehabilitation; symmetry training; check blood pressure, glucose and lipids.');
    add('Parkinsonian / basal ganglia', hasI('parkinsonian') || prob(cur, 'parkinson') >= 35, (isNum(st.cadence_spm) && st.cadence_spm > 115) && (isNum(st.strideLength_m.mean / (a.calibration.heightM || 1.7)) && st.strideLength_m.mean / (a.calibration.heightM || 1.7) < 0.8), 'Cadence ' + f(st.cadence_spm, 0) + ', stride ' + f(st.strideLength_m.mean, 2) + ' m, arm swing ' + f(mean([tr.armLeft_m, tr.armRight_m]) * 100, 0) + ' cm, trunk lean ' + f(tr.leanMean, 1) + '°', 'Neurology review if symptoms are new; cueing-based gait training; fall-prevention; medication review by physician.');
    add('Peripheral neuropathy / foot drop', hasI('footDrop') || prob(cur, 'neuropathy') >= 35, (isNum(K.ankle.left.swingMin) && K.ankle.left.swingMin < -5) || (isNum(K.ankle.right.swingMin) && K.ankle.right.swingMin < -5), 'Swing ankle L ' + f(K.ankle.left.swingMin, 1) + '° / R ' + f(K.ankle.right.swingMin, 1) + '°', 'Screen diabetes and vitamin B12; test sensation and dorsiflexor power; consider AFO/FES; foot-care education.');
    add('Balance / ataxia / falls risk', cl.classification.fallRisk !== 'Low' || hasI('ataxic'), isNum(va.strideTimeCV) && va.strideTimeCV > 4, 'Fall risk ' + cl.classification.fallRisk + '; stride-time CV ' + f(va.strideTimeCV, 1) + ' %; double support ' + f(st.doubleSupportPct, 1) + ' %', 'Balance programme (3 ×/week), home hazard review, vision and medication review, walking aid assessment.');
    add('Knee osteoarthritis / patellofemoral overload', prob(cur, 'knee-oa') >= 30, isNum(mean([K.knee.left.rom, K.knee.right.rom])) && mean([K.knee.left.rom, K.knee.right.rom]) < 48, 'Knee ROM ' + f(K.knee.left.rom, 1) + '° L / ' + f(K.knee.right.rom, 1) + '° R; min ' + f(mean([K.knee.left.min, K.knee.right.min]), 1) + '°', 'Quadriceps strengthening, weight management, knee X-ray if painful, low-impact aerobic exercise (cycling, swimming).');
    add('Hip osteoarthritis / hip stiffness', prob(cur, 'hip-oa') >= 30, isNum(mean([K.hip.left.rom, K.hip.right.rom])) && mean([K.hip.left.rom, K.hip.right.rom]) < 30, 'Hip ROM ' + f(K.hip.left.rom, 1) + '° L / ' + f(K.hip.right.rom, 1) + '° R; extension ' + f(Math.abs(Math.min(0, mean([K.hip.left.min, K.hip.right.min]))), 1) + '°', 'Hip mobility and gluteal strengthening; orthopaedic hip review and imaging if pain/stiffness; walking aid if needed.');
    add('Sarcopenia / frailty / deconditioning', hasI('cautious') && isNum(st.speed_mps) && st.speed_mps < 0.8, (prob(cur, 'frailty') >= 30) || (isNum(st.speed_mps) && st.speed_mps < 1.0), 'Speed ' + f(st.speed_mps, 2) + ' m/s; stride ' + f(st.strideLength_m.mean, 2) + ' m; steps ' + st.steps, 'Resistance training 2–3 ×/week, protein 1.0–1.2 g/kg/day, vitamin D if deficient, 15–20 min daily walking.');
    add('Antalgic (pain-avoidance) gait', hasI('antalgic') || prob(cur, 'limb-pain') >= 30, isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8, 'Stance asymmetry ' + f(sy.stanceAsymPct, 1) + ' %; step length asymmetry ' + f(sy.stepAsymPct, 1) + ' %', 'Identify the painful limb; pain control; graded weight-bearing; orthopaedic/physiotherapy review; footwear review.');
    add('Lumbar / low-back dysfunction', prob(cur, 'lumbar') >= 30, isNum(tr.leanMean) && tr.leanMean > 10, 'Trunk lean ' + f(tr.leanMean, 1) + '°; hip extension ' + f(Math.abs(Math.min(0, mean([K.hip.left.min, K.hip.right.min]))), 1) + '°', 'Core and hip extensor strengthening, hip flexor stretching, posture re-education, spine review if pain radiates.');
    add('Limb-length difference / pelvic asymmetry', hasI('hemiparetic') && false, (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 15) && (isNum(tr.tiltMean) && tr.tiltMean > 5), 'Stance asymmetry ' + f(sy.stanceAsymPct, 1) + ' %; shoulder tilt ' + f(tr.tiltMean, 1) + '°', 'Measure true/apparent leg length; pelvic and hip assessment; shoe raise if confirmed by clinician.');
    add('Post-operative / post-injury rehabilitation', prob(cur, 'knee-history') >= 30 || prob(cur, 'quad') >= 30, isNum(mean([K.knee.left.rom, K.knee.right.rom])) && mean([K.knee.left.rom, K.knee.right.rom]) < 45, 'Knee ROM ' + f(K.knee.left.rom, 1) + '° L / ' + f(K.knee.right.rom, 1) + '° R; knee min ' + f(mean([K.knee.left.min, K.knee.right.min]), 1) + '°', 'Follow surgical protocol; progressive ROM, strength and gait symmetry work; monitor swelling and pain.');
    add('Older adult / falls prevention', (cl.classification.fallRisk === 'Moderate' || cl.classification.fallRisk === 'High') || (prob(cur, 'frailty') >= 30), isNum(st.speed_mps) && st.speed_mps < 1.0, 'Fall risk ' + cl.classification.fallRisk + '; speed ' + f(st.speed_mps, 2) + ' m/s; double support ' + f(st.doubleSupportPct, 1) + ' %', 'Otago-style home balance and strength programme, medication review, vision check, home safety, vitamin D.');
    let h = table(['Specialized clinical area', 'Screening status', 'Evidence from this recording', 'What to change / next step'], rows);
    h += '<p class="ext-note">Specialized clinical screens are decision-support prompts from gait video. They do not confirm or exclude any disease; a qualified clinician must examine the person and arrange tests.</p>';
    return { html: h, rows: rows };
  }

  /* ============================ APPEARANCE SECTION ========================= */
  function appearanceSection(a) {
    const ap = a.appearance;
    if (!ap) return '<div class="callout"><b>Appearance analysis:</b> Not available for this recording.</div>';
    const anth = ap.anthropometry || {}, col = ap.colours || {}, ft = ap.footwear || {}, sk = ap.skin || {}, der = ap.dermatology || {}, ey = ap.eyes || {};
    function swatch(c) { return c ? '<span class="ext-swatch" style="background:' + esc(c.hex) + '"></span>' + esc(c.name) + ' <span class="ext-hex">' + esc(c.hex) + '</span>' : '—'; }
    let h = '<h3 class="sub-h">Anthropometry & body build</h3>';
    h += table(['Measure', 'Estimate', 'How it is read'], [
      ['<b>Stature / weight used</b>', f(anth.heightM, 2) + ' m' + (isNum(anth.weightKg) ? ' · ' + f(anth.weightKg, 1) + ' kg' : ''), 'Height calibration from the form; weight optional.'],
      ['<b>Body mass index (BMI)</b>', isNum(anth.bmi) ? f(anth.bmi, 1) + ' kg/m²' : 'Not calculated (weight not entered)', isNum(anth.bmi) ? (anth.bmi < 18.5 ? 'Underweight range' : anth.bmi < 25 ? 'Healthy weight range' : anth.bmi < 30 ? 'Overweight range' : 'Obesity range') : 'Enter weight to get BMI.'],
      ['<b>Shoulder width (est.)</b>', isNum(anth.shoulderWidthM) ? f(anth.shoulderWidthM, 2) + ' m' : '—', 'Bi-acromial width from shoulder landmarks, scaled by height.'],
      ['<b>Hip width (est.)</b>', isNum(anth.hipWidthM) ? f(anth.hipWidthM, 2) + ' m' : '—', 'Width across the hips from hip landmarks, scaled by height.'],
      ['<b>Shoulder : hip ratio</b>', isNum(anth.shoulderToHipRatio) ? f(anth.shoulderToHipRatio, 2) : '—', 'About 1.0 = balanced; > 1.2 = shoulder-dominant (android-like); < 0.95 = hip-dominant (gynoid-like).'],
      ['<b>Hip height / leg length (est.)</b>', isNum(anth.hipHeightM) ? f(anth.hipHeightM, 2) + ' m' : '—', isNum(anth.legToHeightRatio) ? 'Proportion ' + f(anth.legToHeightRatio, 2) + ' × height (typical adult ~0.47–0.53).' : '—'],
      ['<b>Body build</b>', esc(anth.bodyBuild || 'Not measurable'), 'Wide-shoulder, average or slender frame from landmark widths.']
    ]);
    h += '<h3 class="sub-h">Visible appearance (from one clear video frame)</h3>';
    h += table(['Item', 'Visual finding', 'Suggested change / note'], [
      ['<b>Upper clothing</b>', swatch(col.upperClothing), col.contrast ? 'Contrast with background: ' + esc(col.contrast) + ' (' + esc(col.contrastValue) + '). ' + esc((ap.suggestions || [])[0] || '') : 'Wear a contrasting top for clear tracking.'],
      ['<b>Lower clothing / trousers</b>', swatch(col.lowerClothing), 'Colour and contrast against the floor help landmark tracking of knees and ankles.'],
      ['<b>Hair</b>', swatch(col.hair), 'Hair colour only; hair style is not assessed.'],
      ['<b>Footwear</b>', swatch(col.shoes), esc((ft.type || '') + (ft.heel ? ' · ' + ft.heel : '') + (isNum(ft.heelLiftCm) ? ' (heel–toe height difference ' + f(ft.heelLiftCm, 1) + ' cm)' : '') + '. ' + (ft.note || ''))],
      ['<b>Apparent skin tone</b>', sk.hex ? '<span class="ext-swatch" style="background:' + esc(sk.hex) + '"></span>' + esc(sk.tone) + ' (' + esc(sk.hex) + ') · broad group ' + esc(sk.group) : 'Not readable', esc((sk.note || '') + ' Lighting, white balance and compression change apparent colour.')],
      ['<b>Background</b>', swatch(col.background), 'Plain, contrasting background gives the cleanest pose tracking.'],
      ['<b>Dermatology (visible skin)</b>', esc((der.skinEvenness || 'Not assessed')), esc((der.visibility || '') + ' ' + (der.note || ''))],
      ['<b>Eye region</b>', esc(ey.detected ? 'Face/eye landmarks visible' : 'Not clearly visible'), esc((ey.finding || '') + ' ' + (ey.suggestion || ''))]
    ]);
    h += box('What to change / ideal appearance for gait assessment', ap.suggestions || []);
    h += box('Limits of this section', ap.notes || [], 'warn');
    h += '<p class="ext-note"><b>Anthropological note:</b> shoulder width, hip width and body build are estimates from video landmarks, useful for describing body proportions and hip/shape pattern. They are not a substitute for physical anthropometry (stadiometer, tape measure, calipers) or clinical assessment.</p>';
    return { html: h };
  }

  /* ============================ CLINICAL GENERAL =========================== */
  function clinicalGeneral(a) {
    const cl = a.clinical, st = a.spatiotemporal, adv = a.advanced || {};
    const fc = cl.flagCounts || {};
    let items = [];
    items.push('Gait Health Score ' + cl.classification.score + '/100 — ' + cl.classification.label.toLowerCase() + '.');
    items.push('Findings: ' + (cl.flags.length) + ' (' + (fc.mild || 0) + ' mild, ' + (fc.moderate || 0) + ' moderate, ' + (fc.severe || 0) + ' severe).');
    items.push('Walking speed ' + f(st.speed_mps, 2) + ' m/s; cadence ' + f(st.cadence_spm, 0) + ' steps/min; fall risk ' + cl.classification.fallRisk.toLowerCase() + '.');
    if (adv.headline && adv.headline.length) items = items.concat(adv.headline);
    let h = box('General clinical summary', items);
    const groups = ((adv.conditions && adv.conditions.current) || []).slice(0, 5);
    if (groups.length) {
      h += '<h3 class="sub-h">Current potential conditions (screening probabilities)</h3>' + table(['Condition', 'Probability', 'Suggested action'], groups.map(function (c) { return ['<b>' + esc(c.condition) + '</b>', f(c.probability, 0) + ' %', esc(c.action || 'Confirm clinically.')]; }));
    }
    h += box('Clinical red flags to check', [
      'Sudden new one-sided weakness, numbness, facial droop or speech difficulty — seek emergency care.',
      'New foot drop, progressive weakness or repeated falls — prompt neurological/medical review.',
      'Chest pain, breathlessness or severe pain on walking — stop and seek medical advice.',
      'Any moderate or severe finding should be confirmed by physical examination before treatment decisions.'
    ], 'warn');
    h += box('What to change / ideal', [
      'Use the top 1–2 moderate/severe findings as treatment priorities for the next 4–6 weeks.',
      'Re-assess with the same video set-up and compare speed, stride length, symmetry and Gait Health Score.',
      'Ideal targets: speed 1.0–1.6 m/s, symmetric stride (< 10 %), knee swing flexion 50–72°, ankle dorsiflexion 5–18°, double support 18–26 %.'
    ]);
    return { html: h };
  }

  /* ================================ EVALUATE =============================== */
  function evaluate(a) {
    const physio = physiotherapy(a);
    const kines = kinesiology(a);
    const biomech = biomechanics(a);
    const hip = hipAnalysis(a);
    const glute = gluteStrength(a);
    const neuro = neurological(a);
    const psych = psychological(a);
    const spec = specialized(a);
    const appHtml = appearanceSection(a);
    const gen = clinicalGeneral(a);
    const sugg = {};
    ['spatiotemporal', 'cycle', 'kinematics', 'symmetry', 'findings', 'deviations', 'future', 'prior', 'other', 'recommendations'].forEach(function (k) { sugg[k] = suggestionBox(k, a); });
    return {
      html: {
        physiotherapy: sec(8, 'Physiotherapy, Rehabilitation & Action Plan', 'Impairment-based plan with targets, phases and a home programme.', physio.html),
        kinesiology: '<h3 class="sub-h">Muscle length, tension & action (kinesiology)</h3>' + kines.html,
        biomechanics: '<h3 class="sub-h">Kinetic chain, loading & energy biomechanics</h3>' + biomech.html,
        hip: '<h3 class="sub-h">Hip body-shape type & hip analysis</h3>' + hip.html,
        hipRaw: hip.html,
        glute: sec(18, 'Gluteal Muscle Strength Analysis', 'Video-based estimates for gluteus medius and gluteus maximus with exercises.', glute.html),
        neurological: sec(17, 'Neurological Analysis', 'Rule-based neurological screening from gait features.', neuro.html),
        psychological: sec(19, 'Psychological & Psychosocial Analysis', 'Gait clues for fear of falling, anxiety, mood and participation.', psych.html),
        specialized: sec(20, 'Specialized Clinical Analysis', 'Condition-focused screening across neurological, orthopaedic and geriatric areas.', spec.html),
        appearance: sec(21, 'Appearance, Clothing, Footwear, Dermatological & Anthropological Analysis', 'Visual estimates from the recording frame and body proportions.', appHtml.html),
        clinicalGeneral: gen.html,
        suggestions: sugg
      },
      data: {
        physiotherapy: { problems: physio.problems, goals: physio.goals, plan: physio.plan, home: physio.home },
        kinesiology: kines.rows, biomechanics: biomech.rows,
        hip: { type: hip.type, why: hip.why, ratios: hip.ratios },
        glute: { medius: glute.medius, maximus: glute.maximus, mediusGrade: glute.mediusGrade, maximusGrade: glute.maximusGrade },
        neurological: neuro.screens, psychological: psych.flags,
        specialized: spec.rows, appearance: a.appearance || null
      }
    };
  }

  global.GaitExtended = { evaluate: evaluate, suggestionsFor: suggestionsFor, suggestionBox: suggestionBox };
})(typeof window !== 'undefined' ? window : globalThis);
