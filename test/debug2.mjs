import fs from 'node:fs'; import vm from 'node:vm';
const code = fs.readFileSync('app/js/gait-core.js','utf8');
const ctx = { console, Math, Float64Array, Float32Array, Uint8Array, Array, Number, isFinite, Date, JSON }; ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx); vm.runInContext(code, ctx);
const G = ctx.GaitCore;
const j = JSON.parse(fs.readFileSync('test/out/normal.json','utf8'));
const frames = j.frames; const aspect = j.result.quality.aspect;
const S = G._internal.buildSeries(frames, aspect);
const reachL = new Float32Array(S.t.length).fill(NaN), reachR = new Float32Array(S.t.length).fill(NaN);
for (let i=0;i<S.t.length;i++){ if (isFinite(S.cL[i]) && isFinite(S.pelY[i])) reachL[i]=S.cL[i]-S.pelY[i]; if (isFinite(S.cR[i]) && isFinite(S.pelY[i])) reachR[i]=S.cR[i]-S.pelY[i]; }
const eL = G._internal.detectHeelStrikes(S.t, reachL), eR = G._internal.detectHeelStrikes(S.t, reachR);
console.log('reach strikes L', eL.map(e=>e.t.toFixed(2)+'('+e.prom.toFixed(3)+')').join(' '));
console.log('reach strikes R', eR.map(e=>e.t.toFixed(2)+'('+e.prom.toFixed(3)+')').join(' '));
// sparkline for first loop
const N=36;
for (let k=0;k<70;k++){
  const i=k*4; if(i>=S.t.length) break;
  const a=reachL[i], b=reachR[i];
  const bar=(v,lo,hi)=>{ if(!isFinite(v)) return ' '.repeat(N); const n=Math.max(0,Math.min(N,Math.round((v-lo)/(hi-lo)*N))); return ' '.repeat(n)+'|'; };
  console.log(S.t[i].toFixed(2), 'L['+bar(a,0.33,0.50).padEnd(N+1)+']', 'R['+bar(b,0.33,0.50).padEnd(N+1)+']', 'pelY', S.pelY[i]?.toFixed(3));
}
