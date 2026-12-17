import fs from 'node:fs';
const j = JSON.parse(fs.readFileSync(process.argv[2] || 'test/out/normal.json','utf8'));
console.log('ok', j.ok, 'err', j.error && j.error.slice(0,700));
if (!j.result) process.exit(0);
const r = j.result, s = r.spatiotemporal, k = r.kinematics;
const rd = (v, d=1) => (v===null||v===undefined) ? null : (typeof v==='number' ? +v.toFixed(d) : v);
console.log(JSON.stringify({
  quality: r.quality,
  strikes: r.events.strikes.map(e=>e.side[0]+e.t),
  cycles: r.events.cycles.map(c=>({s:c.side[0], t0:c.tStart, t1:c.tEnd, to:c.toeOff, st:c.stancePct, sl:c.strideLength})),
  cal: {facing:r.calibration.facing, scale:rd(r.calibration.scaleMPerUnit,2), dist:r.calibration.distanceCoveredM, walkDur:r.calibration.walkDuration_s},
  sp: {speed:rd(s.speed_mps,2), walkSpeed:rd(s.walkSpeed_mps,2), cad:rd(s.cadence_spm,0), strides:[rd(s.strideLength_m.left,2), rd(s.strideLength_m.right,2)], steps:[rd(s.stepLength_m.LR,2), rd(s.stepLength_m.RL,2)], strideT:rd(s.strideTime_s.mean,2), stancePct:[rd(s.stancePct.left), rd(s.stancePct.right)], ds:rd(s.doubleSupportPct), single:[rd(s.singleSupportPct.left), rd(s.singleSupportPct.right)]},
  knee: {L:{rom:rd(k.knee.left.rom),min:rd(k.knee.left.min),max:rd(k.knee.left.max),hs:rd(k.knee.left.atHS),sw:rd(k.knee.left.peakSwing),st:rd(k.knee.left.peakStance)}, R:{rom:rd(k.knee.right.rom),min:rd(k.knee.right.min),max:rd(k.knee.right.max),hs:rd(k.knee.right.atHS),sw:rd(k.knee.right.peakSwing),st:rd(k.knee.right.peakStance)}},
  hip: {L:{rom:rd(k.hip.left.rom),max:rd(k.hip.left.max),min:rd(k.hip.left.min),hs:rd(k.hip.left.atHS)}, R:{rom:rd(k.hip.right.rom),max:rd(k.hip.right.max),min:rd(k.hip.right.min),hs:rd(k.hip.right.atHS)}},
  ank: {L:{rom:rd(k.ankle.left.rom),max:rd(k.ankle.left.max),min:rd(k.ankle.left.min),hs:rd(k.ankle.left.atHS),to:rd(k.ankle.left.atTO),sw:rd(k.ankle.left.swingMin)}, R:{rom:rd(k.ankle.right.rom),max:rd(k.ankle.right.max),min:rd(k.ankle.right.min),hs:rd(k.ankle.right.atHS),to:rd(k.ankle.right.atTO),sw:rd(k.ankle.right.swingMin)}},
  trunk: {lean:rd(k.trunk.leanMean), tilt:rd(k.trunk.tiltMean), osc_cm:rd(k.trunk.oscillation_m*100), armL:rd(k.trunk.armLeft_m*100), armR:rd(k.trunk.armRight_m*100), armAsym:rd(k.trunk.armAsymPct)},
  sym: {ssi:rd(r.symmetry.ssi,2), asym:rd(r.symmetry.asymmetryPct), idx:rd(r.symmetry.index)},
  var: r.variability,
  cls: r.clinical.classification,
  flags: r.flags,
  impressions: r.clinical.impressions.map(i=>i.name+' '+i.confidence+' :: '+i.evidence.join(' | ')),
}, null, 1));
