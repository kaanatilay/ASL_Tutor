import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { captureFrame, MODEL_URL, seekVideo, TRACKER, WASM_URL } from './recordingData.js'

// Sample [start, end) using the source video's timeline so overlays can follow its playhead.
export async function trackInterval(video, startMs, endMs, signal, onProgress) {
  const stepMs = 1000 / TRACKER.settings.sampleRateHz
  const files = await FilesetResolver.forVisionTasks(WASM_URL)
  signal.throwIfAborted()
  const tracker = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL_URL },
    runningMode: 'VIDEO',
    numHands: TRACKER.settings.numHands,
  })
  try {
    const frames = []
    for (let time = startMs; time < endMs; time = startMs + frames.length * stepMs) {
      await seekVideo(video, time / 1000, signal)
      signal.throwIfAborted()
      frames.push(captureFrame(tracker.detectForVideo(video, time), time))
      if (frames.length % 10 === 0) {
        onProgress(Math.floor((time - startMs) / (endMs - startMs) * 100))
        await new Promise(resolve => setTimeout(resolve, 0))
      }
    }
    return frames
  } finally {
    tracker.close()
  }
}
