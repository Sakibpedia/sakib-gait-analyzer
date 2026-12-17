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
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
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

/** Detect one pose. Returns Array(33) of [x, y, visibility] in normalized image coordinates, or null. */
export function detect(source, timestampMs) {
  if (!landmarker) return null;
  clock = Math.max(clock + 1, Math.round(timestampMs));
  const res = landmarker.detectForVideo(source, clock);
  if (!res || !res.landmarks || !res.landmarks.length) return null;
  const lm = res.landmarks[0];
  if (!lm || lm.length < 33) return null;
  const pts = new Array(33);
  for (let i = 0; i < 33; i++) {
    const l = lm[i];
    pts[i] = [l.x, l.y, l.visibility === undefined ? (l.presence === undefined ? 1 : l.presence) : l.visibility];
  }
  return pts;
}

/** Advance the internal video clock so a new recording/analysis run never sends decreasing timestamps. */
export function resetTimeline() {
  clock += 120000;
}
