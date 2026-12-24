import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { clockText, stepImage } from './frameNavigation.js'

// One controller owns preview playback, interval boundaries and navigation.
// Tracking continues to use the original video timeline.
export function useRecordingPlayback(videoRef, busy, setError) {
  const [speed, setSpeed] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [stepping, setStepping] = useState(false)
  const [hint, setHint] = useState('')
  const stepJob = useRef(null)
  const end = useRef(null)
  const slow = useRef(null)
  const clock = useRef(null)

  // Stop both native playback and the optional silent preview.
  function pause() {
    cancelAnimationFrame(slow.current)
    slow.current = null
    end.current = null
    videoRef.current.pause()
    setHint('')
    setPlaying(false)
  }

  function jump(time) {
    pause()
    videoRef.current.currentTime = time
  }

  async function play(rate = speed, boundary = null) {
    const video = videoRef.current
    setHint('')
    setError('')
    end.current = boundary
    if (video.currentTime >= video.duration) video.currentTime = 0
    try {
      video.playbackRate = rate
    } catch {
      if (rate !== .1) return setError('This playback speed is unavailable.')
      // Browsers that reject 0.1× can still seek a paused video from an
      // elapsed-time clock. Never issue a second seek while decoding.
      video.pause()
      const initial = video.currentTime
      let origin = performance.now()
      function advance(now) {
        const limit = end.current ?? video.duration
        const time = initial + (now - origin) / 10000
        if (!video.seeking) {
          // Honor dragging the native scrubber during slow inspection.
          if (Math.abs(video.currentTime - time) > .2) origin = now - (video.currentTime - initial) * 10000
          else if (time >= limit) return jump(limit)
          else if (time - video.currentTime >= .008) video.currentTime = time
        }
        slow.current = requestAnimationFrame(advance)
      }
      slow.current = requestAnimationFrame(advance)
      setPlaying(true)
      setHint('0.1× uses silent playback. Use the controls below the video to pause.')
      return
    }
    try {
      await video.play()
    } catch (error) {
      if (error.name !== 'AbortError') setError('The video could not be played.')
    }
  }

  // The native play button sees a paused video during silent stepping.
  // Route it to the same toggle without restarting the listeners on renders.
  const handleSlowPlay = useEffectEvent(() => {
    if (speed !== .1 || videoRef.current.playbackRate === .1) return false
    if (slow.current !== null) pause()
    else play(.1, end.current)
    return true
  })

  // Native controls and custom buttons share the same displayed speed and clock.
  useEffect(() => {
    const video = videoRef.current
    let animation
    function update() {
      if (clock.current) clock.current.textContent = clockText(video.currentTime)
      if (end.current !== null && video.currentTime >= end.current && !video.seeking) {
        const boundary = end.current
        end.current = null
        video.pause()
        video.currentTime = boundary
      }
      if (!video.paused) animation = requestAnimationFrame(update)
    }
    function started() {
      if (video.paused || handleSlowPlay()) return
      cancelAnimationFrame(slow.current)
      slow.current = null
      setSpeed(video.playbackRate)
      setPlaying(true)
      cancelAnimationFrame(animation)
      update()
    }
    function stopped() {
      if (slow.current !== null || !video.paused) return
      setPlaying(false)
      end.current = null
      cancelAnimationFrame(animation)
    }
    function seeked() {
      if (clock.current) clock.current.textContent = clockText(video.currentTime)
    }
    function rateChanged() {
      if (slow.current !== null) {
        cancelAnimationFrame(slow.current)
        slow.current = null
        setHint('')
        video.play().catch(() => setPlaying(false))
      }
      setSpeed(video.playbackRate)
    }
    const events = { play: started, pause: stopped, ended: stopped, seeked, ratechange: rateChanged }
    for (const [name, handler] of Object.entries(events)) video.addEventListener(name, handler)
    return () => {
      for (const [name, handler] of Object.entries(events)) video.removeEventListener(name, handler)
      cancelAnimationFrame(animation)
      cancelAnimationFrame(slow.current)
      stepJob.current?.abort()
    }
  }, [videoRef])

  async function step(direction) {
    if (stepJob.current || busy) return
    pause()
    const job = new AbortController()
    stepJob.current = job
    setStepping(true)
    setHint('')
    try {
      const status = await stepImage(videoRef.current, direction, job.signal)
      if (status === 'hold') setHint('No visible change within 0.2 s. Step again to continue.')
      if (status === 'boundary') setHint(direction > 0 ? 'End of video.' : 'Start of video.')
    } catch (error) {
      if (!job.signal.aborted) setError(error.message)
    } finally {
      stepJob.current = null
      setStepping(false)
    }
  }

  function choose(rate) {
    const boundary = end.current
    pause()
    setSpeed(rate)
    setHint('')
    if (playing) play(rate, boundary)
    else {
      try { videoRef.current.playbackRate = rate } catch { /* Applied by play() using silent stepping. */ }
    }
  }

  function toggle() {
    if (playing) pause()
    else play()
  }

  // Keep shortcuts local to the source player and its navigation bar.
  function keys(event) {
    if (busy || event.ctrlKey || event.metaKey || event.altKey || !videoRef.current.duration) return
    if (![' ', ',', '.'].includes(event.key)) return
    event.preventDefault()
    if (stepJob.current) return
    if (event.key === ' ') {
      if (!event.repeat) toggle()
    } else step(event.key === ',' ? -1 : 1)
  }

  return { clock, speed, playing, stepping, hint, pause, jump, play, step, choose, toggle, keys }
}
