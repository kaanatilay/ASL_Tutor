import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { captureFrame, MODEL_URL, TRACKER, WASM_URL } from './recordingData.js'
import { parseSourceMp4, sourceRange } from './sourceMp4.js'

// Experimental only. This result has its own timing contract and is never
// passed to the fixed-rate recording writer or used by the Track button.
export async function trackSourceInterval(file, startMs, endMs, signal, onProgress = () => {}) {
  signal.throwIfAborted()
  if (!globalThis.VideoDecoder) throw new Error('WebCodecs is unavailable. Use the standard tracker.')
  const source = parseSourceMp4(await file.arrayBuffer())
  const { config, samples } = source
  const { from, first, until } = sourceRange(source, startMs, endMs)
  signal.throwIfAborted()
  if (!(await VideoDecoder.isConfigSupported(config)).supported) throw new Error('Unsupported video decoder.')
  const files = await FilesetResolver.forVisionTasks(WASM_URL)
  signal.throwIfAborted()
  const tracker = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL_URL },
    runningMode: 'VIDEO', numHands: TRACKER.settings.numHands,
  })
  const frames = []
  let decoder, failure
  function check() {
    signal.throwIfAborted()
    if (failure) throw failure
  }
  try {
    check()
    // A canvas provides the same image input type across browser decoders.
    // Run inference synchronously before releasing each decoded frame.
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    decoder = new VideoDecoder({
      error(error) { failure ??= error },
      output(frame) {
        try {
          if (failure || signal.aborted || frame.timestamp < samples[first].timestamp) return
          if (frame.timestamp !== samples[first + frames.length]?.timestamp) throw new Error('Unexpected frame order.')
          if (canvas.width !== frame.displayWidth) canvas.width = frame.displayWidth
          if (canvas.height !== frame.displayHeight) canvas.height = frame.displayHeight
          ctx.drawImage(frame, 0, 0)
          const time = frame.timestamp / 1000
          frames.push(captureFrame(tracker.detectForVideo(canvas, time), time))
          onProgress(Math.floor(100 * frames.length / (until - first)))
        } catch (error) {
          failure = error
        } finally {
          frame.close()
        }
      },
    })
    decoder.configure(config)
    // Yield between small batches so cancellation can interrupt longer clips.
    for (let i = from; i < until; i++) {
      check()
      decoder.decode(new EncodedVideoChunk(samples[i]))
      if ((i - from + 1) % 6 === 0) {
        do {
          await new Promise(resolve => setTimeout(resolve, 4))
          check()
        } while (decoder.decodeQueueSize > 8)
      }
    }
    await decoder.flush()
    check()
    if (frames.length !== until - first) throw new Error('Incomplete video decode.')
    return { method: 'webcodecs-avc-v1', startMs, endMs, codec: config.codec,
      includesPriorFrame: frames[0].timestampMs < startMs, frames }
  } finally {
    if (decoder && decoder.state !== 'closed') decoder.close()
    tracker.close()
  }
}
