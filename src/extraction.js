import { parseSourceMp4, sourceRange } from './sourceMp4.js'
import { TRACKER } from './recordingData.js'

export const sourceMethod = 'webcodecs-avc-v1'
export const fixedMethod = 'fixed-20hz-v1'

// Inspect the container separately from tracking so the editor can explain
// fallback before the user starts. Do not retain the parsed video in state.
export async function inspectSource(file) {
  try {
    const { config, samples, durationMs } = parseSourceMp4(await file.arrayBuffer())
    const fps = samples.length * 1000 / durationMs
    if (!globalThis.VideoDecoder || !(await VideoDecoder.isConfigSupported(config)).supported) {
      return { fps, reason: 'This browser cannot decode this source with WebCodecs.' }
    }
    return { fps }
  } catch (error) {
    return { reason: error.message }
  }
}

// Only unsupported sources fall back. Cancellation and inference errors
// must never start a second tracker behind the user's back.
export function extractionPlan(choice, support) {
  if (choice === 'fixed') return { method: fixedMethod, message: 'Fixed sampling at 20 Hz.' }
  if (!support) return { message: 'Checking source compatibility…' }
  if (!support.reason) return { method: sourceMethod, message: 'WebCodecs available. Track will use source frames.' }
  if (choice === 'source') return { message: support.reason + ' Choose Auto or Fixed 20 Hz.' }
  return { method: fixedMethod, message: support.reason + ' Auto will use fixed 20 Hz.' }
}

// Source frames have no fixed sampling rate. Keep the legacy tracker object
// unchanged for static recordings because approved demos depend on its bytes.
export function trackingFields(extraction) {
  if (!extraction) return { tracker: TRACKER }
  if (extraction.method === fixedMethod) return { tracker: TRACKER, extraction }
  const { sampleRateHz: _rate, ...settings } = TRACKER.settings
  return { tracker: { ...TRACKER, settings }, extraction }
}

// Explicit fixed timing describes the existing grid. Keep its historical
// fingerprint so an unchanged track retains its demo and recognition links.
export function revisionLandmarks(landmarks) {
  if (landmarks?.extraction?.method !== fixedMethod) return landmarks
  const { extraction: _fixed, ...track } = landmarks
  return track
}

// Reconstruct the expected frame list from the verified video, rather than
// trusting a flag to allow arbitrary samples before Start.
export function validateTiming(landmarks, motion, videoBytes) {
  const { frames, startMs, endMs, extraction, tracker } = landmarks
  const invalid = () => { throw new Error('landmarks.json extraction metadata or timestamps do not match the source.') }
  if (extraction === undefined) {
    if (frames.some(f => f.timestampMs < startMs - .000001 || f.timestampMs >= endMs)) {
      throw new Error('landmarks.json contains samples outside the annotated interval.')
    }
    return
  }
  if (!extraction || !tracker?.settings) invalid()
  if (extraction.method === fixedMethod) {
    const step = 1000 / TRACKER.settings.sampleRateHz
    if (extraction.timing !== 'fixed' || tracker.settings.sampleRateHz !== TRACKER.settings.sampleRateHz ||
        frames.some((f, i) => !Number.isFinite(f.timestampMs) || Math.abs(f.timestampMs - startMs - i * step) > .000001 || f.timestampMs >= endMs) ||
        startMs + frames.length * step < endMs - .000001) invalid()
    return
  }
  if (!motion || extraction.method !== sourceMethod || extraction.timing !== 'source' || 'sampleRateHz' in tracker.settings) invalid()
  const source = parseSourceMp4(videoBytes)
  const { first, until } = sourceRange(source, startMs, endMs)
  if (extraction.codec !== source.config.codec || frames.length !== until - first ||
      extraction.includesPriorFrame !== (frames[0].timestampMs < startMs) ||
      frames.some((f, i) => f.timestampMs !== source.samples[first + i].timestamp / 1000)) invalid()
}
