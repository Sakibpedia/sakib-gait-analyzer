import fs from 'node:fs'; import vm from 'node:vm';
const code = fs.readFileSync('app/js/gait-core.js','utf8');
const ctx = { console, Math, Float64Array, Float32Array, Uint8Array, Array, Number, isFinite, Date, JSON }; ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx); vm.runInContext(code, ctx);
const G = ctx.GaitCore;
const j = JSON.parse(fs.readFileSync(process.argv[2] || 'test/out/normal.json','utf8'));
const frames = j.frames; const aspect = j.result.quality.aspect;
const S = G._internal.buildSeries(frames, aspect);
const f = S.facing, N = S.t.length;
function rel(ankIdx){ const a = new Float32Array(N).fill(NaN); for (let i=0;i<N;i++){ const p=frames[i].p[ankIdx]; if (p && p[2]>0.25 && isFinite(S.pelX[i])) a[i] = f*(p[0]*aspect - S.pelX[i]); } return a; }
for (const [name, idx] of [['L',27],['R',28]]) {
  const r = rel(idx);
  const ev = G._internal.detectHeelStrikes(S.t, r);
  console.log('ankleRel', name, ev.map(e=>e.t.toFixed(2)+'('+e.prom.toFixed(3)+')').join(' '));
  // also heel
  const h = rel(idx+2);
  const ev2 = G._internal.detectHeelStrikes(S.t, h);
  console.log('heelRel ', name, ev2.map(e=>e.t.toFixed(2)+'('+e.prom.toFixed(3)+')').join(' '));
}
