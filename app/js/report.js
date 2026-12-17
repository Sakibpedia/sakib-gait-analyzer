/* ============================================================================
 * Sakib Gait Analyzer — report.js
 * Renders the "Sakib Gait Report" and exports it (PDF / JSON / CSV / print).
 * © 2026 S M Nazmuz Sakib. Inspired by the undergraduate thesis of
 * S M Nazmuz Sakib — "Comparing Artificial Intelligence Models for Video-Based
 * Gait and Movement Pattern Analysis".
 * ========================================================================== */
(function (global) {
  'use strict';

  function brand() { return global.SAKIB_BRAND || { appName: 'Sakib Gait Analyzer', reportName: 'Sakib Gait Report', copyright: '© 2026 S M Nazmuz Sakib. All rights reserved.', inspired: 'Inspired by the undergraduate thesis of S M Nazmuz Sakib.', logo: '' }; }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function f(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 2 : d) : '—'; }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pct(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 1 : d) + ' %' : '—'; }
  function deg(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 1 : d) + '°' : '—'; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function ts(t) { return isNum(t) ? Number(t).toFixed(2) + ' s' : '—'; }
  function fmtDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return String(iso || ''); }
  }
  function safeFile(s) { return String(s || '').replace(/[^a-z0-9_\-]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'Participant'; }

  /* ----------------------------- normal-range rows -------------------------- */
  function normRows(a) {
    const st = a.spatiotemporal, H = a.calibration.heightM || 1.70;
    return [
      { label: 'Gait speed', value: st.speed_mps, unit: 'm/s', min: 0, max: 2.0, lo: 1.0, hi: 1.6, decimals: 2 },
      { label: 'Cadence', value: st.cadence_spm, unit: 'steps/min', min: 40, max: 160, lo: 90, hi: 125, decimals: 0 },
      { label: 'Stride length', value: st.strideLength_m.mean, unit: 'm', min: 0, max: 2.2, lo: 0.74 * H, hi: 0.92 * H, decimals: 2 },
      { label: 'Step length', value: st.stepLength_m.mean, unit: 'm', min: 0, max: 1.1, lo: 0.37 * H, hi: 0.46 * H, decimals: 2 },
      { label: 'Double support', value: st.doubleSupportPct, unit: '%', min: 0, max: 45, lo: 18, hi: 26, decimals: 1 },
      { label: 'Stride time variability', value: a.variability.strideTimeCV, unit: '%', min: 0, max: 12, lo: 0, hi: 4, decimals: 1 }
    ];
  }

  /* --------------------------- shared small builders ------------------------ */
  function infoItem(label, value) {
    return '<div class="kv"><div class="kv-l">' + esc(label) + '</div><div class="kv-v">' + value + '</div></div>';
  }
  function sevChip(s) { return '<span class="chip chip-' + s + '">' + cap(s) + '</span>'; }
  function evList(evidence) {
    if (!evidence || !evidence.length) return '';
    return '<ul class="ev-list">' + evidence.map(function (e) {
      return '<li>' + esc(e.text) + (isNum(e.time) ? ' <span class="tstamp">t = ' + ts(e.time) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function probBar(p, tone) {
    return '<div class="prob"><div class="prob-track"><div class="prob-fill prob-' + (tone || 'cur') + '" style="width:' + Math.max(2, Math.min(100, p)) + '%"></div></div><b>' + p + '%</b></div>';
  }
  function condCard(r, opts) {
    opts = opts || {};
    let h = '<div class="cond-card cond-' + r.group + '">';
    h += '<div class="cond-head"><div class="cond-name">' + esc(r.condition) + '</div>' + probBar(r.probability, r.group) + '</div>';
    if (r.evidence && r.evidence.length) h += '<div class="cond-lab">Supporting evidence</div>' + evList(r.evidence);
    h += '<div class="cond-row"><span class="cond-k">Why</span><span>' + esc(r.reason) + '</span></div>';
    if (r.timeframe) h += '<div class="cond-row"><span class="cond-k">If unchanged</span><span>' + esc(r.timeframe) + '</span></div>';
    if (r.question) h += '<div class="cond-row"><span class="cond-k">Ask / confirm</span><span>' + esc(r.question) + '</span></div>';
    if (r.action) h += '<div class="cond-row"><span class="cond-k">' + (opts.actionLabel || 'Suggested action') + '</span><span>' + esc(r.action) + '</span></div>';
    h += '</div>';
    return h;
  }

  /* ---------------------------------- render -------------------------------- */
  function buildHTML(a, patient, options) {
    options = options || {};
    patient = patient || {};
    const B = brand();
    const cl = a.clinical, st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, q = a.quality, cal = a.calibration;
    const adv = a.advanced || { deviations: [], conditions: { current: [], underlying: [], future: [], prior: [] }, biomechanics: [], kinesiology: [], orthopaedics: [], otherFactors: [], headline: [] };
    const cls = cl.classification;
    const reportId = options.reportId || a.reportId || 'SGR-' + String(Date.now()).slice(-8);
    const generated = options.generatedAt || new Date().toISOString();
    const H = cal.heightM || 1.70;
    const pName = patient.name || 'Participant';
    const figs = options.figures || a.figures || [];
    const logoImg = '<img class="rpt-logo-img" alt="Sakib Gait Analyzer logo" src="' + (B.logo || 'assets/logo.png') + '">';
    const sevOrder = { severe: 0, moderate: 1, mild: 2, info: 3 };
    const sortedFlags = cl.flags.slice().sort(function (x, y) { return sevOrder[x.severity] - sevOrder[y.severity]; });
    const ext = (global.GaitExtended && typeof global.GaitExtended.evaluate === 'function') ? global.GaitExtended.evaluate(a) : null;
    const sugg = function (key) { return ext && ext.html.suggestions && ext.html.suggestions[key] ? ext.html.suggestions[key] : ''; };
    const mp = a.multiPerson || null;

    let h = '';
    h += '<div class="rpt" id="sakibReport">';

    /* =============================== HEADER ================================ */
    h += '<div class="rpt-head"><div class="rpt-brand"><div class="rpt-logo">' + logoImg + '</div><div><div class="rpt-app">' + esc(B.appName) + '</div><div class="rpt-sub">AI Video-Based Gait &amp; Movement Pattern Analysis</div></div></div>' +
      '<div class="rpt-title"><h1>' + esc(B.reportName || 'Sakib Gait Report') + '</h1><div class="rpt-id">Report No. <b>' + esc(reportId) + '</b> &nbsp;·&nbsp; Generated ' + esc(fmtDate(generated)) + '</div><div class="rpt-by">© 2026 S M Nazmuz Sakib · Inspired by the undergraduate thesis of S M Nazmuz Sakib</div></div></div>';

    /* ====================== 1. patient & session =========================== */
    h += '<section class="sec"><h2><span class="sec-no">1</span>Patient &amp; Session Information</h2><div class="info-grid">';
    h += infoItem('Name', esc(pName));
    h += infoItem('Patient ID', esc(patient.pid || '—'));
    h += infoItem('Age / Sex', (patient.age ? esc(patient.age) + ' yr' : '—') + ' / ' + esc(patient.sex || '—'));
    h += infoItem('Height / Weight', (patient.heightCm ? esc(patient.heightCm) + ' cm' : f(H * 100, 0) + ' cm (calibration)') + ' / ' + (patient.weightKg ? esc(patient.weightKg) + ' kg' : '—'));
    h += infoItem('Primary diagnosis', esc(patient.diagnosis || '—'));
    h += infoItem('Affected side', esc(patient.affectedSide || '—'));
    h += infoItem('Assistive device', esc(patient.assistiveDevice || 'None reported'));
    h += infoItem('Clinician / Assessor', esc(patient.clinician || '—'));
    h += '</div><div class="info-grid info-grid-2">';
    h += infoItem('Recording', esc(a.input.type === 'camera' ? 'Live camera capture' : (a.input.fileName || 'Uploaded video')) + (a.input.width ? ' · ' + a.input.width + '×' + a.input.height : ''));
    h += infoItem('Duration analysed', f(a.input.duration || cal.walkDuration_s, 1) + ' s &nbsp;·&nbsp; ' + a.input.frameCount + ' frames @ ' + f(a.input.fps, 0) + ' fps');
    h += infoItem('Calibration', esc(cal.method) + ' · walker direction ' + (cal.facing > 0 ? 'left → right' : 'right → left'));
    h += infoItem('Pose engine', esc(a.engine));
    h += '</div>';
    if (patient.notes) h += '<div class="note-box"><b>Clinical notes:</b> ' + esc(patient.notes) + '</div>';
    if (mp && mp.count > 1) {
      h += '<div class="note-box"><b>Multiple people detected (' + mp.count + '):</b> the main report analyses the person with the most clearly tracked frames (' + esc(mp.mainFrames) + ' frames). ' + (mp.others && mp.others.length ? mp.others.length + ' other walking person(s) were analysed separately and saved to History: ' + mp.others.map(function (o) { return esc(o.label || 'Person') + ' (' + esc(o.reportId || '') + ', ' + esc(o.frames) + ' frames, speed ' + f(o.speed, 2) + ' m/s, score ' + esc(o.score) + '/100)'; }).join('; ') + '.' : 'Other people in the video had too few walking frames for separate analysis.') + '</div>';
    }
    /* document control */
    h += '<div class="doc-ctrl"><div class="dc-t">Document control</div><div class="dc-grid">';
    h += '<div><span>Report No.</span><b>' + esc(reportId) + '</b></div>';
    h += '<div><span>Report</span><b>' + esc(B.reportName || 'Sakib Gait Report') + ' v' + esc(options.appVersion || (a.meta && a.meta.version) || '2.0.0') + '</b></div>';
    h += '<div><span>Issued</span><b>' + esc(fmtDate(generated)) + '</b></div>';
    h += '<div><span>Findings / Figures</span><b>' + sortedFlags.length + ' findings · ' + figs.length + ' annotated images</b></div>';
    h += '<div><span>Analysed by</span><b>' + esc(B.appName || 'Sakib Gait Analyzer') + ' (on-device)</b></div>';
    h += '<div><span>Copyright</span><b>© 2026 S M Nazmuz Sakib</b></div>';
    h += '</div></div>';
    h += '</section>';

    /* ========================= 2. executive summary ======================== */
    h += '<section class="sec"><h2><span class="sec-no">2</span>Executive Summary</h2>';
    h += '<div class="exec"><div class="exec-left">';
    h += '<div class="banner ' + (cls.isNormal ? 'banner-good' : 'banner-bad') + '"><div class="banner-ico">' + (cls.isNormal ? '✓' : '!') + '</div><div><div class="banner-title">' + esc(cls.label) + '</div><div class="banner-sub">Probability of abnormal gait: <b>' + cls.abnormalProbability + '%</b> &nbsp;·&nbsp; Analysis confidence: <b>' + esc(q.confidence) + '</b> &nbsp;·&nbsp; Screening quality: <b>' + esc(q.screeningQuality || 'Good') + '</b></div></div></div>';
    if (q.screeningIssues && q.screeningIssues.length) {
      h += '<div class="callout callout-warn"><b>Screening quality note:</b> ' + q.screeningIssues.map(function (s) { return esc(s); }).join(' ') + '</div>';
    }
    h += '<div class="exec-badges">' +
      '<div class="eb"><span>Fall risk</span><b class="' + (cls.fallRisk === 'Low' ? 't-good' : cls.fallRisk === 'Moderate' ? 't-warn' : 't-bad') + '">' + esc(cls.fallRisk) + '</b></div>' +
      '<div class="eb"><span>Leading impression</span><b>' + esc(cls.impressionTop) + '</b></div>' +
      '<div class="eb"><span>Symmetry index</span><b>' + f(sy.index, 1) + ' / 100</b></div>' +
      '<div class="eb"><span>Gait cycles analysed</span><b>' + q.cyclesTotal + ' (' + st.steps + ' steps)</b></div>' +
      '</div>';
    h += '<p class="lead">' + esc(cl.narrative.summary) + '</p>';
    if (adv.headline && adv.headline.length) {
      h += '<div class="headline-box"><div class="hb-t">Advanced clinical reasoning — key points</div><ul>' + adv.headline.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    }
    h += '</div><div class="exec-right">';
    h += '<canvas id="chartRing" class="ring"></canvas>';
    h += '<div class="exec-findings"><b>' + cl.flags.length + '</b> clinical finding' + (cl.flags.length === 1 ? '' : 's') + ' · <span class="t-mild">' + cl.flagCounts.mild + ' mild</span> · <span class="t-warn">' + cl.flagCounts.moderate + ' moderate</span> · <span class="t-bad">' + cl.flagCounts.severe + ' severe</span></div>';
    if (options.snapshot && !figs.length) h += '<img class="snap" alt="Annotated pose capture" src="' + options.snapshot + '">';
    h += '</div></div>';
    /* KPI cards */
    h += '<div class="kpi-grid">';
    function kpi(label, value, unit, ref, tone) {
      return '<div class="kpi ' + (tone ? 'kpi-' + tone : '') + '"><div class="kpi-l">' + label + '</div><div class="kpi-v">' + value + '<span>' + unit + '</span></div><div class="kpi-r">Ref ' + ref + '</div></div>';
    }
    function tone(v, lo, hi) { if (!isNum(v)) return ''; return v < lo ? 'low' : (v > hi ? 'high' : 'ok'); }
    h += kpi('Gait speed', f(st.speed_mps, 2), 'm/s', '1.0–1.6', tone(st.speed_mps, 1.0, 1.6));
    h += kpi('Cadence', f(st.cadence_spm, 0), 'steps/min', '90–125', tone(st.cadence_spm, 90, 125));
    h += kpi('Stride length', f(st.strideLength_m.mean, 2), 'm', f(0.74 * H, 2) + '–' + f(0.92 * H, 2), tone(st.strideLength_m.mean, 0.74 * H, 0.92 * H));
    h += kpi('Step length', f(st.stepLength_m.mean, 2), 'm', f(0.37 * H, 2) + '–' + f(0.46 * H, 2), tone(st.stepLength_m.mean, 0.37 * H, 0.46 * H));
    h += kpi('Stride time', f(st.strideTime_s.mean, 2), 's', '0.85–1.30', tone(st.strideTime_s.mean, 0.85, 1.30));
    h += kpi('Stride Symmetry Index', f(sy.ssi, 2), 'L / R', '0.90–1.10', tone(sy.ssi, 0.90, 1.10));
    h += '</div></section>';

    /* ========================== 3. spatiotemporal ========================== */
    h += '<section class="sec"><h2><span class="sec-no">3</span>Spatiotemporal Analysis</h2>';
    h += '<div class="chart-box"><div class="chart-t">Walking speed over time (hip-relative 3D, smoothed)</div><canvas id="chartSpeed"></canvas></div>';
    h += '<div class="chart-box"><div class="chart-t">Patient values against adult reference ranges</div><canvas id="chartNorm"></canvas></div>';
    h += '<table class="data-table"><thead><tr><th>Parameter</th><th>Left</th><th>Right</th><th>Mean / Overall</th><th>Reference</th></tr></thead><tbody>';
    h += '<tr><td>Stride length (m)</td><td>' + f(st.strideLength_m.left, 2) + '</td><td>' + f(st.strideLength_m.right, 2) + '</td><td><b>' + f(st.strideLength_m.mean, 2) + '</b></td><td>' + f(0.74 * H, 2) + '–' + f(0.92 * H, 2) + '</td></tr>';
    h += '<tr><td>Step length (m) <span class="td-sub">L→R / R→L</span></td><td>' + f(st.stepLength_m.LR, 2) + '</td><td>' + f(st.stepLength_m.RL, 2) + '</td><td><b>' + f(st.stepLength_m.mean, 2) + '</b></td><td>' + f(0.37 * H, 2) + '–' + f(0.46 * H, 2) + '</td></tr>';
    h += '<tr><td>Stride time (s)</td><td>' + f(st.strideTime_s.left, 2) + '</td><td>' + f(st.strideTime_s.right, 2) + '</td><td><b>' + f(st.strideTime_s.mean, 2) + '</b> ± ' + f(st.strideTime_s.sd, 2) + '</td><td>0.85–1.30</td></tr>';
    h += '<tr><td>Step time (s)</td><td colspan="2" class="td-c">—</td><td><b>' + f(st.stepTime_s.mean, 2) + '</b> ± ' + f(st.stepTime_s.sd, 2) + '</td><td>0.43–0.65</td></tr>';
    h += '<tr><td>Gait speed (m/s)</td><td colspan="2" class="td-c">' + f(st.distance_m, 2) + ' m covered in ' + f(st.walkDuration_s, 1) + ' s</td><td><b>' + f(st.speed_mps, 2) + '</b> (' + f(st.speed_kmh, 1) + ' km/h)</td><td>1.00–1.60</td></tr>';
    h += '<tr><td>Cadence (steps/min)</td><td colspan="2" class="td-c">' + st.steps + ' steps observed</td><td><b>' + f(st.cadence_spm, 1) + '</b></td><td>90–125</td></tr>';
    h += '</tbody></table>';
    h += '<p class="tbl-note">Step length is the 3D distance between the two ankles at heel strike, measured relative to the hip (so it is not affected by camera panning or a moving camera); stride length is the sum of the two steps in a gait cycle; walking speed = step length × cadence ÷ 60. Reference values apply to comfortable adult walking.</p>';
    h += sugg('spatiotemporal');
    h += '</section>';

    /* ============================ 4. phases =============================== */
    h += '<section class="sec"><h2><span class="sec-no">4</span>Gait Cycle &amp; Phase Analysis</h2>';
    h += '<div class="chart-box"><div class="chart-t">Stance and swing phase composition per limb</div><canvas id="chartPhase"></canvas></div>';
    h += '<table class="data-table"><thead><tr><th>Phase parameter</th><th>Left</th><th>Right</th><th>Overall</th><th>Reference</th></tr></thead><tbody>';
    h += '<tr><td>Stance phase (%)</td><td>' + f(st.stancePct.left, 1) + '</td><td>' + f(st.stancePct.right, 1) + '</td><td>' + f(isNum(st.stancePct.left) && isNum(st.stancePct.right) ? (st.stancePct.left + st.stancePct.right) / 2 : NaN, 1) + '</td><td>56–64</td></tr>';
    h += '<tr><td>Swing phase (%)</td><td>' + f(st.swingPct.left, 1) + '</td><td>' + f(st.swingPct.right, 1) + '</td><td>' + f(isNum(st.swingPct.left) && isNum(st.swingPct.right) ? (st.swingPct.left + st.swingPct.right) / 2 : NaN, 1) + '</td><td>36–44</td></tr>';
    h += '<tr><td>Stance time (s)</td><td>' + f(st.stanceTime_s.left, 2) + '</td><td>' + f(st.stanceTime_s.right, 2) + '</td><td>' + f(isNum(st.stanceTime_s.left) && isNum(st.stanceTime_s.right) ? (st.stanceTime_s.left + st.stanceTime_s.right) / 2 : NaN, 2) + '</td><td>—</td></tr>';
    h += '<tr><td>Swing time (s)</td><td>' + f(st.swingTime_s.left, 2) + '</td><td>' + f(st.swingTime_s.right, 2) + '</td><td>' + f(isNum(st.swingTime_s.left) && isNum(st.swingTime_s.right) ? (st.swingTime_s.left + st.swingTime_s.right) / 2 : NaN, 2) + '</td><td>—</td></tr>';
    h += '<tr><td>Single support (% of cycle)</td><td>' + f(st.singleSupportPct.left, 1) + '</td><td>' + f(st.singleSupportPct.right, 1) + '</td><td>' + f(isNum(st.singleSupportPct.left) && isNum(st.singleSupportPct.right) ? (st.singleSupportPct.left + st.singleSupportPct.right) / 2 : NaN, 1) + '</td><td>≈ 38–42</td></tr>';
    h += '<tr><td>Double support (% of cycle)</td><td colspan="2" class="td-c">both feet on ground</td><td><b>' + f(st.doubleSupportPct, 1) + '</b></td><td>18–26</td></tr>';
    h += '<tr><td>Complete gait cycles</td><td>' + q.cyclesLeft + '</td><td>' + q.cyclesRight + '</td><td><b>' + q.cyclesTotal + '</b></td><td>≥ 3 recommended</td></tr>';
    h += '</tbody></table>';
    h += sugg('cycle');
    h += '</section>';

    /* ========================== 5. kinematics ============================== */
    h += '<section class="sec"><h2><span class="sec-no">5</span>Kinematic Analysis <span class="h2-sub">sagittal plane joint angles across the gait cycle</span></h2>';
    h += '<div class="chart-box"><div class="chart-t">Hip flexion / extension (°) — 0% = heel strike</div><canvas id="chartHip"></canvas></div>';
    h += '<div class="chart-box"><div class="chart-t">Knee flexion (°) — 0% = heel strike</div><canvas id="chartKnee"></canvas></div>';
    h += '<div class="chart-box"><div class="chart-t">Ankle dorsiflexion (+) / plantarflexion (−) (°) — 0% = heel strike</div><canvas id="chartAnkle"></canvas></div>';
    const kL = K.knee.left, kR = K.knee.right, hL = K.hip.left, hR = K.hip.right, aL = K.ankle.left, aR = K.ankle.right;
    function jrow(name, l, r, ref) { return '<tr><td>' + name + '</td><td>' + deg(l) + '</td><td>' + deg(r) + '</td><td>' + ref + '</td></tr>'; }
    h += '<table class="data-table"><thead><tr><th>Joint metric</th><th>Left</th><th>Right</th><th>Reference</th></tr></thead><tbody>';
    h += '<tr class="row-group"><td colspan="4">HIP</td></tr>';
    h += jrow('Peak flexion', hL.max, hR.max, '20–40°');
    h += jrow('Peak extension', isNum(hL.min) ? Math.abs(Math.min(0, hL.min)) : NaN, isNum(hR.min) ? Math.abs(Math.min(0, hR.min)) : NaN, '5–20°');
    h += jrow('Total range of motion (ROM)', hL.rom, hR.rom, '30–50°');
    h += jrow('Flexion at heel strike', hL.atHS, hR.atHS, '20–35°');
    h += '<tr class="row-group"><td colspan="4">KNEE</td></tr>';
    h += jrow('Flexion at heel strike', kL.atHS, kR.atHS, '0–15°');
    h += jrow('Peak flexion in stance', kL.peakStance, kR.peakStance, '12–28°');
    h += jrow('Peak flexion in swing', kL.peakSwing, kR.peakSwing, '50–72°');
    h += jrow('Minimum angle (extension)', kL.min, kR.min, '0–10° (negative = hyperextension)');
    h += jrow('Total range of motion (ROM)', kL.rom, kR.rom, '48–72°');
    h += '<tr class="row-group"><td colspan="4">ANKLE</td></tr>';
    h += jrow('Peak dorsiflexion', aL.dorsiMax, aR.dorsiMax, '5–18°');
    h += jrow('Peak plantarflexion (push-off)', aL.plantarMax, aR.plantarMax, '8–22°');
    h += jrow('Dorsiflexion at heel strike', aL.atHS, aR.atHS, '−2° to +5°');
    h += jrow('Angle at toe-off', aL.atTO, aR.atTO, 'Plantarflexed 10–20°');
    h += jrow('Minimum angle in swing', aL.swingMin, aR.swingMin, '≥ 0° (no foot drop)');
    h += jrow('Total range of motion (ROM)', aL.rom, aR.rom, '20–38°');
    h += '</tbody></table>';
    h += '<p class="tbl-note">Definitions: hip flexion = angle between trunk and thigh (0° = upright standing); knee flexion = 180° minus the thigh–shank angle (0° = straight); ankle = deviation from the 90° shank–foot angle (positive = dorsiflexion, negative = plantarflexion). Values are derived from 3D world landmarks (metres, origin at the hip) projected onto the walking sagittal plane, filtered with a zero-lag 4th-order Butterworth low-pass filter (6 Hz cutoff at normal frame rates) and averaged over complete gait cycles.</p>';
    h += '<table class="data-table"><thead><tr><th>Posture, trunk &amp; arm swing</th><th>Value</th><th>Reference</th><th>Interpretation</th></tr></thead><tbody>';
    const tr = K.trunk;
    function prow(name, v, ref, ok) { return '<tr><td>' + name + '</td><td><b>' + v + '</b></td><td>' + ref + '</td><td>' + (ok === null ? '—' : ok ? '<span class="t-good">Within range</span>' : '<span class="t-warn">Outside range</span>') + '</td></tr>'; }
    h += prow('Mean trunk lean (forward +)', deg(tr.leanMean), '−3° to 10°', isNum(tr.leanMean) ? (tr.leanMean > -4 && tr.leanMean <= 10) : null);
    h += prow('Mean shoulder tilt', deg(tr.tiltMean), '< 5°', isNum(tr.tiltMean) ? tr.tiltMean <= 5 : null);
    h += prow('Vertical pelvis oscillation', isNum(tr.oscillation_m) ? f(tr.oscillation_m * 100, 1) + ' cm' : '—', '2–6 cm', isNum(tr.oscillation_m) ? (tr.oscillation_m >= 0.02 && tr.oscillation_m <= 0.06) : null);
    h += prow('Arm swing amplitude (L / R)', f(tr.armLeft_m * 100, 1) + ' / ' + f(tr.armRight_m * 100, 1) + ' cm', '15–40 cm', isNum(tr.armLeft_m) ? (tr.armLeft_m >= 0.15 || tr.armRight_m >= 0.15) : null);
    h += prow('Arm swing asymmetry', pct(tr.armAsymPct), '< 25 %', isNum(tr.armAsymPct) ? tr.armAsymPct <= 25 : null);
    h += '</tbody></table>';
    h += sugg('kinematics');
    h += '</section>';

    /* ==================== 6. symmetry, variability, profile =============== */
    h += '<section class="sec"><h2><span class="sec-no">6</span>Symmetry, Variability &amp; Gait Profile</h2>';
    h += '<div class="chart-box"><div class="chart-t">Left vs right limb comparison</div><canvas id="chartSym"></canvas></div>';
    h += '<div class="two-col"><div class="col-wide"><table class="data-table"><thead><tr><th>Symmetry &amp; variability index</th><th>Value</th><th>Interpretation</th></tr></thead><tbody>';
    function srow(name, valTxt, interp, cls2) { return '<tr><td>' + name + '</td><td><b>' + valTxt + '</b></td><td>' + (cls2 ? '<span class="' + cls2 + '">' + interp + '</span>' : interp) + '</td></tr>'; }
    h += srow('Stride Symmetry Index (SSI, L/R)', f(sy.ssi, 2), isNum(sy.ssi) ? (Math.abs(sy.ssi - 1) <= 0.10 ? 'Symmetric' : Math.abs(sy.ssi - 1) <= 0.15 ? 'Mild asymmetry' : Math.abs(sy.ssi - 1) <= 0.25 ? 'Moderate asymmetry' : 'Marked asymmetry') : '—', null);
    h += srow('Stride length asymmetry', pct(sy.asymmetryPct), isNum(sy.asymmetryPct) ? (sy.asymmetryPct <= 10 ? 'Within range (< 10 %)' : 'Asymmetric') : '—', isNum(sy.asymmetryPct) ? (sy.asymmetryPct <= 10 ? 't-good' : 't-warn') : '');
    h += srow('Step length asymmetry', pct(sy.stepAsymPct), isNum(sy.stepAsymPct) ? (sy.stepAsymPct <= 10 ? 'Within range (< 10 %)' : 'Asymmetric') : '—', isNum(sy.stepAsymPct) ? (sy.stepAsymPct <= 10 ? 't-good' : 't-warn') : '');
    h += srow('Stance time asymmetry', pct(sy.stanceAsymPct), isNum(sy.stanceAsymPct) ? (sy.stanceAsymPct <= 8 ? 'Within range (< 8 %)' : 'Asymmetric') : '—', isNum(sy.stanceAsymPct) ? (sy.stanceAsymPct <= 8 ? 't-good' : 't-warn') : '');
    h += srow('Swing time asymmetry', pct(sy.swingAsymPct), isNum(sy.swingAsymPct) ? (sy.swingAsymPct <= 12 ? 'Within range (< 12 %)' : 'Asymmetric') : '—', isNum(sy.swingAsymPct) ? (sy.swingAsymPct <= 12 ? 't-good' : 't-warn') : '');
    h += srow('Knee ROM ratio (L/R)', f(sy.kneeRomRatio, 2), isNum(sy.kneeRomRatio) ? (Math.abs(sy.kneeRomRatio - 1) <= 0.15 ? 'Symmetric' : 'Asymmetric') : '—', isNum(sy.kneeRomRatio) ? (Math.abs(sy.kneeRomRatio - 1) <= 0.15 ? 't-good' : 't-warn') : '');
    h += srow('Ankle ROM ratio (L/R)', f(sy.ankleRomRatio, 2), isNum(sy.ankleRomRatio) ? (Math.abs(sy.ankleRomRatio - 1) <= 0.20 ? 'Symmetric' : 'Asymmetric') : '—', isNum(sy.ankleRomRatio) ? (Math.abs(sy.ankleRomRatio - 1) <= 0.20 ? 't-good' : 't-warn') : '');
    h += srow('Composite symmetry index', f(sy.index, 1) + ' / 100', cap(sy.level), sy.index >= 90 ? 't-good' : sy.index >= 80 ? 't-warn' : 't-bad');
    h += srow('Stride time variability (CV)', pct(va.strideTimeCV), isNum(va.strideTimeCV) ? (va.strideTimeCV <= 4 ? 'Within range (< 4 %)' : 'Increased variability') : '—', isNum(va.strideTimeCV) ? (va.strideTimeCV <= 4 ? 't-good' : 't-warn') : '');
    h += srow('Stride length variability (CV)', pct(va.strideLengthCV), isNum(va.strideLengthCV) ? (va.strideLengthCV <= 4.5 ? 'Within range (< 4.5 %)' : 'Increased variability') : '—', isNum(va.strideLengthCV) ? (va.strideLengthCV <= 4.5 ? 't-good' : 't-warn') : '');
    h += srow('Step time variability (CV)', pct(va.stepTimeCV), isNum(va.stepTimeCV) ? (va.stepTimeCV <= 4.5 ? 'Within range' : 'Increased variability') : '—', isNum(va.stepTimeCV) ? (va.stepTimeCV <= 4.5 ? 't-good' : 't-warn') : '');
    h += '</tbody></table></div><div class="col-side"><div class="chart-box chart-box-side"><div class="chart-t">Gait profile (0–100)</div><canvas id="chartRadar"></canvas></div></div></div>';
    h += sugg('symmetry');
    h += '</section>';

    /* ========================= 7. clinical findings ======================== */
    h += '<section class="sec"><h2><span class="sec-no">7</span>Clinical Findings</h2>';
    if (!sortedFlags.length) {
      h += '<div class="callout callout-good"><b>No clinical findings.</b> All measured spatiotemporal, kinematic, symmetry and variability parameters were within their adult reference ranges.</div>';
    } else {
      h += '<table class="data-table findings-table"><thead><tr><th>Ref</th><th>Severity</th><th>Parameter</th><th>Observed</th><th>Expected</th><th>Timestamp</th><th>Clinical significance</th></tr></thead><tbody>';
      sortedFlags.forEach(function (fl, i) {
        const d = adv.deviations.find(function (x) { return x.no === 'F' + String(i + 1).padStart(2, '0'); }) || adv.deviations.find(function (x) { return x.parameter === fl.parameter && x.category === fl.category; });
        const when = d && isNum(d.time) ? 't = ' + ts(d.time) + (d.cycle ? ' · cycle ' + d.cycle : '') + (d.side ? ' · ' + d.side : '') : 'throughout';
        h += '<tr><td class="td-ref">F' + String(i + 1).padStart(2, '0') + '</td><td class="td-sev">' + sevChip(fl.severity) + '</td><td><b>' + esc(fl.parameter) + '</b><div class="td-sub">' + esc(fl.category) + '</div></td><td>' + esc(fl.observed) + '</td><td>' + esc(fl.expected) + '</td><td class="td-time">' + esc(when) + '</td><td>' + esc(fl.significance) + '</td></tr>';
      });
      h += '</tbody></table>';
    }
    h += '<h3 class="sub-h">Pattern recognition</h3>';
    if (cl.impressions.length) {
      h += '<div class="imp-grid">';
      cl.impressions.forEach(function (p, i) {
        h += '<div class="imp-card' + (i === 0 ? ' imp-top' : '') + '"><div class="imp-head"><div><div class="imp-name">' + esc(p.name) + '</div><div class="imp-rank">' + (i === 0 ? 'Leading impression' : 'Secondary consideration') + '</div></div><div class="imp-conf"><b>' + p.confidence + '%</b><span>confidence</span></div></div><p>' + esc(p.description) + '</p><ul>' + p.evidence.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';
      });
      h += '</div>';
    } else {
      h += '<div class="callout"><b>No specific pathological pattern recognized.</b> The measured parameters do not match a recognized gait pattern above the detection threshold.</div>';
    }
    h += sugg('findings');
    h += '</section>';

    /* =============== 8. physiotherapy, rehabilitation & action plan ========= */
    if (ext) h += ext.html.physiotherapy;

    /* ============ 9. percentage changes & potential conditions ============ */
    h += '<section class="sec"><h2><span class="sec-no">9</span>Percentage Changes &amp; Potential Disease Conditions</h2>';
    h += '<h3 class="sub-h">9.1 Deviations from normal — percentage change, reason and timestamp</h3>';
    if (adv.deviations.length) {
      h += '<table class="data-table pct-table"><thead><tr><th>Ref</th><th>Parameter</th><th>Observed</th><th>Normal reference</th><th>Change vs normal limit</th><th>Timestamp / cycle</th><th>Specific reason</th></tr></thead><tbody>';
      adv.deviations.forEach(function (d) {
        const tCell = isNum(d.time) ? '<b>' + ts(d.time) + '</b>' + (d.cycle ? '<div class="td-sub">Cycle ' + d.cycle + (d.side ? ' · ' + d.side : '') + '</div>' : '') + (d.timeNote ? '<div class="td-sub">' + esc(d.timeNote) + '</div>' : '') : 'Throughout the walk';
        const cls2 = d.direction === 'high' ? 't-warn' : 't-bad';
        h += '<tr><td class="td-ref">' + d.no + '</td><td><b>' + esc(d.parameter) + '</b><div class="td-sub">' + esc(d.category) + ' · ' + sevChip(d.severity) + '</div></td><td>' + esc(d.observed) + '</td><td>' + esc(d.refText || d.expected) + '</td><td class="' + cls2 + '">' + esc(d.percentText) + '<div class="td-sub">' + (d.direction === 'low' ? 'below normal limit' : d.direction === 'high' ? 'above normal limit' : '') + '</div></td><td class="td-time">' + tCell + '</td><td>' + esc(d.reason) + '</td></tr>';
      });
      h += '</tbody></table>';
      h += '<p class="tbl-note">Percentage change = difference from the nearest limit of the normal reference range, divided by that limit. Timestamp = the cycle/frame where the deviation is most marked (for asymmetric findings: the limb and cycle with the largest difference).</p>';
    } else {
      h += '<div class="callout callout-good"><b>No parameter outside its normal reference range.</b> All measured values were within adult norms, so no percentage deviation was calculated.</div>';
    }

    function condGroup(title, list, opts) {
      let s = '<h3 class="sub-h">' + title + '</h3>';
      if (!list || !list.length) return s + '<div class="callout">No condition in this group reached the reporting threshold from the measured data.</div>';
      s += '<div class="cond-grid">' + list.map(function (r) { return condCard(r, opts); }).join('') + '</div>';
      return s;
    }
    h += condGroup('9.2 Potential current disease conditions <span class="h2-sub">probability = strength of measured evidence; confirm clinically</span>', adv.conditions.current, { actionLabel: 'Suggested action' });
    h += condGroup('9.3 Possible underlying causes', adv.conditions.underlying, { actionLabel: 'Suggested action' });
    h += '<p class="tbl-note">Probability values are rule-based estimates from the measured gait evidence (0–100 %). They rank possibilities for clinical review; they are not diagnostic probabilities and do not replace examination, history or imaging.</p>';
    if (ext) h += ext.html.clinicalGeneral;
    h += sugg('deviations');
    h += '</section>';

    /* =================== 10. biomechanics & kinesiology =================== */
    h += '<section class="sec"><h2><span class="sec-no">10</span>Biomechanical &amp; Kinesiological Analysis</h2>';
    h += '<h3 class="sub-h">10.1 Biomechanical analysis — forces, load sharing and energy cost (inferred from 2D kinematics)</h3>';
    h += '<table class="data-table"><thead><tr><th>Functional task</th><th>Biomechanical measure</th><th>Observed</th><th>Reference</th><th>Interpretation</th></tr></thead><tbody>';
    (adv.biomechanics || []).forEach(function (r) {
      h += '<tr><td><b>' + esc(r.system) + '</b></td><td>' + esc(r.measure) + '</td><td><b>' + esc(r.observed) + '</b></td><td>' + esc(r.reference) + '</td><td>' + (r.status === 'outside' ? '<span class="t-warn">Outside range</span> · ' : '<span class="t-good">Within range</span> · ') + esc(r.interpretation) + '</td></tr>';
    });
    h += '</tbody></table>';
    h += '<h3 class="sub-h">10.2 Kinesiological analysis — muscle groups active in each gait phase</h3>';
    h += '<table class="data-table"><thead><tr><th>Gait phase</th><th>Key muscle groups</th><th>Normal action</th><th>Observed marker</th><th>Status / note</th></tr></thead><tbody>';
    (adv.kinesiology || []).forEach(function (r) {
      const chip = r.status === 'reduced' ? '<span class="chip chip-moderate">Reduced</span>' : r.status === 'excess' ? '<span class="chip chip-mild">Increased</span>' : '<span class="chip chip-info">Adequate</span>';
      h += '<tr><td><b>' + esc(r.phase) + '</b></td><td>' + esc(r.muscles) + '</td><td>' + esc(r.expected) + '</td><td>' + esc(r.observed) + '</td><td>' + chip + '<div class="td-sub">' + esc(r.note) + '</div></td></tr>';
    });
    h += '</tbody></table>';
    h += '<p class="tbl-note">Kinesiological interpretation is inferred from the measured joint angles and phases; no electromyography was recorded. Marked muscle groups are illustrated in the movement figure atlas (section 22).</p>';
    if (ext) { h += ext.html.kinesiology; h += ext.html.biomechanics; }
    h += '</section>';

    /* ===================== 11. orthopaedic considerations ================== */
    h += '<section class="sec"><h2><span class="sec-no">11</span>Orthopaedic Considerations <span class="h2-sub">joints, alignment and structures to examine</span></h2>';
    h += '<table class="data-table"><thead><tr><th>Region</th><th>Observed finding</th><th>Potential orthopaedic concern</th><th>Suggested orthopaedic action</th></tr></thead><tbody>';
    (adv.orthopaedics || []).forEach(function (r) {
      h += '<tr><td><b>' + esc(r.region) + '</b></td><td>' + esc(r.finding) + '</td><td>' + esc(r.concern) + '</td><td>' + esc(r.action) + '</td></tr>';
    });
    h += '</tbody></table>';
    if (ext) h += ext.html.hip;
    h += '</section>';

    /* ======================= 12. future disease risk ======================= */
    h += '<section class="sec"><h2><span class="sec-no">12</span>Future Disease Risk if This Gait Pattern Is Maintained</h2>';
    if (adv.conditions.future.length) {
      h += '<div class="cond-grid">' + adv.conditions.future.map(function (r) { return condCard(r, { actionLabel: 'Prevention' }); }).join('') + '</div>';
    } else {
      h += '<div class="callout callout-good">No elevated future risk was identified from the measured parameters. Continue regular physical activity and repeat the assessment if symptoms change.</div>';
    }
    h += sugg('future');
    h += '</section>';

    /* ================= 13. possible previous conditions =================== */
    h += '<section class="sec"><h2><span class="sec-no">13</span>Possible Previous Conditions &amp; History to Confirm</h2>';
    h += '<p class="sec-lead">These conditions may have existed before this recording and can produce the observed pattern. They are listed as questions to confirm from the medical history; they are not confirmed diagnoses.</p>';
    if (adv.conditions.prior.length) {
      h += '<table class="data-table"><thead><tr><th>Possible previous condition</th><th>Relevance</th><th>Supporting evidence</th><th>Why it fits</th><th>Ask the participant / check records</th></tr></thead><tbody>';
      adv.conditions.prior.forEach(function (r) {
        h += '<tr><td><b>' + esc(r.condition) + '</b></td><td style="min-width:110px">' + probBar(r.probability, 'prior') + '</td><td>' + (r.evidence && r.evidence.length ? evList(r.evidence) : '—') + '</td><td>' + esc(r.reason) + '</td><td><b>' + esc(r.question) + '</b></td></tr>';
      });
      h += '</tbody></table>';
    } else {
      h += '<div class="callout">No previous condition reached the reporting threshold from the measured pattern.</div>';
    }
    h += sugg('prior');
    h += '</section>';

    /* ======================= 14. other factors ============================= */
    h += '<section class="sec"><h2><span class="sec-no">14</span>Other Contributing Factors to Review</h2>';
    h += '<table class="data-table"><thead><tr><th>Factor</th><th>Relevance to this recording</th><th>Question to ask / action</th></tr></thead><tbody>';
    (adv.otherFactors || []).forEach(function (r) {
      h += '<tr><td><b>' + esc(r.factor) + '</b></td><td>' + esc(r.relevance) + '</td><td>' + esc(r.question) + '</td></tr>';
    });
    h += '</tbody></table>';
    h += sugg('other');
    h += '</section>';

    /* =============== 15. interpretation & recommendations ================= */
    h += '<section class="sec"><h2><span class="sec-no">15</span>Clinical Interpretation &amp; Recommendations</h2>';
    h += '<div class="narr"><h3 class="sub-h">Spatiotemporal findings</h3><p>' + esc(cl.narrative.spatiotemporal) + '</p>';
    h += '<h3 class="sub-h">Kinematic findings</h3><p>' + esc(cl.narrative.kinematics) + '</p>';
    h += '<h3 class="sub-h">Symmetry and stability</h3><p>' + esc(cl.narrative.symmetry) + '</p>';
    h += '<h3 class="sub-h">Pattern interpretation</h3><p>' + esc(cl.narrative.impression) + '</p></div>';
    h += '<h3 class="sub-h">Recommended actions</h3><div class="rec-grid">';
    cl.recommendations.forEach(function (r) {
      h += '<div class="rec' + (r.priority === 'priority' ? ' rec-priority' : '') + '"><div class="rec-head">' + esc(r.title) + (r.priority === 'priority' ? '<span class="chip chip-priority">Priority</span>' : '') + '</div><div class="rec-text">' + esc(r.text) + '</div></div>';
    });
    h += '</div>';
    h += sugg('recommendations');
    h += '</section>';

    /* ================= 16. quality, document control, legal =============== */
    h += '<section class="sec"><h2><span class="sec-no">16</span>Technical Quality, Assumptions &amp; Limitations</h2>';
    h += '<div class="qual-grid">';
    h += '<div class="qual"><span>Analysis confidence</span><b>' + esc(q.confidence) + ' (' + q.confidenceScore + '/100)</b></div>';
    h += '<div class="qual"><span>Screening quality</span><b>' + esc(q.screeningQuality || 'Good') + '</b></div>';
    h += '<div class="qual"><span>Camera viewing angle</span><b>' + esc(q.cameraViewAngleText || 'Not available') + '</b></div>';
    h += '<div class="qual"><span>Camera panning / moving camera</span><b>' + (q.panningDetected ? 'Detected — compensated (hip-relative 3D)' : 'Not detected') + '</b></div>';
    h += '<div class="qual"><span>Foot landmark confidence</span><b>' + (isNum(q.footVisibilityPct) ? f(q.footVisibilityPct, 0) + ' % of frames' : 'Not available') + '</b></div>';
    h += '<div class="qual"><span>Signal filter</span><b>' + (q.filterCutoffHz ? 'Zero-lag Butterworth ' + f(q.filterCutoffHz, 1) + ' Hz' : 'Not applied (2D fallback)') + '</b></div>';
    h += '<div class="qual"><span>Frames with valid pose</span><b>' + f(q.validPct, 1) + ' % (' + q.validFrames + ' / ' + q.frames + ')</b></div>';
    h += '<div class="qual"><span>Mean landmark visibility</span><b>' + f(q.meanVisibility, 2) + '</b></div>';
    h += '<div class="qual"><span>Complete gait cycles analysed</span><b>' + q.cyclesTotal + '</b></div>';
    h += '<div class="qual"><span>Walking distance analysed</span><b>' + f(cal.distanceCoveredM, 2) + ' m over ' + f(cal.walkDuration_s, 2) + ' s</b></div>';
    h += '<div class="qual"><span>Kinematic space</span><b>' + esc(cal.kinematicsSpace || '2D image landmarks') + '</b></div>';
    h += '<div class="qual"><span>Scale / step-length method</span><b>' + esc(cal.scaleMode || cal.method) + '</b></div>';
    h += '</div>';
    if (q.warnings && q.warnings.length) {
      h += '<div class="callout callout-warn"><b>Quality notes</b><ul>' + q.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></div>';
    }
    h += '<p class="lim">' + esc(cl.narrative.limitations) + '</p>';
    h += '<div class="disclaimer"><b>Clinical disclaimer:</b> This report is produced by an automated computer-vision system (Sakib Gait Analyzer) to support clinical decision-making. It is not a diagnosis. Disease probabilities, future risks, previous-condition possibilities, physiotherapy targets, neurological/psychological/gluteal/orthopaedic screens, hip-shape estimates and appearances notes are rule-based estimates derived from video landmarks and a single video frame. They must be interpreted by a qualified physiotherapist or physician in the context of history, physical examination and other investigations.</div>';
    h += '<div class="doc-ctrl doc-ctrl-end"><div class="dc-t">Document identification</div><div class="dc-grid">';
    h += '<div><span>Report No.</span><b>' + esc(reportId) + '</b></div>';
    h += '<div><span>Report title</span><b>' + esc(B.reportName || 'Sakib Gait Report') + '</b></div>';
    h += '<div><span>Data source</span><b>' + esc(a.input.type === 'camera' ? 'Live camera capture' : (a.input.fileName || 'Uploaded video')) + '</b></div>';
    h += '<div><span>Analysis date</span><b>' + esc(fmtDate(generated)) + '</b></div>';
    h += '<div><span>Copyright</span><b>© 2026 S M Nazmuz Sakib. All rights reserved.</b></div>';
    h += '<div><span>Attribution</span><b>Inspired by the undergraduate thesis of S M Nazmuz Sakib</b></div>';
    h += '</div><div class="dc-inspire">' + esc(B.inspired || '') + '</div></div>';
    h += '<div class="sig-grid"><div class="sig"><div class="sig-line"></div><div class="sig-l">Assessing clinician: ' + esc(patient.clinician || '________________________') + '</div></div><div class="sig"><div class="sig-line"></div><div class="sig-l">Signature &amp; date</div></div><div class="sig"><div class="sig-line"></div><div class="sig-l">Review date / follow-up</div></div></div>';
    h += '</section>';

    /* ===================== 17–21. extended analysis sections =============== */
    if (ext) {
      h += ext.html.neurological;
      h += ext.html.glute;
      h += ext.html.psychological;
      h += ext.html.specialized;
      h += ext.html.appearance;
    }

    /* ============ 22. appendix — annotated movement figure atlas =========== */
    h += '<section class="sec"><h2><span class="sec-no">22</span>Appendix — Movement Figure Atlas <span class="h2-sub">' + figs.length + ' annotated figures · analysis beside each figure</span></h2>';
    h += '<p class="sec-lead">Every figure is captured from the analysed recording (or reconstructed in 3D) at the stamped time and cycle. Joint-angle arcs, ground line, line of gravity, muscle-group callouts and flagged-finding markers are drawn over the tracked skeleton. Finding references (F01, F02 …) match the tables in section 7 and section 9. The analysis beside each figure states what is visible, the measured values against their reference ranges, and what to change.</p>';
    if (figs.length) {
      h += '<div class="fig-atlas">';
      figs.forEach(function (fg) {
        h += '<div class="fig-row"><div class="fig-row-img"><img src="' + fg.image + '" alt="Figure ' + fg.no + ': ' + esc(fg.title) + '"></div>';
        h += '<div class="fig-row-txt"><div class="fig-head"><span class="fig-no">Fig. ' + fg.no + '</span><span class="fig-kind">' + esc(fg.kind) + '</span><span class="fig-time">t = ' + ts(fg.t) + ' · cycle ' + (fg.cycle || '—') + '</span></div>';
        h += '<div class="fig-title">' + esc(fg.title) + '</div><div class="fig-meta">' + esc(fg.phase || '') + ' · ' + esc(fg.side || '—') + ' limb</div>';
        h += '<div class="fig-cap">' + esc(fg.caption || '') + '</div>';
        if (fg.analysis) h += '<div class="fig-analysis"><b>Analysis and what to change:</b> ' + esc(fg.analysis) + '</div>';
        h += '</div></div>';
      });
      h += '</div>';
      h += '<table class="data-table fig-index"><thead><tr><th>Figure</th><th>Marking type</th><th>What is marked</th><th>Time</th><th>Cycle / limb</th></tr></thead><tbody>';
      figs.forEach(function (fg) {
        h += '<tr><td><b>Fig. ' + fg.no + '</b></td><td>' + esc(fg.kind) + '</td><td>' + esc(fg.title) + ' — ' + esc(fg.phase) + '</td><td>' + ts(fg.t) + '</td><td>' + (fg.cycle ? 'Cycle ' + fg.cycle : '—') + ' · ' + esc(fg.side || '—') + '</td></tr>';
      });
      h += '</tbody></table>';
    } else {
      if (options.snapshot) h += '<div class="fig-single"><img src="' + options.snapshot + '" alt="Annotated pose capture"><div class="fig-cap">Tracked pose capture from the analysed recording. Frame-by-frame marked figures were not generated for this recording.</div></div>';
      else h += '<div class="callout">No annotated images were available for this recording.</div>';
    }
    h += '</section>';

    /* ========================= end credits ================================ */
    h += '<div class="credits-end"><div class="credits-logo">' + logoImg + '</div><div class="credits-txt"><div class="credits-app">' + esc(B.appName || 'Sakib Gait Analyzer') + '</div><div class="credits-line">Software Build by S M Nazmuz Sakib.</div><div class="credits-line">Report by Sakib Gait Analyzer, by S M Nazmuz Sakib</div><div class="credits-sub">' + esc(B.copyright || '© 2026 S M Nazmuz Sakib. All rights reserved.') + ' · Report No. ' + esc(reportId) + '</div></div></div>';

    h += '<div class="rpt-foot"><span>Sakib Gait Report · Report No. ' + esc(reportId) + '</span><span>© 2026 S M Nazmuz Sakib · Inspired by the undergraduate thesis of S M Nazmuz Sakib</span><span>' + esc(B.appName || 'Sakib Gait Analyzer') + (options.appVersion ? ' v' + esc(options.appVersion) : '') + ' · ' + esc(fmtDate(generated)) + '</span></div>';
    h += '</div>';
    return h;
  }

  /* --------------------------- chart drawing pass -------------------------- */
  function renderCharts(a, root) {
    const C = global.GaitCharts, norm = (global.GaitCore && global.GaitCore.NORMS) || {};
    if (!C) return;
    const $ = function (id) { return (root || document).querySelector('#' + id); };
    function run(id, fn) { const cv = $(id); if (!cv) return; try { fn(cv); } catch (e) { console.warn('chart ' + id, e); } }
    run('chartRing', function (cv) { C.ringChart(cv, a.clinical.classification.score, 150); });
    run('chartSpeed', function (cv) { C.speedChart(cv, a.spatiotemporal, a.spatiotemporal.speed_mps); });
    run('chartNorm', function (cv) { C.normChart(cv, normRows(a)); });
    run('chartPhase', function (cv) { C.phaseChart(cv, a.spatiotemporal); });
    run('chartHip', function (cv) { C.jointChart(cv, a.curves.hip, [-15, 40]); });
    run('chartKnee', function (cv) { C.jointChart(cv, a.curves.knee, [0, 70]); });
    run('chartAnkle', function (cv) { C.jointChart(cv, a.curves.ankle, [-20, 15]); });
    run('chartSym', function (cv) {
      const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry;
      C.symmetryChart(cv, [
        { label: 'Stride length (m)', left: st.strideLength_m.left, right: st.strideLength_m.right, unit: 'm', decimals: 2, asym: sy.asymmetryPct, mildAt: 10, modAt: 20, mode: 'pct' },
        { label: 'Step length (m) L→R / R→L', left: st.stepLength_m.LR, right: st.stepLength_m.RL, unit: 'm', decimals: 2, asym: sy.stepAsymPct, mildAt: 10, modAt: 20, mode: 'pct' },
        { label: 'Stance time (s)', left: st.stanceTime_s.left, right: st.stanceTime_s.right, unit: 's', decimals: 2, asym: sy.stanceAsymPct, mildAt: 8, modAt: 16, mode: 'pct' },
        { label: 'Knee ROM (°)', left: K.knee.left.rom, right: K.knee.right.rom, unit: '°', decimals: 0, asym: isNum(sy.kneeRomRatio) ? Math.abs(1 - sy.kneeRomRatio) * 100 : NaN, mildAt: 15, modAt: 28, mode: 'pct' },
        { label: 'Ankle ROM (°)', left: K.ankle.left.rom, right: K.ankle.right.rom, unit: '°', decimals: 0, asym: isNum(sy.ankleRomRatio) ? Math.abs(1 - sy.ankleRomRatio) * 100 : NaN, mildAt: 20, modAt: 32, mode: 'pct' },
        { label: 'Arm swing (cm)', left: K.trunk.armLeft_m * 100, right: K.trunk.armRight_m * 100, unit: 'cm', decimals: 1, asym: K.trunk.armAsymPct, mildAt: 25, modAt: 45, mode: 'pct' }
      ]);
    });
    run('chartRadar', function (cv) { C.radarChart(cv, a.profile); });
  }

  /* ------------------------------ file helpers ----------------------------- */
  function b64ToBlob(b64, mime) {
    const bin = atob(b64); const len = bin.length; const u8 = new Uint8Array(len);
    for (let i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }
  function blobToBase64(blob) {
    return new Promise(function (res, rej) {
      const fr = new FileReader();
      fr.onload = function () { const s = String(fr.result); res(s.slice(s.indexOf(',') + 1)); };
      fr.onerror = rej; fr.readAsDataURL(blob);
    });
  }
  async function saveBinary(filename, mime, blob) {
    const b64 = await blobToBase64(blob);
    if (global.sakib && global.sakib.saveFile) {
      const r = await global.sakib.saveFile(filename, b64, { encoding: 'base64', mime: mime });
      if (r && r.ok) return r.path || filename;
      if (r && r.canceled) return null;
      throw new Error((r && r.error) || 'Save failed');
    }
    if (global.AndroidBridge && global.AndroidBridge.saveFile) {
      const res = global.AndroidBridge.saveFile(filename, b64, mime);
      return res || filename;
    }
    const url = URL.createObjectURL(blob);
    const aEl = document.createElement('a'); aEl.href = url; aEl.download = filename;
    document.body.appendChild(aEl); aEl.click(); aEl.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    return filename;
  }
  async function saveText(filename, text, mime) {
    if (global.sakib && global.sakib.saveFile) {
      const r = await global.sakib.saveFile(filename, text, { encoding: 'utf8', mime: mime });
      if (r && r.ok) return r.path || filename;
      if (r && r.canceled) return null;
      throw new Error((r && r.error) || 'Save failed');
    }
    if (global.AndroidBridge && global.AndroidBridge.saveFile) {
      const b64 = btoa(unescape(encodeURIComponent(text)));
      return global.AndroidBridge.saveFile(filename, b64, mime) || filename;
    }
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const aEl = document.createElement('a'); aEl.href = url; aEl.download = filename;
    document.body.appendChild(aEl); aEl.click(); aEl.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    return filename;
  }

  /* --------------------------------- PDF ----------------------------------- */
  async function exportPDF(reportEl, reportId) {
    const fileName = 'Sakib_Gait_Report_' + safeFile(reportId) + '.pdf';
    if (global.sakib && global.sakib.savePdf && !global.__forceWebPdf) {
      const r = await global.sakib.savePdf(fileName, 'Sakib Gait Report');
      if (r && r.ok) return r.path || fileName;
      if (r && r.canceled) return null;
      throw new Error((r && r.error) || 'PDF export failed');
    }
    if (!global.html2canvas || !(global.jspdf && global.jspdf.jsPDF)) throw new Error('PDF libraries are not loaded');
    const canvas = await global.html2canvas(reportEl, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: reportEl.scrollWidth });
    const jsPDF = global.jspdf.jsPDF;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
    const pw = 595.28, ph = 841.89;
    const imgW = pw, imgH = canvas.height * imgW / canvas.width;
    let y = 0, page = 0;
    while (y < imgH - 1) {
      if (page > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, -y, imgW, imgH, undefined, 'FAST');
      pdf.setFontSize(8); pdf.setTextColor(120, 130, 150);
      pdf.text('Sakib Gait Report  ·  Report No. ' + reportId + '  ·  © 2026 S M Nazmuz Sakib  ·  Page ' + (page + 1), pw / 2, ph - 10, { align: 'center' });
      y += ph; page++;
    }
    const blob = pdf.output('blob');
    return await saveBinary(fileName, 'application/pdf', blob);
  }

  /* ---------------------------------- API ---------------------------------- */
  function render(container, a, patient, options) {
    container.innerHTML = buildHTML(a, patient, options || {});
    renderCharts(a, container);
    return options.reportId || a.reportId;
  }
  function toCSV(a) {
    const adv = a.advanced || {};
    const rows = [['Section', 'Ref', 'Parameter / Condition', 'Left', 'Right', 'Overall', 'Unit', 'Reference / Probability', 'Timestamp', 'Reason']];
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, v = a.variability, H = a.calibration.heightM || 1.70;
    rows.push(['Report', '', 'Report No.', '', '', a.reportId || '', '', '', '', '© 2026 S M Nazmuz Sakib']);
    function row(sec, ref, p, l, r, o, unit, ref2, t, reason) { rows.push([sec, ref || '', p, l, r, o, unit, ref2, t || '', reason || '']); }
    row('Spatiotemporal', '', 'Gait speed', '', '', f(st.speed_mps, 3), 'm/s', '1.0-1.6');
    row('Spatiotemporal', '', 'Cadence', '', '', f(st.cadence_spm, 1), 'steps/min', '90-125');
    row('Spatiotemporal', '', 'Stride length', f(st.strideLength_m.left, 3), f(st.strideLength_m.right, 3), f(st.strideLength_m.mean, 3), 'm', f(0.74 * H, 2) + '-' + f(0.92 * H, 2));
    row('Spatiotemporal', '', 'Step length', f(st.stepLength_m.LR, 3), f(st.stepLength_m.RL, 3), f(st.stepLength_m.mean, 3), 'm', f(0.37 * H, 2) + '-' + f(0.46 * H, 2));
    row('Spatiotemporal', '', 'Stride time', f(st.strideTime_s.left, 3), f(st.strideTime_s.right, 3), f(st.strideTime_s.mean, 3), 's', '0.85-1.30');
    row('Spatiotemporal', '', 'Stance phase', f(st.stancePct.left, 1), f(st.stancePct.right, 1), '', '%', '56-64');
    row('Spatiotemporal', '', 'Swing phase', f(st.swingPct.left, 1), f(st.swingPct.right, 1), '', '%', '36-44');
    row('Spatiotemporal', '', 'Double support', '', '', f(st.doubleSupportPct, 1), '%', '18-26');
    ['hip', 'knee', 'ankle'].forEach(function (j) {
      row('Kinematics', '', cap(j) + ' ROM', f(K[j].left.rom, 1), f(K[j].right.rom, 1), f((K[j].left.rom + K[j].right.rom) / 2, 1), 'deg', j === 'hip' ? '30-50' : j === 'knee' ? '48-72' : '20-38');
      row('Kinematics', '', cap(j) + ' minimum', f(K[j].left.min, 1), f(K[j].right.min, 1), '', 'deg', '');
      row('Kinematics', '', cap(j) + ' maximum', f(K[j].left.max, 1), f(K[j].right.max, 1), '', 'deg', '');
    });
    row('Symmetry', '', 'Stride Symmetry Index (L/R)', '', '', f(sy.ssi, 3), 'ratio', '0.90-1.10');
    row('Symmetry', '', 'Stride length asymmetry', '', '', f(sy.asymmetryPct, 1), '%', '<10');
    row('Symmetry', '', 'Composite symmetry index', '', '', f(sy.index, 1), '/100', '>90');
    row('Variability', '', 'Stride time CV', '', '', f(v.strideTimeCV, 2), '%', '<4');
    row('Variability', '', 'Stride length CV', '', '', f(v.strideLengthCV, 2), '%', '<4.5');
    row('Clinical', '', 'Classification', '', '', a.clinical.classification.label, '', '');
    row('Clinical', '', 'Gait health score', '', '', a.clinical.classification.score, '/100', '');
    row('Clinical', '', 'Abnormal probability', '', '', a.clinical.classification.abnormalProbability, '%', '');
    row('Clinical', '', 'Fall risk', '', '', a.clinical.classification.fallRisk, '', '');
    row('Clinical', '', 'Leading impression', '', '', a.clinical.classification.impressionTop, '', '');
    (adv.deviations || []).forEach(function (d) {
      row('Finding (' + d.severity + ')', d.no, d.parameter, '', '', d.observed, '', (d.refText || d.expected) + ' | change ' + d.percentText, isNum(d.time) ? ts(d.time) + (d.cycle ? ' cycle ' + d.cycle : '') + (d.side ? ' ' + d.side : '') : '', d.reason);
    });
    ['current', 'underlying', 'future', 'prior'].forEach(function (g) {
      ((adv.conditions || {})[g] || []).forEach(function (c) {
        row('Condition: ' + g, '', c.condition, '', '', '', '', c.probability + '%', '', c.reason + (c.question ? ' | Ask: ' + c.question : '') + (c.action ? ' | Action: ' + c.action : ''));
      });
    });
    (adv.orthopaedics || []).forEach(function (r) { row('Orthopaedic', '', r.region + ': ' + r.finding, '', '', '', '', '', '', r.concern + ' | ' + r.action); });
    return rows.map(function (r) { return r.map(function (c) { return '"' + String(c === null || c === undefined ? '' : c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
  }

  function exportObject(a, patient, options) {
    const out = JSON.parse(JSON.stringify(a));
    delete out._patient;
    if (out.figures) out.figures = out.figures.map(function (fg) { return Object.assign({}, fg, { image: '[annotated image attached in report]' }); });
    return { app: (brand().appName || 'Sakib Gait Analyzer'), report: (brand().reportName || 'Sakib Gait Report'), reportId: options && options.reportId, generatedAt: new Date().toISOString(), copyright: '© 2026 S M Nazmuz Sakib', inspiredBy: brand().inspired, patient: patient || {}, analysis: out };
  }

  global.GaitReport = {
    render: render, renderCharts: renderCharts, buildHTML: buildHTML, normRows: normRows,
    exportPDF: exportPDF, saveBinary: saveBinary, saveText: saveText, toCSV: toCSV, exportObject: exportObject,
    safeFile: safeFile, fmtDate: fmtDate
  };
  Object.defineProperty(global.GaitReport, 'LOGO', { get: function () { return '<img class="rpt-logo-img" src="' + (brand().logo || 'assets/logo.png') + '" alt="Sakib Gait Analyzer logo">'; } });
})(typeof window !== 'undefined' ? window : globalThis);
