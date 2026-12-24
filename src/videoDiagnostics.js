import { seekVideo, TRACKER } from './recordingData.js'

export const sampleRate = TRACKER.settings.sampleRateHz

// Reduce the displayed pixel dimensions to a familiar aspect ratio.
export function dimensions({ videoWidth: w, videoHeight: h }) {
  if (!w || !h) return 'Unavailable'
  let a = w, b = h
  while (b) [a, b] = [b, a % b]
  return `${w} × ${h}  (${w / a}:${h / a})`
}

// Follow the tracker's grid, including the nearest samples to the first
// and last marked poses. Bound the work for long source videos.
export function samplePlan(duration, start, end, targets = []) {
  const marked = targets.filter(Number.isFinite)
  const interval = start !== null && end !== null && start >= 0 && start < end && end <= duration
  const origin = interval ? start : 0
  const limit = interval ? end : duration
  // Compare in milliseconds like trackInterval, including fractional starts.
  const at = index => (origin * 1000 + index * (1000 / sampleRate)) / 1000
  let last = Math.floor((limit - origin) * sampleRate)
  if (last > 0 && at(last) >= limit) last--
  const useTargets = marked.length >= 2 && marked.every((t, i) =>
    t >= origin && t <= limit && (!i || t > marked[i - 1]))
  const nearest = time => Math.min(last, Math.round((time - origin) * sampleRate))
  const first = useTargets ? nearest(marked[0]) : 0
  const final = useTargets ? nearest(marked.at(-1)) : last
  const count = Math.min(12 * sampleRate, final - first + 1)
  const label = useTargets ? 'Marked motion' : interval ? 'Recording interval' : 'Full video'
  return { label, truncated: first + count <= final,
    times: Array.from({ length: count }, (_, i) => at(first + i)) }
}

// Estimate light level, contrast (standard deviation) and edge strength
// (mean absolute four-neighbor Laplacian) on a reduced grayscale image.
export function imageStats(pixels, width, height) {
  const gray = new Uint8Array(width * height)
  let sum = 0, squares = 0, edges = 0
  for (let i = 0; i < gray.length; i++) {
    const k = i * 4
    const value = Math.round(.2126 * pixels[k] + .7152 * pixels[k + 1] + .0722 * pixels[k + 2])
    gray[i] = value
    sum += value
    squares += value * value
  }
  for (let y = 1; y < height - 1; y++) {
    for (let i = y * width + 1; i < (y + 1) * width - 1; i++) {
      edges += Math.abs(4 * gray[i] - gray[i-1] - gray[i+1] - gray[i-width] - gray[i+width])
    }
  }
  const brightness = sum / gray.length
  return { brightness, contrast: Math.sqrt(Math.max(0, squares / gray.length - brightness ** 2)),
    sharpness: edges / ((width - 2) * (height - 2)) }
}

// Measure only consecutive presentations. Skipped callbacks and a single
// long gap should not label a constant-rate clip as variable.
export function timingStats(gaps) {
  if (gaps.length < 5) return null
  const sorted = [...gaps].sort((a, b) => a - b)
  const low = sorted[Math.floor(sorted.length * .1)]
  const high = sorted[Math.ceil(sorted.length * .9) - 1]
  return { low, high, varied: high - low > Math.max(2, low * .1) }
}

// A short muted playback probe supplies media timestamps independently
// of the fixed-rate seeks. Unsupported or throttled playback is optional.
async function probeTiming(video, signal, end) {
  if (!video.requestVideoFrameCallback || document.hidden) return null
  const gaps = []
  let previous, token, timer, stop
  try {
    await new Promise(resolve => {
      stop = resolve
      signal.addEventListener('abort', stop, { once: true })
      video.onended = stop
      timer = setTimeout(stop, 2500)
      function collect(_, frame) {
        if (frame.mediaTime > end) return resolve()
        if (previous && previous.presentedFrames + 1 === frame.presentedFrames && frame.mediaTime > previous.mediaTime) {
          gaps.push((frame.mediaTime - previous.mediaTime) * 1000)
        }
        previous = frame
        if (gaps.length >= 32) resolve()
        else token = video.requestVideoFrameCallback(collect)
      }
      token = video.requestVideoFrameCallback(collect)
      video.play().catch(stop)
    })
    return timingStats(gaps)
  } finally {
    clearTimeout(timer)
    video.cancelVideoFrameCallback(token)
    signal.removeEventListener('abort', stop)
    video.onended = null
    video.pause()
  }
}

// Use an independent decoder. Retain only checksums and summary values,
// leaving the editor playhead, tracker and original file untouched.
export async function analyzeVideo(url, times, signal, progress) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.src = url
  try {
    await new Promise((resolve, reject) => {
      function finish(error) {
        clearTimeout(timer)
        video.onloadedmetadata = video.onerror = null
        signal.removeEventListener('abort', fail)
        if (error) reject(error)
        else resolve()
      }
      const fail = () => finish(new Error('Could not load video for analysis.'))
      const timer = setTimeout(fail, 10000)
      video.onloadedmetadata = () => finish()
      video.onerror = fail
      signal.addEventListener('abort', fail, { once: true })
    })
    signal.throwIfAborted()
    await seekVideo(video, times[0], signal)
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight))
    const width = canvas.width = Math.max(3, Math.round(video.videoWidth * scale))
    const height = canvas.height = Math.max(3, Math.round(video.videoHeight * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const seen = new Set()
    const means = { brightness: 0, contrast: 0, sharpness: 0 }
    for (const [index, time] of times.entries()) {
      await seekVideo(video, time, signal)
      ctx.drawImage(video, 0, 0, width, height)
      const pixels = ctx.getImageData(0, 0, width, height).data
      // Exact thumbnail matches can also occur in a genuinely still scene.
      const key = await crypto.subtle.digest('SHA-256', pixels)
      signal.throwIfAborted()
      seen.add(new Uint8Array(key).join(','))
      const stats = imageStats(pixels, width, height)
      for (const name of Object.keys(means)) means[name] += stats[name] / times.length
      progress(index + 1)
    }
    await seekVideo(video, times[0], signal)
    const timing = await probeTiming(video, signal, times.at(-1))
    return { ...means, distinct: seen.size, timing }
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}
