import fs from 'node:fs'; import vm from 'node:vm';
const code = fs.readFileSync('app/js/gait-core.js','utf8');
const ctx = { console, Math, Float64Array, Float32Array, Uint8Array, Array, Number, isFinite, Date, JSON }; ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx); vm.runInContext(code, ctx);
const G = ctx.GaitCore;
const j = JSON.parse(fs.readFileSync(process.argv[2] || 'test/out/normal.json','utf8'));
const frames = j.frames; const aspect = j.result.quality.aspect;
const S = G._internal.buildSeries(frames, aspect);
console.log('frames', frames.length, 'facing', S.facing);
const evL = G._internal.detectHeelStrikes(S.t, S.cL), evR = G._internal.detectHeelStrikes(S.t, S.cR);
console.log('raw strikes L', evL.map(e=>e.t.toFixed(2)+'('+e.prom.toFixed(3)+')').join(' '));
console.log('raw strikes R', evR.map(e=>e.t.toFixed(2)+'('+e.prom.toFixed(3)+')').join(' '));
const step = Number(process.argv[3] || 3);
for (let i=0;i<frames.length;i+=step){
  const t=S.t[i];
  console.log(t.toFixed(2), 'cL', S.cL[i]?.toFixed(3), 'cR', S.cR[i]?.toFixed(3), '| knL', S.kneeL[i]?.toFixed(0), 'knR', S.kneeR[i]?.toFixed(0), '| anL', S.ankleL[i]?.toFixed(0), 'anR', S.ankleR[i]?.toFixed(0), '| pelX', S.pelX[i]?.toFixed(3));
}
