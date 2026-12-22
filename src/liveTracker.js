import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { MODEL_URL, WASM_URL } from './recordingData.js'

// Only the worker requests GPU acceleration. The final page fallback uses CPU.
export async function loadLiveTracker(moduleWorker = false, delegate = 'CPU') {
  const files = await FilesetResolver.forVisionTasks(WASM_URL, moduleWorker)
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO', numHands: 2,
  })
}
