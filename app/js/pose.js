/* Sakib Gait Analyzer — pose.js
 * MediaPipe Pose Landmarker wrapper (local model, offline, on-device). */

let landmarker = null;
let loading = null;
let clock = 0;
let activeDelegate = 'GPU';

export function isReady() { return !!landmarker; }
export function delegate() { return activeDelegate; }

export async function ensurePose(onStatus) {
  if (landmarker) return landmarker;
  if (loading) return loading;
  loading = (async () => {
    if (onStatus) onStatus('Loading AI pose model…');
    const vision = await import('../vendor/vision_bundle.mjs');
    const wasmPath = new URL('../vendor/wasm', import.meta.url).href;
    const fileset = await vision.FilesetResolver.forVisionTasks(wasmPath);
    const modelPath = new URL('../vendor/pose_landmarker_full.task', import.meta.url).href;
    const make = function (delegateName) {
      return vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelPath, delegate: delegateName },
        runningMode: 'VIDEO',
        numPoses: 3,
        minPoseDetectionConfidence: 0.3,
        minPosePresenceConfidence: 0.3,
        minTrackingConfidence: 0.3
      });
    };
    try {
      landmarker = await make('GPU');
      activeDelegate = 'GPU';
    } catch (e) {
      console.warn('GPU delegate unavailable, falling back to CPU:', e && e.message);
      landmarker = await make('CPU');
      activeDelegate = 'CPU';
    }
    if (onStatus) onStatus('AI model ready');
    return landmarker;
  })();
  try { return await loading; }
  catch (e) { loading = null; throw e; }
}

/** Detect up to 3 poses in one frame. Returns array (possibly empty) of
 * { landmarks: Array(33) of [x, y, visibility] (image),
 *   world: Array(33) of [x, y, z, visibility] (metres, origin at hip centre) | null }. */
export function detectAll(source, timestampMs) {
  if (!landmarker) return [];
  clock = Math.max(clock + 1, Math.round(timestampMs));
  const res = landmarker.detectForVideo(source, clock);
  const out = [];
  if (!res || !res.landmarks || !res.landmarks.length) return out;
  for (let p = 0; p < res.landmarks.length; p++) {
    const lm = res.landmarks[p];
    if (!lm || lm.length < 33) continue;
    const pts = new Array(33);
    for (let i = 0; i < 33; i++) {
      const l = lm[i];
      pts[i] = [l.x, l.y, l.visibility === undefined ? (l.presence === undefined ? 1 : l.presence) : l.visibility];
    }
    let world = null;
    const wl = res.worldLandmarks && res.worldLandmarks[p];
    if (wl && wl.length >= 33) {
      world = new Array(33);
      for (let i = 0; i < 33; i++) {
        const w = wl[i];
        world[i] = [w.x, w.y, w.z, pts[i][2]];
      }
    }
    out.push({ landmarks: pts, world: world });
  }
  return out;
}

/** Detect the first/primary pose. Returns { landmarks, world } or null. */
export function detectFull(source, timestampMs) {
  const all = detectAll(source, timestampMs);
  return all.length ? all[0] : null;
}

/** Detect one pose. Returns Array(33) of [x, y, visibility] in normalized image coordinates, or null. */
export function detect(source, timestampMs) {
  const r = detectFull(source, timestampMs);
  return r ? r.landmarks : null;
}

/** Advance the internal video clock so a new recording/analysis run never sends decreasing timestamps. */
export function resetTimeline() {
  clock += 120000;
}
