/* ============================================================================
 * Sakib Gait Analyzer — gait-clinical.js
 * Clinical reasoning layer: normative comparisons, clinical findings,
 * pattern recognition, gait health score, fall risk, narrative & advice.
 * ========================================================================== */
(function (global) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function mean(a) { const f = a.filter(isNum); return f.length ? f.reduce(function (x, y) { return x + y; }, 0) / f.length : NaN; }
  function fmt(v, d) { return isNum(v) ? Number(v).toFixed(d === undefined ? 2 : d) : '—'; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  /* v2.0: bounded-credit severity weights (mild / moderate / severe) */
  const SEV_W = { mild: 3.5, moderate: 8, severe: 13, info: 0 };
  const SEV_RANK = { info: 0, mild: 1, moderate: 2, severe: 3 };

  function evaluate(a) {
    const st = a.spatiotemporal, K = a.kinematics, sy = a.symmetry, va = a.variability, cal = a.calibration, norm = a.NORMS || (global.GaitCore && global.GaitCore.NORMS);
    const q = a.quality || {};
    const qualitySuboptimal = /Suboptimal/i.test(q.screeningQuality || '');
    const H = cal.heightM || 1.70;
    const flags = [];
    function add(category, parameter, observed, expected, severity, significance, advice) {
      if (severity === 'normal' || !severity) return;
      flags.push({ category: category, parameter: parameter, observed: observed, expected: expected, severity: severity, significance: significance, advice: advice || '' });
    }
    function graded(v, lo, loMild, loMod, hi, hiMild, hiMod, lowWord, highWord) {
      /* returns severity for value outside [lo, hi]; low side & high side thresholds */
      if (!isNum(v)) return null;
      if (v < lo) return v < loMod ? 'severe' : v < loMild ? 'moderate' : 'mild';
      if (v > hi) return v > hiMod ? 'severe' : v > hiMild ? 'moderate' : 'mild';
      return null;
    }

    /* ===================== SPATIOTEMPORAL ===================== */
    const speed = st.speed_mps, cad = st.cadence_spm;
    let sev;
    if (isNum(speed) && speed < 1.0) {
      sev = speed < 0.6 ? 'severe' : speed < 0.8 ? 'moderate' : 'mild';
      add('Spatiotemporal', 'Gait speed', fmt(speed, 2) + ' m/s', '1.0–1.6 m/s', sev,
        'Slow walking speed is a strong marker of reduced functional mobility, deconditioning and increased fall risk.',
        'Progressive gait-speed and endurance training; assess balance and lower-limb strength.');
    }
    const strideM = st.strideLength_m.mean, stepM = st.stepLength_m.mean;
    if (isNum(strideM)) {
      const ratio = strideM / H;
      if (ratio < norm.strideRatioH[0]) {
        sev = ratio < 0.58 ? 'severe' : ratio < 0.68 ? 'moderate' : 'mild';
        add('Spatiotemporal', 'Stride length', fmt(strideM, 2) + ' m (' + fmt(ratio, 2) + ' × height)', '0.74–0.92 × height (' + fmt(0.74 * H, 2) + '–' + fmt(0.92 * H, 2) + ' m)', sev,
          'Short stride length reduces walking efficiency and is seen in stiffness, weakness, pain or balance-related caution.',
          'Step-length and stride-length training with floor markers; hip flexor and ankle mobility exercises.');
      }
      if (ratio > 0.98) {
        add('Spatiotemporal', 'Stride length', fmt(strideM, 2) + ' m (' + fmt(ratio, 2) + ' × height)', '0.74–0.92 × height', 'mild',
          'Unusually long strides can reflect compensation for balance or control problems and increase stance-phase demands.',
          'Check balance confidence and trunk control; review walking pace and safety.');
      }
    }
    if (isNum(stepM)) {
      const ratio = stepM / H;
      if (ratio < norm.stepRatioH[0]) {
        sev = ratio < 0.29 ? 'severe' : ratio < 0.34 ? 'moderate' : 'mild';
        add('Spatiotemporal', 'Step length', fmt(stepM, 2) + ' m (' + fmt(ratio, 2) + ' × height)', '0.37–0.46 × height (' + fmt(0.37 * H, 2) + '–' + fmt(0.46 * H, 2) + ' m)', sev,
          'Short steps suggest reduced push-off, fear of falling, pain or basal-ganglia dysfunction.',
          'Encourage adequate step length; strengthen ankle plantarflexors and hip extensors.');
      }
    }
    if (isNum(cad)) {
      if (cad < norm.cadence[0]) {
        sev = cad < 65 ? 'severe' : cad < 80 ? 'moderate' : 'mild';
        add('Spatiotemporal', 'Cadence', fmt(cad, 1) + ' steps/min', '90–125 steps/min', sev,
          'Low cadence (slow stepping rhythm) is associated with cautious or hypo-kinetic gait.',
          'Rhythmic auditory cueing / metronome gait training to normalise cadence.');
      } else if (cad > norm.cadence[1]) {
        sev = cad > 140 ? 'moderate' : 'mild';
        add('Spatiotemporal', 'Cadence', fmt(cad, 1) + ' steps/min', '90–125 steps/min', sev,
          'Rapid, short-stepping rhythm (festination) is typical of basal-ganglia gait disorders or anxiety-related gait.',
          'Cueing for larger steps and slower rhythm; assess for festination and freezing.');
      }
    }
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > norm.doubleSupportPct[1]) {
      const d = st.doubleSupportPct;
      sev = d > 34 ? 'severe' : d > 29 ? 'moderate' : 'mild';
      add('Spatiotemporal', 'Double support', fmt(d, 1) + ' % of gait cycle', '18–26 %', sev,
        'Prolonged double support reflects a cautious gait strategy and reduced dynamic balance.',
        'Dynamic balance and weight-shifting training; reduce fall risk.');
    } else if (isNum(st.doubleSupportPct) && st.doubleSupportPct < 14) {
      add('Spatiotemporal', 'Double support', fmt(st.doubleSupportPct, 1) + ' % of gait cycle', '18–26 %', 'moderate',
        'Very short double support indicates a hurried, poorly controlled gait with high balance demand.',
        'Balance and gait-control training; review cause of rushing and fall risk.');
    }
    const stanceMean = mean([st.stancePct.left, st.stancePct.right]);
    if (isNum(stanceMean)) {
      if (stanceMean > 65) {
        sev = stanceMean > 72 ? 'severe' : stanceMean > 68 ? 'moderate' : 'mild';
        add('Spatiotemporal', 'Stance phase', fmt(stanceMean, 1) + ' % of gait cycle', '56–64 %', sev,
          'Prolonged stance phase with shortened swing indicates cautious weight-bearing and reduced single-limb control.',
          'Single-leg stance and balance progression; hip abductor strengthening.');
      } else if (stanceMean < 55) {
        add('Spatiotemporal', 'Stance phase', fmt(stanceMean, 1) + ' % of gait cycle', '56–64 %', 'mild',
          'Shortened stance phase reduces stability during weight acceptance.', 'Weight-acceptance training and balance exercises.');
      }
    }
    const strideTimeM = st.strideTime_s.mean;
    if (isNum(strideTimeM)) {
      if (strideTimeM > 1.35) {
        add('Spatiotemporal', 'Stride time', fmt(strideTimeM, 2) + ' s', '0.85–1.30 s', strideTimeM > 1.6 ? 'moderate' : 'mild',
          'Long stride time reflects a slow, cautious gait rhythm.', 'Rhythmic cueing and walking-speed training.');
      } else if (strideTimeM < 0.78) {
        add('Spatiotemporal', 'Stride time', fmt(strideTimeM, 2) + ' s', '0.85–1.30 s', 'mild',
          'Short stride time indicates a rapid stepping rhythm.', 'Review cadence control and balance confidence.');
      }
    }

    /* ===================== KINEMATICS ===================== */
    const kL = K.knee.left, kR = K.knee.right, hL = K.hip.left, hR = K.hip.right, aL = K.ankle.left, aR = K.ankle.right;
    const kneeRomM = mean([kL.rom, kR.rom]);
    if (isNum(kneeRomM) && kneeRomM < 48) {
      sev = kneeRomM < 28 ? 'severe' : kneeRomM < 38 ? 'moderate' : 'mild';
      add('Kinematics', 'Knee range of motion', fmt(kneeRomM, 1) + '° (L ' + fmt(kL.rom, 1) + '° / R ' + fmt(kR.rom, 1) + '°)', '48–72°', sev,
        'Reduced knee excursion during walking (stiff-knee pattern) impairs shock absorption and foot clearance.',
        'Knee mobility, quadriceps/hamstring flexibility and swing-phase knee-flexion retraining (e.g., over obstacles).');
    }
    const kneeSwingM = mean([kL.peakSwing, kR.peakSwing]);
    if (isNum(kneeSwingM) && kneeSwingM < 48) {
      sev = kneeSwingM < 32 ? 'severe' : kneeSwingM < 40 ? 'moderate' : 'mild';
      add('Kinematics', 'Peak swing-phase knee flexion', fmt(kneeSwingM, 1) + '°', '50–72°', sev,
        'Insufficient knee flexion in swing ("stiff knee") leads to reduced foot clearance, circumduction or tripping.',
        'Swing-phase knee flexion training, hamstring/iliopsoas facilitation, obstacle-crossing drills.');
    }
    const kneeHSM = mean([kL.atHS, kR.atHS]);
    if (isNum(kneeHSM) && kneeHSM > 15) {
      sev = kneeHSM > 30 ? 'severe' : kneeHSM > 22 ? 'moderate' : 'mild';
      add('Kinematics', 'Knee flexion at heel strike', fmt(kneeHSM, 1) + '°', '0–15°', sev,
        'Excess knee flexion at initial contact suggests flexor tightness or landing on a bent knee (reduced stance stability).',
        'Knee extension mobility and loading-response control training; consider crouch-gait management.');
    }
    const kneeMinM = mean([kL.min, kR.min]);
    if (isNum(kneeMinM)) {
      if (kneeMinM < -4.5) {
        sev = kneeMinM < -9 ? 'severe' : kneeMinM < -7 ? 'moderate' : 'mild';
        add('Kinematics', 'Knee hyperextension (genu recurvatum)', fmt(kneeMinM, 1) + '° (negative = beyond neutral)', '≥ −3°', sev,
          'Knee hyperextension in stance stresses the posterior knee structures and indicates poor eccentric quadriceps control or plantarflexor spasticity.',
          'Avoid locked-knee stance; quadriceps eccentric control and calf stretching; consider orthotic review.');
      } else if (kneeMinM > 12) {
        sev = kneeMinM > 25 ? 'severe' : kneeMinM > 18 ? 'moderate' : 'mild';
        add('Kinematics', 'Knee extension (flexion contracture / crouch)', 'Minimum knee flexion ' + fmt(kneeMinM, 1) + '°', 'Knee reaches 0–10° at stance', sev,
          'The knee does not reach full extension during walking, increasing quadriceps demand and energy cost (crouch gait).',
          'Assess for flexion contracture; knee extension mobility, quadriceps strengthening and gait retraining.');
      }
    }
    const hipRomM = mean([hL.rom, hR.rom]);
    if (isNum(hipRomM) && hipRomM < 30) {
      sev = hipRomM < 18 ? 'severe' : hipRomM < 24 ? 'moderate' : 'mild';
      add('Kinematics', 'Hip range of motion', fmt(hipRomM, 1) + '° (L ' + fmt(hL.rom, 1) + '° / R ' + fmt(hR.rom, 1) + '°)', '30–50°', sev,
        'Reduced hip excursion limits stride length and push-off; seen in hip stiffness, pain or weak hip flexors/extensors.',
        'Hip mobility exercises, hip flexor/extensor strengthening and stride training.');
    }
    const hipExtM = mean([hL.min, hR.min]); // negative values = extension
    if (isNum(hipExtM) && hipExtM > -4) {
      sev = hipExtM > 6 ? 'severe' : hipExtM > 1 ? 'moderate' : 'mild';
      add('Kinematics', 'Hip extension', fmt(Math.abs(Math.min(0, hipExtM)), 1) + '° (terminal stance)', '5–20°', sev,
        'Limited hip extension (flexion contracture or hip flexor tightness) shortens the stride and increases lumbar load.',
        'Hip flexor stretching, hip extension strengthening (gluteus maximus) and step-length training.');
    }
    const hipFlexM = mean([hL.max, hR.max]);
    if (isNum(hipFlexM) && hipFlexM > 45) {
      add('Kinematics', 'Peak hip flexion', fmt(hipFlexM, 1) + '°', '20–40°', hipFlexM > 58 ? 'moderate' : 'mild',
        'Excessive hip flexion may indicate compensatory leg lifting (e.g., foot drop, hip flexor spasticity or stiffness).',
        'Review for foot clearance problems and hip flexor tightness or spasticity.');
    }
    const ankleRomM = mean([aL.rom, aR.rom]);
    const ankleReliable = !(isNum(ankleRomM) && ankleRomM > 55);
    if (ankleReliable && isNum(ankleRomM) && ankleRomM < 20) {
      sev = ankleRomM < 10 ? 'severe' : ankleRomM < 15 ? 'moderate' : 'mild';
      add('Kinematics', 'Ankle range of motion', fmt(ankleRomM, 1) + '° (L ' + fmt(aL.rom, 1) + '° / R ' + fmt(aR.rom, 1) + '°)', '20–38°', sev,
        'Reduced ankle excursion impairs shock absorption, tibial progression and push-off; seen in ankle stiffness, plantarflexor tightness or spasticity.',
        'Ankle mobility, gastrocnemius-soleus stretching, ankle dorsiflexor strengthening and orthotic review.');
    }
    const dorsiM = mean([aL.dorsiMax, aR.dorsiMax]);
    if (ankleReliable && isNum(dorsiM) && dorsiM < 5) {
      add('Kinematics', 'Peak ankle dorsiflexion', fmt(dorsiM, 1) + '°', '5–18°', dorsiM < 1 ? 'moderate' : 'mild',
        'Limited dorsiflexion restricts forward progression of the shank over the foot and swing-phase clearance.',
        'Ankle dorsiflexion mobility and tibialis anterior strengthening.');
    }
    const plantarM = mean([aL.plantarMax, aR.plantarMax]);
    if (ankleReliable && isNum(plantarM) && plantarM < 8) {
      add('Kinematics', 'Peak plantarflexion (push-off)', fmt(plantarM, 1) + '°', '8–22°', plantarM < 4 ? 'moderate' : 'mild',
        'Weak push-off reduces propulsion, walking speed and step length.',
        'Calf strengthening (plantarflexors) and push-off retraining.');
    }
    /* foot drop during swing (per side) */
    [['left', aL], ['right', aR]].forEach(function (pair) {
      const side = pair[0], A = pair[1];
      if (ankleReliable && isNum(A.swingMin) && A.swingMin < -5) {
        sev = A.swingMin < -15 ? 'severe' : A.swingMin < -10 ? 'moderate' : 'mild';
        add('Kinematics', 'Ankle position in swing (' + side + ' foot drop)', fmt(A.swingMin, 1) + '° (plantarflexed)', 'Dorsiflexed ≥ 0° during swing', sev,
          'The foot points down during swing on the ' + side + ' side, reducing toe clearance and increasing trip risk (foot drop).',
          'Assess ankle dorsiflexor strength and common peroneal nerve function; consider functional electrical stimulation or AFO.');
      }
    });

    /* ===================== POSTURE ===================== */
    const tr = K.trunk;
    if (isNum(tr.leanMean)) {
      if (tr.leanMean > 10) {
        sev = tr.leanMean > 22 ? 'severe' : tr.leanMean > 15 ? 'moderate' : 'mild';
        add('Posture', 'Trunk forward lean', fmt(tr.leanMean, 1) + '°', '< 10°', sev,
          'Excessive forward trunk lean (stooped posture) shifts the centre of mass forward and is typical of flexed-posture gait or weak hip extension.',
          'Upright posture re-education, hip extensor and trunk extensor strengthening.');
      } else if (tr.leanMean < -4) {
        add('Posture', 'Trunk backward lean', fmt(tr.leanMean, 1) + '°', '−3° to 10°', 'mild',
          'Backward trunk lean is often a compensation for weak hip extensors or knee instability.',
          'Hip extensor strengthening and posture re-education.');
      }
    }
    if (isNum(tr.tiltMean) && tr.tiltMean > 5) {
      add('Posture', 'Shoulder tilt', fmt(tr.tiltMean, 1) + '°', '< 5°', tr.tiltMean > 12 ? 'moderate' : 'mild',
        'Lateral tilt of the shoulder line suggests trunk asymmetry, scoliosis or unilateral weakness (camera must be perpendicular to the walkway for accuracy).',
        'Postural assessment and trunk stabilisation exercises.');
    }
    if (isNum(tr.oscillation_m)) {
      if (tr.oscillation_m > 0.065) {
        add('Posture', 'Vertical pelvis oscillation', fmt(tr.oscillation_m * 100, 1) + ' cm', '2–6 cm', tr.oscillation_m > 0.09 ? 'moderate' : 'mild',
          'Excessive vertical bounce wastes energy and may indicate weak stance-limb extensors or push-off compensation.',
          'Gait retraining for smoother weight transfer; hip/knee extensor strengthening.');
      } else if (tr.oscillation_m < 0.015) {
        add('Posture', 'Vertical pelvis oscillation', fmt(tr.oscillation_m * 100, 1) + ' cm', '2–6 cm', 'mild',
          'Reduced vertical excursion produces a flat, shuffling gait.',
          'Encourage ankle push-off and knee flexion in swing.');
      }
    }
    if (isNum(tr.armAsymPct) && tr.armAsymPct > 25) {
      sev = tr.armAsymPct > 45 ? 'moderate' : 'mild';
      add('Posture', 'Arm swing asymmetry', fmt(tr.armAsymPct, 1) + ' % (L ' + fmt(tr.armLeft_m * 100, 1) + ' cm / R ' + fmt(tr.armRight_m * 100, 1) + ' cm)', '< 25 % difference', sev,
        'Asymmetric arm swing accompanies unilateral upper-limb rigidity, weakness or reduced reciprocal coordination.',
        'Reciprocal arm-swing training and assessment of upper-limb function.');
    }
    const armAbsM = mean([tr.armLeft_m, tr.armRight_m]);
    if (isNum(armAbsM) && armAbsM < 0.10) {
      add('Posture', 'Arm swing amplitude', fmt(armAbsM * 100, 1) + ' cm', '15–40 cm', armAbsM < 0.05 ? 'moderate' : 'mild',
        'Reduced arm swing is a classic feature of Parkinsonian gait and upper-limb stiffness.',
        'Arm-swing facilitation, reciprocal movement training; neurological assessment if new.');
    }

    /* ===================== SYMMETRY ===================== */
    const asym = sy.asymmetryPct;
    if (isNum(asym) && asym > 10) {
      sev = asym > 25 ? 'severe' : asym > 15 ? 'moderate' : 'mild';
      add('Symmetry', 'Stride length asymmetry (SSI)', fmt(asym, 1) + ' % (SSI ' + fmt(sy.ssi, 2) + ')', '< 10 % (SSI 0.90–1.10)', sev,
        'Unequal stride length between limbs indicates unilateral weakness, pain, stiffness or balance compensation.',
        'Unilateral strengthening and step-length symmetry training (floor markers, mirror, metronome).');
    }
    if (isNum(sy.stepAsymPct) && sy.stepAsymPct > 10 && !(isNum(asym) && asym > 10 && Math.abs(sy.stepAsymPct - asym) < 4)) {
      sev = sy.stepAsymPct > 25 ? 'severe' : sy.stepAsymPct > 15 ? 'moderate' : 'mild';
      add('Symmetry', 'Step length asymmetry', fmt(sy.stepAsymPct, 1) + ' % (L→R ' + fmt(st.stepLength_m.LR, 2) + ' m / R→L ' + fmt(st.stepLength_m.RL, 2) + ' m)', '< 10 %', sev,
        'Unequal step lengths between sides indicate limb-to-limb difference in function or a protective (antalgic) strategy.',
        'Symmetrical step training; identify the limiting limb and address its deficit.');
    }
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8) {
      sev = sy.stanceAsymPct > 22 ? 'severe' : sy.stanceAsymPct > 14 ? 'moderate' : 'mild';
      add('Symmetry', 'Stance time asymmetry', fmt(sy.stanceAsymPct, 1) + ' % (L ' + fmt(st.stanceTime_s.left, 2) + ' s / R ' + fmt(st.stanceTime_s.right, 2) + ' s)', '< 8 %', sev,
        'Shorter stance on one limb indicates reduced weight-bearing tolerance (pain, weakness or instability) on that side.',
        'Progressive weight-bearing and single-leg balance training on the shorter-stance limb.');
    }
    if (isNum(sy.swingAsymPct) && sy.swingAsymPct > 12) {
      add('Symmetry', 'Swing time asymmetry', fmt(sy.swingAsymPct, 1) + ' % (L ' + fmt(st.swingTime_s.left, 2) + ' s / R ' + fmt(st.swingTime_s.right, 2) + ' s)', '< 12 %', sy.swingAsymPct > 25 ? 'moderate' : 'mild',
        'A longer swing phase suggests difficulty advancing or clearing the limb on that side.',
        'Evaluate swing-phase clearance, knee flexion and ankle dorsiflexion on the longer-swing side.');
    }
    const kneeRomAsym = isNum(sy.kneeRomRatio) ? Math.abs(1 - sy.kneeRomRatio) * 100 : NaN;
    if (isNum(kneeRomAsym) && kneeRomAsym > 15) {
      add('Symmetry', 'Knee ROM asymmetry', fmt(kneeRomAsym, 1) + ' % (L ' + fmt(kL.rom, 1) + '° / R ' + fmt(kR.rom, 1) + '°)', '< 15 %', kneeRomAsym > 30 ? 'moderate' : 'mild',
        'Asymmetric knee excursion suggests unilateral stiffness, weakness or altered movement control.',
        'Unilateral knee mobility and strengthening programme.');
    }
    const ankleRomAsym = isNum(sy.ankleRomRatio) ? Math.abs(1 - sy.ankleRomRatio) * 100 : NaN;
    if (ankleReliable && isNum(ankleRomAsym) && ankleRomAsym > 20) {
      add('Symmetry', 'Ankle ROM asymmetry', fmt(ankleRomAsym, 1) + ' % (L ' + fmt(aL.rom, 1) + '° / R ' + fmt(aR.rom, 1) + '°)', '< 20 %', ankleRomAsym > 35 ? 'moderate' : 'mild',
        'Asymmetric ankle excursion affects push-off and foot clearance on one side.',
        'Unilateral ankle mobility, calf stretching and dorsiflexor strengthening.');
    }

    /* ===================== VARIABILITY ===================== */
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 4) {
      sev = va.strideTimeCV > 9 ? 'severe' : va.strideTimeCV > 6 ? 'moderate' : 'mild';
      add('Variability', 'Stride time variability (CV)', fmt(va.strideTimeCV, 1) + ' %', '< 4 %', sev,
        'High stride-to-stride timing variability reflects impaired gait rhythm control and is linked to increased fall risk (ataxic, neurological or cautious gait).',
        'Balance, coordination and rhythm training; falls-risk assessment.');
    }
    if (isNum(va.strideLengthCV) && va.strideLengthCV > 4.5) {
      sev = va.strideLengthCV > 8 ? 'moderate' : 'mild';
      add('Variability', 'Stride length variability (CV)', fmt(va.strideLengthCV, 1) + ' %', '< 4.5 %', sev,
        'Inconsistent step placement indicates reduced locomotor control and increased instability.',
        'Walking consistency training, visual/auditory cueing and balance exercises.');
    }
    if (isNum(va.speedCV) && va.speedCV > 12) {
      add('Variability', 'Walking speed variability (CV)', fmt(va.speedCV, 1) + ' %', '< 12 %', va.speedCV > 20 ? 'moderate' : 'mild',
        'Fluctuating walking speed between strides suggests irregular gait control.', 'Pace training and endurance conditioning.');
    }

    /* ===================== PATTERN RECOGNITION ===================== */
    const patterns = {};
    function ev(id, name, weight, text, desc) {
      if (!patterns[id]) patterns[id] = { id: id, name: name, score: 0, evidence: [], description: desc || '' };
      if (isNum(weight) && weight > 0) { patterns[id].score += weight; patterns[id].evidence.push(text); }
    }
    function has(id) { return patterns[id] && patterns[id].score > 0; }
    const info = {
      hemiparetic: ['Hemiparetic / asymmetric pattern', 'One side moves differently from the other (reduced excursion, step length and stance on one limb) with reduced speed — typical of post-stroke or other unilateral neurological involvement.'],
      parkinsonian: ['Parkinsonian pattern', 'Short strides, slowed speed, stooped posture, reduced arm swing and reduced joint excursion with relatively symmetric involvement — consistent with basal-ganglia dysfunction.'],
      antalgic: ['Antalgic (pain-avoidance) pattern', 'Shortened stance time on one limb with a shorter opposite step and reduced speed — the typical pattern of weight-bearing pain or fear of loading one limb.'],
      ataxic: ['Ataxic / variable pattern', 'High stride-to-stride variability in timing and length — suggests impaired coordination or balance control.'],
      stiffKnee: ['Stiff-knee pattern', 'Reduced swing-phase knee flexion limits foot clearance and causes compensatory movements.'],
      footDrop: ['Foot drop pattern', 'Ankle remains plantarflexed during swing on one side — dorsiflexor weakness or common peroneal nerve involvement.'],
      cautious: ['Cautious / slow short-step pattern', 'Slow speed, short strides, prolonged double support and low variability — a protective gait strategy often seen in older adults or balance impairment.'],
      shortStep: ['Short-stepping pattern', 'Markedly reduced stride length, with or without rapid cadence.'],
      crouch: ['Crouch / flexed-knee pattern', 'The knee remains flexed throughout the gait cycle — increases quadriceps demand and energy cost.']
    };
    function P(id) { return info[id]; }

    /* hemiparetic */
    if (isNum(asym) && asym > 12) ev('hemiparetic', P('hemiparetic')[0], asym > 20 ? 2.5 : 1.5, 'Stride length asymmetry ' + fmt(asym, 1) + ' %', P('hemiparetic')[1]);
    [['left', kL, kR, aL, aR], ['right', kR, kL, aR, aL]].forEach(function (q) {
      const side = q[0], Ks = q[1], Ko = q[2], As = q[3], Ao = q[4];
      let w = 0, notes = [];
      if (isNum(Ks.peakSwing) && isNum(Ko.peakSwing) && Ko.peakSwing - Ks.peakSwing > 10) { w += 1.2; notes.push('lower swing knee flexion on ' + side + ' (' + fmt(Ks.peakSwing, 0) + '° vs ' + fmt(Ko.peakSwing, 0) + '°)'); }
      if (isNum(As.rom) && isNum(Ao.rom) && Ao.rom - As.rom > 8) { w += 1.0; notes.push('smaller ankle excursion on ' + side + ' (' + fmt(As.rom, 0) + '° vs ' + fmt(Ao.rom, 0) + '°)'); }
      if (isNum(Ks.rom) && isNum(Ko.rom) && Ko.rom - Ks.rom > 12) { w += 0.8; notes.push('smaller knee excursion on ' + side + ' (' + fmt(Ks.rom, 0) + '° vs ' + fmt(Ko.rom, 0) + '°)'); }
      if (w >= 1.2 && isNum(asym) && asym > 8) { w += 1; ev('hemiparetic', P('hemiparetic')[0], w, notes.join('; '), P('hemiparetic')[1]); }
    });
    if (has('hemiparetic') && isNum(speed) && speed < 0.95) ev('hemiparetic', P('hemiparetic')[0], 0.8, 'Reduced gait speed (' + fmt(speed, 2) + ' m/s)');
    if (isNum(tr.armAsymPct) && tr.armAsymPct > 30) ev('hemiparetic', P('hemiparetic')[0], 0.8, 'Arm swing asymmetry ' + fmt(tr.armAsymPct, 0) + ' %');

    /* parkinsonian */
    if (isNum(strideM) && strideM / H < 0.70) ev('parkinsonian', P('parkinsonian')[0], 1.5, 'Short stride length (' + fmt(strideM, 2) + ' m)', P('parkinsonian')[1]);
    if (isNum(speed) && speed < 0.9) ev('parkinsonian', P('parkinsonian')[0], 1.0, 'Slow gait speed (' + fmt(speed, 2) + ' m/s)');
    if (isNum(cad) && cad > 115 && isNum(strideM) && strideM / H < 0.80) ev('parkinsonian', P('parkinsonian')[0], 1.5, 'Rapid cadence with short steps (' + fmt(cad, 0) + ' steps/min)');
    if (isNum(armAbsM) && armAbsM < 0.10) ev('parkinsonian', P('parkinsonian')[0], 1.5, 'Reduced arm swing (' + fmt(armAbsM * 100, 0) + ' cm)');
    if (isNum(tr.leanMean) && tr.leanMean > 12) ev('parkinsonian', P('parkinsonian')[0], 1.3, 'Stooped forward posture (' + fmt(tr.leanMean, 0) + '°)');
    if (isNum(kneeSwingM) && kneeSwingM < 50 && isNum(hipRomM) && hipRomM < 32) ev('parkinsonian', P('parkinsonian')[0], 1.0, 'Reduced hip and knee excursion');
    if (isNum(asym) && asym < 8 && (isNum(cad) && cad > 115)) ev('parkinsonian', P('parkinsonian')[0], 0.6, 'Relatively symmetric rapid stepping');

    /* antalgic */
    if (isNum(sy.stanceAsymPct) && sy.stanceAsymPct > 8) ev('antalgic', P('antalgic')[0], 2.0, 'Stance time asymmetry ' + fmt(sy.stanceAsymPct, 1) + ' %', P('antalgic')[1]);
    if (isNum(sy.stepAsymPct) && sy.stepAsymPct > 8) ev('antalgic', P('antalgic')[0], 1.5, 'Step length asymmetry ' + fmt(sy.stepAsymPct, 1) + ' %');
    if (isNum(st.singleSupportPct.left) && isNum(st.singleSupportPct.right) && Math.abs(st.singleSupportPct.left - st.singleSupportPct.right) > 6) ev('antalgic', P('antalgic')[0], 1.2, 'Single support asymmetry (L ' + fmt(st.singleSupportPct.left, 1) + ' % / R ' + fmt(st.singleSupportPct.right, 1) + ' %)');
    if (has('antalgic') && isNum(speed) && speed < 1.0) ev('antalgic', P('antalgic')[0], 0.6, 'Reduced gait speed');

    /* ataxic */
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 6) ev('ataxic', P('ataxic')[0], 2.2, 'Stride time CV ' + fmt(va.strideTimeCV, 1) + ' %', P('ataxic')[1]);
    if (isNum(va.strideLengthCV) && va.strideLengthCV > 7) ev('ataxic', P('ataxic')[0], 1.6, 'Stride length CV ' + fmt(va.strideLengthCV, 1) + ' %');
    if (isNum(va.stepTimeCV) && va.stepTimeCV > 8) ev('ataxic', P('ataxic')[0], 0.8, 'Step time CV ' + fmt(va.stepTimeCV, 1) + ' %');

    /* stiff knee */
    if (isNum(kneeSwingM) && kneeSwingM < 48) ev('stiffKnee', P('stiffKnee')[0], (48 - kneeSwingM) / 6 + 1, 'Peak swing knee flexion ' + fmt(kneeSwingM, 0) + '°', P('stiffKnee')[1]);
    if (isNum(kneeRomM) && kneeRomM < 45) ev('stiffKnee', P('stiffKnee')[0], 1, 'Knee ROM ' + fmt(kneeRomM, 0) + '°');

    /* foot drop */
    [['left', aL], ['right', aR]].forEach(function (q) {
      if (ankleReliable && isNum(q[1].swingMin) && q[1].swingMin < -5) ev('footDrop', P('footDrop')[0], (q[0] === 'left' ? 2.6 : 2.4) + (-q[1].swingMin) / 10, cap(q[0]) + ' ankle ' + fmt(q[1].swingMin, 0) + '° in swing (plantarflexed)', P('footDrop')[1]);
    });

    /* cautious */
    if (isNum(speed) && speed < 0.85) ev('cautious', P('cautious')[0], 1.0, 'Slow gait speed (' + fmt(speed, 2) + ' m/s)', P('cautious')[1]);
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > 27) ev('cautious', P('cautious')[0], 1.6, 'Prolonged double support (' + fmt(st.doubleSupportPct, 1) + ' %)');
    if (isNum(strideM) && strideM / H < 0.72) ev('cautious', P('cautious')[0], 1.0, 'Short stride length');
    if (isNum(va.strideTimeCV) && va.strideTimeCV < 4.5) ev('cautious', P('cautious')[0], 0.8, 'Low variability (protective, consistent pattern)');
    if (has('cautious') && isNum(symmetryIndexSafe()) && symmetryIndexSafe() > 85) ev('cautious', P('cautious')[0], 0.5, 'Relatively symmetric pattern');
    function symmetryIndexSafe() { return sy.index; }

    /* short stepping */
    if (isNum(strideM) && strideM / H < 0.68) ev('shortStep', P('shortStep')[0], 1.8, 'Stride length ' + fmt(strideM, 2) + ' m (' + fmt(strideM / H, 2) + ' × height)', P('shortStep')[1]);
    if (isNum(cad) && cad > 125 && isNum(strideM) && strideM / H < 0.85) ev('shortStep', P('shortStep')[0], 1.2, 'Casual rapid cadence (' + fmt(cad, 0) + ' steps/min)');

    /* crouch */
    if (isNum(kneeMinM) && kneeMinM > 12) ev('crouch', P('crouch')[0], 1.5 + kneeMinM / 20, 'Knee remains flexed (minimum ' + fmt(kneeMinM, 0) + '°)', P('crouch')[1]);

    /* v2.0 cross-check: unilateral neurological pattern needs concordant unilateral
       kinematic evidence. If bilateral knee and ankle ROM symmetry are both > 90/100
       and arm swing is symmetric, do not flag a hemiparetic pattern. */
    const romSymBilateral = isNum(sy.kneeRomSI) && isNum(sy.ankleRomSI) && sy.kneeRomSI > 90 && sy.ankleRomSI > 90;
    const armAsymMarked = isNum(tr.armAsymPct) && tr.armAsymPct > 25;
    const impressions = Object.keys(patterns).map(function (k) { return patterns[k]; })
      .filter(function (p) { return p.score >= 2.4; })
      .filter(function (p) { return !(p.id === 'hemiparetic' && romSymBilateral && !armAsymMarked); })
      .sort(function (x, y) { return y.score - x.score; })
      .slice(0, 3)
      .map(function (p) {
        /* bounded confidence curve; dampened when screening quality is suboptimal */
        let c = 40 + 55 * (1 - Math.exp(-p.score / 6));
        if (qualitySuboptimal) c *= 0.85;
        return { id: p.id, name: p.name, description: p.description, evidence: p.evidence, confidence: Math.round(clamp(c, 40, 88)) };
      });

    /* ===================== SCORE & CLASSIFICATION ===================== */
    /* v2.0 bounded score: weighted exponential decay (never collapses to 0 from one noisy parameter) */
    let penalty = 0;
    let hasModerate = false, hasSevere = false;
    flags.forEach(function (f) {
      penalty += (SEV_W[f.severity] || 0);
      if (f.severity === 'moderate') hasModerate = true;
      if (f.severity === 'severe') hasSevere = true;
    });
    let score = Math.round(100 * Math.exp(-penalty / 65));
    score = Math.round(clamp(score, 0, 100));
    if (!isNum(speed) && !isNum(cad) && !isNum(kneeRomM)) score = Math.min(score, 55);
    const isNormal = score >= 85 && !hasModerate && !hasSevere;
    const label = isNormal ? 'Normal gait' : 'Abnormal gait';
    const abnormalProb = isNormal ? Math.round(clamp(100 - score, 2, 15)) : Math.round(clamp(100 - score, 35, 92));

    /* fall risk */
    let risk = 0;
    if (isNum(speed)) { if (speed < 0.6) risk += 3; else if (speed < 0.8) risk += 2; else if (speed < 1.0) risk += 0.8; }
    if (isNum(va.strideTimeCV)) { if (va.strideTimeCV > 9) risk += 3; else if (va.strideTimeCV > 6) risk += 1.6; else if (va.strideTimeCV > 4.5) risk += 0.6; }
    if (isNum(asym) && asym > 15) risk += 1.6;
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > 27) risk += 1.4;
    if (isNum(kneeSwingM) && kneeSwingM < 45) risk += 0.9;
    if (isNum(strideM) && strideM / H < 0.62) risk += 1.0;
    const fallRisk = risk >= 4.5 ? 'High' : risk >= 2.2 ? 'Moderate' : 'Low';
    const fallNotes = [];
    if (isNum(speed) && speed < 0.8) fallNotes.push('slow gait speed');
    if (isNum(va.strideTimeCV) && va.strideTimeCV > 6) fallNotes.push('high stride-time variability');
    if (isNum(asym) && asym > 15) fallNotes.push('marked asymmetry');
    if (isNum(st.doubleSupportPct) && st.doubleSupportPct > 27) fallNotes.push('prolonged double support');

    /* ===================== RECOMMENDATIONS ===================== */
    const recs = [];
    function rec(title, text, priority) { recs.push({ title: title, text: text, priority: priority || 'routine' }); }
    const ids = impressions.map(function (p) { return p.id; });
    if (ids.indexOf('parkinsonian') >= 0) {
      rec('Neurology referral', 'Features are consistent with a Parkinsonian gait pattern. Refer for neurological assessment (and physiotherapy in a Parkinson-specific programme with cueing).', 'priority');
      rec('Cueing-based gait training', 'Use external rhythmic/visual cues to normalise step length and cadence; practise large-amplitude movements and turning.', 'priority');
    }
    if (ids.indexOf('hemiparetic') >= 0) {
      rec('Neuro-rehabilitation review', 'Asymmetric limb performance suggests unilateral neurological involvement. Refer for neurological/neuro-rehabilitation assessment.', 'priority');
      rec('Symmetry-focused gait retraining', 'Use step-length symmetry drills, body-weight-supported or treadmill training and functional electrical stimulation if indicated.', 'priority');
    }
    if (ids.indexOf('footDrop') >= 0) {
      rec('Foot-drop management', 'Assess ankle dorsiflexor strength and common peroneal nerve function. Consider functional electrical stimulation or an ankle-foot orthosis (AFO).', 'priority');
    }
    if (ids.indexOf('antalgic') >= 0) {
      rec('Pain and weight-bearing review', 'Antalgic features are present. Identify the painful limb (musculoskeletal or orthopaedic review), address pain, and progress weight-bearing on the affected limb.', 'priority');
    }
    if (ids.indexOf('ataxic') >= 0) {
      rec('Balance and coordination assessment', 'High gait variability warrants a comprehensive balance/neurological assessment and a falls-prevention programme.', 'priority');
    }
    if (ids.indexOf('stiffKnee') >= 0) {
      rec('Swing-phase knee flexion training', 'Obstacle-crossing drills, knee-flexion facilitation, hamstring and hip-flexor mobility to improve foot clearance.', 'routine');
    }
    if (ids.indexOf('crouch') >= 0) {
      rec('Crouch-gait management', 'Knee extension mobility, quadriceps strengthening and gait retraining; consider orthotic assessment.', 'routine');
    }
    if (fallRisk !== 'Low') {
      rec('Falls-prevention programme', 'Fall risk is ' + fallRisk.toLowerCase() + ' (' + (fallNotes.join(', ') || 'based on gait parameters') + '). Provide balance training, environmental review and strength work.', fallRisk === 'High' ? 'priority' : 'routine');
    }
    /* dedupe advice lines from flags (top by severity) */
    const adviceSeen = {};
    flags.slice().sort(function (x, y) { return SEV_RANK[y.severity] - SEV_RANK[x.severity]; }).forEach(function (f) {
      if (f.advice && !adviceSeen[f.advice]) { adviceSeen[f.advice] = 1; rec('Target: ' + f.parameter, f.advice, f.severity === 'severe' ? 'priority' : 'routine'); }
    });
    if (!recs.length) {
      rec('Maintain function', 'No clinically relevant deviation was detected. Continue regular physical activity, strength and balance exercise, and repeat gait assessment if symptoms change.');
    }
    if (isNum(speed) && speed >= 1.0 && isNormal) rec('Preventive conditioning', 'Walking speed is within the normal range. Maintain aerobic activity and lower-limb strength to preserve mobility.', 'routine');

    /* ===================== NARRATIVE ===================== */
    const patientName = a._patient && a._patient.name ? a._patient.name : 'the participant';
    const overall = score;
    const N = {};
    let top = impressions.length ? impressions[0] : null;
    N.summary = 'Automated three-dimensional (3D world-landmark) video gait analysis was performed for ' + patientName + '. ' +
      (isNum(speed) ? 'Comfortable walking speed was ' + fmt(speed, 2) + ' m/s (' + fmt(speed * 3.6, 1) + ' km/h) with a cadence of ' + fmt(cad, 0) + ' steps/min, stride length of ' + fmt(strideM, 2) + ' m and step length of ' + fmt(stepM, 2) + ' m. ' : 'Spatiotemporal parameters were partially available. ') +
      'The overall Gait Health Score is ' + overall + '/100 and the pattern is classified as ' + label.toLowerCase() + ' (probability of abnormality ' + abnormalProb + '%). ' +
      (top ? 'The leading clinical impression is a ' + top.name.toLowerCase() + ' (confidence ' + top.confidence + '%).' : 'No specific pathological gait pattern was identified.') +
      ' Estimated fall risk is ' + fallRisk.toLowerCase() + '. ' +
      'Screening quality: ' + (q.screeningQuality || 'Good') + '.';


    const slopeWord = function (v, lo, hi) { return v < lo ? 'below' : v > hi ? 'above' : 'within'; };
    N.spatiotemporal = isNum(speed) ?
      'Walking speed (' + fmt(speed, 2) + ' m/s) was ' + slopeWord(speed, norm.speed[0], norm.speed[1]) + ' the adult reference range of 1.0–1.6 m/s. ' +
      'Stride length averaged ' + fmt(strideM, 2) + ' m (' + fmt(strideM / H, 2) + ' × body height) and step length ' + fmt(stepM, 2) + ' m. ' +
      'Cadence was ' + fmt(cad, 1) + ' steps/min; mean stride time was ' + fmt(strideTimeM, 2) + ' s and mean step time ' + fmt(st.stepTime_s.mean, 2) + ' s. ' +
      (isNum(st.doubleSupportPct) ? 'Double support occupied ' + fmt(st.doubleSupportPct, 1) + '% of the gait cycle with single support ' + fmt(st.singleSupportPct.left, 1) + '% (left) and ' + fmt(st.singleSupportPct.right, 1) + '% (right). ' : '') +
      'Stance phase was ' + fmt(st.stancePct.left, 1) + '% (left) and ' + fmt(st.stancePct.right, 1) + '% (right), compared with 56–64% in normal level walking. ' +
      'A total of ' + st.steps + ' steps and ' + st.cycles + ' complete gait cycles were analysed over ' + fmt(a.calibration.distanceCoveredM, 2) + ' m of walking.'
      : 'Spatiotemporal analysis was limited because foot-strike events could not be reliably detected. Ensure a steady side view with the whole body and both feet visible.';

    N.kinematics = 'Sagittal joint kinematics: knee range of motion averaged ' + fmt(kneeRomM, 1) + '° (reference 48–72°), with peak swing-phase knee flexion of ' + fmt(kneeSwingM, 1) + '° (reference 50–72°) and knee flexion at heel strike of ' + fmt(kneeHSM, 1) + '°. ' +
      'Hip range of motion averaged ' + fmt(hipRomM, 1) + '° (reference 30–50°) with peak hip flexion ' + fmt(hipFlexM, 1) + '° and terminal-stance extension of ' + fmt(Math.abs(Math.min(0, hipExtM)), 1) + '°. ' +
      'Ankle range of motion averaged ' + fmt(ankleRomM, 1) + '° (reference 20–38°), with peak dorsiflexion ' + fmt(dorsiM, 1) + '° and peak plantarflexion (push-off) ' + fmt(plantarM, 1) + '°. ' +
      'Mean trunk lean was ' + fmt(tr.leanMean, 1) + '° (forward positive), shoulder tilt ' + fmt(tr.tiltMean, 1) + '°, vertical pelvis oscillation ' + fmt(tr.oscillation_m * 100, 1) + ' cm and arm-swing amplitude ' + fmt(tr.armLeft_m * 100, 1) + ' cm (left) / ' + fmt(tr.armRight_m * 100, 1) + ' cm (right).';

    N.symmetry = 'Bilateral symmetry: the Stride Symmetry Index (left/right stride length) was ' + fmt(sy.ssi, 2) + ' (1.00 = perfect symmetry; reference 0.90–1.10), corresponding to a stride-length asymmetry of ' + fmt(asym, 1) + '%. ' +
      'Step-length asymmetry was ' + fmt(sy.stepAsymPct, 1) + '%, stance-time asymmetry ' + fmt(sy.stanceAsymPct, 1) + '% and swing-time asymmetry ' + fmt(sy.swingAsymPct, 1) + '%. ' +
      'The composite symmetry index was ' + fmt(sy.index, 1) + '/100 (' + sy.level + '). ' +
      'Stride-to-stride variability: stride time CV ' + fmt(va.strideTimeCV, 1) + '%, stride length CV ' + fmt(va.strideLengthCV, 1) + '% and step time CV ' + fmt(va.stepTimeCV, 1) + '% (reference < 4%).';

    N.impression = top ?
      'Pattern interpretation: the findings best fit a ' + top.name.toLowerCase() + '. ' + top.description + ' Supporting observations: ' + top.evidence.join('; ') + '.' +
      (impressions.length > 1 ? ' Secondary consideration: ' + impressions.slice(1).map(function (p) { return p.name.toLowerCase(); }).join(' and ') + '.' : '')
      : 'Pattern interpretation: no specific pathological gait pattern reached the recognition threshold. Findings should be interpreted together with the clinical examination.';
    if (flags.length === 0) N.impression += ' No gait parameter fell outside its reference range.';

    N.limitations = 'This analysis uses a single camera and markerless pose estimation. Version 2.0 uses MediaPipe 3D world landmarks (metres, origin at the hip centre), a zero-lag 4th-order Butterworth low-pass filter (6 Hz for normal frame rates), a visibility gate for the feet, dynamic per-frame stature scaling, and hip-relative step length (distance between the ankles at heel strike) with speed = step length × cadence ÷ 60. This compensates for camera panning (moving camera / treadmill-like video) and 45° oblique views. A recording quality gate reports camera viewing angle, panning and foot visibility, and dampens confidence and probabilities when quality is suboptimal. It does not measure frontal-plane pelvic drop, ground reaction forces or joint moments. Results support — and do not replace — assessment by a qualified physiotherapist or physician.';

    /* ===================== RESULT ===================== */
    const out = {
      flags: flags,
      flagCounts: { mild: flags.filter(function (f) { return f.severity === 'mild'; }).length, moderate: flags.filter(function (f) { return f.severity === 'moderate'; }).length, severe: flags.filter(function (f) { return f.severity === 'severe'; }).length },
      impressions: impressions,
      classification: { label: label, isNormal: isNormal, score: score, abnormalProbability: abnormalProb, fallRisk: fallRisk, fallNotes: fallNotes, impressionTop: top ? top.name : 'No specific pattern' },
      recommendations: recs,
      narrative: N
    };
    return out;
  }

  global.GaitClinical = { evaluate: evaluate };
})(typeof window !== 'undefined' ? window : globalThis);
