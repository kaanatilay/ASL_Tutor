import { seekVideo } from './recordingData.js'

// Display the source clock, independent of playback speed.
export function clockText(seconds) {
  const ms = Math.round(seconds * 1000)
  return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map(n => String(n).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0')
}

// Probe at short intervals to avoid jumping over brief images. Limit the
// search during long holds, where many consecutive frames may be identical.
export async function findChange(start, duration, direction, changedAt) {
  for (let i = 1; i <= 24; i++) {
    const time = Math.min(duration, Math.max(0, start + direction * i / 120))
    if (time === start) return 'boundary'
    if (await changedAt(time)) return 'changed'
    if (time === 0 || time === duration) return 'boundary'
  }
  return 'hold'
}

// Compare decoded thumbnails rather than assuming a fixed source frame rate.
// A timestamp is only approximate: identical images may span several frames.
export async function stepImage(video, direction, signal) {
  const canvas = document.createElement('canvas')
  canvas.width = 160
  canvas.height = 90
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const pixels = () => {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data
  }
  const start = video.currentTime
  if (video.readyState < 2 || video.seeking) await seekVideo(video, start, signal)
  const original = pixels()
  return findChange(start, video.duration, direction, async time => {
    await seekVideo(video, time, signal)
    return pixels().some((value, index) => value !== original[index])
  })
}
