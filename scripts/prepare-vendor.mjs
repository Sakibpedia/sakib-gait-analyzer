// Copies browser vendor libraries from node_modules into app/vendor (offline use).
import { mkdirSync, copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const vendor = join(root, 'app', 'vendor');
mkdirSync(join(vendor, 'wasm'), { recursive: true });

function cp(src, dst) {
  if (!existsSync(src)) { console.error('MISSING: ' + src); process.exitCode = 1; return; }
  copyFileSync(src, dst);
  console.log('copied ' + dst.replace(root + '\\', '').replace(root + '/', '') + '  (' + statSync(dst).size + ' bytes)');
}

// MediaPipe Tasks Vision
cp(join(nm, '@mediapipe', 'tasks-vision', 'vision_bundle.mjs'), join(vendor, 'vision_bundle.mjs'));
const wasmDir = join(nm, '@mediapipe', 'tasks-vision', 'wasm');
for (const f of readdirSync(wasmDir)) {
  if (/\.(js|wasm)$/.test(f)) cp(join(wasmDir, f), join(vendor, 'wasm', f));
}

// jsPDF (UMD build)
const jspdfCandidates = [
  join(nm, 'jspdf', 'dist', 'jspdf.umd.min.js'),
  join(nm, 'jspdf', 'dist', 'jspdf.umd.js')
];
const jspdf = jspdfCandidates.find(p => existsSync(p));
if (jspdf) cp(jspdf, join(vendor, 'jspdf.umd.min.js')); else { console.error('MISSING jsPDF'); process.exitCode = 1; }

// html2canvas
cp(join(nm, 'html2canvas', 'dist', 'html2canvas.min.js'), join(vendor, 'html2canvas.min.js'));

// Model file must already exist (downloaded separately)
const model = join(vendor, 'pose_landmarker_full.task');
if (!existsSync(model)) { console.error('MISSING model: ' + model); process.exitCode = 1; }
else console.log('model ok (' + statSync(model).size + ' bytes)');
