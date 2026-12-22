import { loadLiveTracker } from './liveTracker.js'

// The parent sends one transferable bitmap at a time and terminates this worker
// at camera shutdown. Only landmarks and timing information return to the page.
loadLiveTracker(true, self.name === 'GPU' ? 'GPU' : 'CPU').then(model => {
  self.onmessage = ({ data: { bitmap, timestamp } }) => {
    try {
      const start = performance.now()
      const result = model.detectForVideo(bitmap, timestamp)
      self.postMessage({ result, cost: performance.now() - start })
    } catch {
      self.postMessage({ failed: true })
    } finally {
      bitmap.close()
    }
  }
  self.postMessage({ ready: true })
}).catch(() => self.postMessage({ failed: true }))
