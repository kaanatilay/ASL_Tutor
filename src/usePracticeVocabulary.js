import { useEffect, useState } from 'react'
import { buildReferenceMatrices } from './freeRecognition.js'

// Refresh on entry and again when Free Practice starts, with one shared library.
export function usePracticeVocabulary(revision) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const controller = new AbortController()
    fetch('/__asl/recognition-vocabulary', { headers: { 'X-ASL-Local': '1' }, signal: controller.signal })
      .then(async response => {
        const { references, incompatible, error } = await response.json()
        if (!response.ok) throw new Error(error)
        if (!controller.signal.aborted) setResult({ revision, library: { matrices: buildReferenceMatrices(references), incompatible } })
      }).catch(error => {
        if (!controller.signal.aborted) setResult({ revision, error: `Could not load vocabulary: ${error.message}` })
      })
    return () => controller.abort()
  }, [revision])
  return result?.revision === revision ? result : {}
}
