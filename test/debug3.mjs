import fs from 'node:fs'; import vm from 'node:vm';
const code = fs.readFileSync('app/js/gait-core.js','utf8');
const ctx = { console, Math, Float64Array, Float32Array, Uint8Array, Array, Number, isFinite, Date, JSON }; ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx); vm.runInContext(code, ctx);
const G = ctx.GaitCore;
const j = JSON.parse(fs.readFileSync(process.argv[2] || 'test/out/normal.json','utf8'));
const frames = j.frames; const aspect = j.result.quality.aspect;
const S = G._internal.buildSeries(frames, aspect);
const f = S.facing;
const N = S.t.length;
const relL = new Float32Array(N).fill(NaN), relR = new Float32Array(N).fill(NaN);
for (let i=0;i<N;i++){ if (isFinite(S.fxL[i]) && isFinite(S.pelX[i])) relL[i]=f*(S.fxL[i]-S.pelX[i]); if (isFinite(S.fxR[i]) && isFinite(S.pelX[i])) relR[i]=f*(S.fxR[i]-S.pelX[i]); }
console.log('t     relL   relR   knL  knR   cL     cR    hipL hipR');
for (let i=0;i<N;i+=2){ console.log(S.t[i].toFixed(2), relL[i]?.toFixed(3), relR[i]?.toFixed(3), ' ', S.kneeL[i]?.toFixed(0), S.kneeR[i]?.toFixed(0), ' ', S.cL[i]?.toFixed(3), S.cR[i]?.toFixed(3), ' ', S.hipL[i]?.toFixed(0), S.hipR[i]?.toFixed(0)); }
