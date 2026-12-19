import { useCallback, useEffect, useRef, useState } from 'react'
import { createRecognitionSession } from './recognitionSession.js'

// The recorder stays mounted on Practice. Free Practice and camera switches
// pause an active take, while collapsing the panel leaves recording alone.
export default function useRecognitionTest(available) {
  const [initial] = useState(createRecognitionSession)
  const session = useRef(initial)
  const [status, setStatus] = useState(() => initial.status(0))
  const refresh = useCallback(() => setStatus(session.current.status(performance.now())), [])
  const pause = useCallback(() => {
    session.current.pause(performance.now())
    refresh()
  }, [refresh])

  useEffect(() => {
    if (!status.running) return
    if (!available) { pause(); return }
    const hide = () => { if (document.hidden) pause() }
    const timer = setInterval(refresh, 200)
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [available, status.running, refresh, pause])

  // Preserve a stable callback so changing targets doesn't restart recognition.
  const record = useCallback((...args) => session.current.record(...args), [])

  function exportTest() {
    const json = session.current.exportJson()
    if (!json) return
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'asl-free-practice-test-' + Date.now() + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return {
    ...status, record, pause, exportTest, available,
    start(references, cutoff) {
      if (available) session.current.start(performance.now(), references, cutoff)
      refresh()
    },
    select(target) {
      session.current.select(target, performance.now())
      refresh()
    },
    changeCutoff(cutoff) { session.current.changeCutoff(cutoff, performance.now()) },
    reset() {
      session.current = createRecognitionSession()
      refresh()
    },
  }
}
