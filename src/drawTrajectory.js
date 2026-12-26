// Keep nearby numbers legible without moving the measured point. A short
// leader connects any displaced badge to its original image position.
function drawMarkers(view, markers, until, x, y) {
  const { context: ctx, offsetX, offsetY, imageWidth, imageHeight } = view
  // Leave room for the badge and its border, even if a tracked wrist
  // briefly extends beyond the image. Only the label is repositioned.
  const inset = (value, origin, size) => origin + (size < 26 ? size / 2
    : Math.max(13, Math.min(size - 13, value - origin)))
  const placed = []
  ctx.font = 'bold 12px system-ui'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 2
  for (const p of markers) {
    if (p.timeMs > until) break
    const px = x(p), py = y(p)
    const anchorX = inset(px, offsetX, imageWidth)
    const anchorY = inset(py, offsetY, imageHeight)
    let cx = anchorX, cy = anchorY
    for (let i = 0; i < 16 && placed.some(([a, b]) => Math.hypot(a - cx, b - cy) < 25); i++) {
      const radius = i < 8 ? 28 : 56
      cx = inset(anchorX + radius * Math.cos(i * Math.PI / 4), offsetX, imageWidth)
      cy = inset(anchorY + radius * Math.sin(i * Math.PI / 4), offsetY, imageHeight)
    }
    placed.push([cx, cy])
    if (cx !== px || cy !== py) {
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(cx, cy)
      ctx.strokeStyle = '#123949'
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(cx, cy, 11, 0, Math.PI * 2)
    ctx.fillStyle = '#123949'
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.fillText(p.number, cx, cy, 18)
  }
}

// Draw in the same letterboxed video rectangle as the hand skeleton.
// Rebuild the visible prefix on every seek, including backward scrubbing.
export function drawTrajectory(view, trajectory, options, timeMs) {
  const { context: ctx, offsetX, offsetY, imageWidth, imageHeight } = view
  const x = p => offsetX + p.x * imageWidth
  const y = p => offsetY + p.y * imageHeight
  const until = options.mode === 'progressive' ? timeMs : Infinity
  ctx.save()
  ctx.lineCap = ctx.lineJoin = 'round'
  if (options.path) {
    ctx.beginPath()
    for (const segment of trajectory.segments) {
      if (segment[0].timeMs > until) break
      ctx.moveTo(x(segment[0]), y(segment[0]))
      for (const p of segment) {
        if (p.timeMs > until) break
        ctx.lineTo(x(p), y(p))
      }
    }
    // A dark outline keeps the path readable against a bright background.
    ctx.lineWidth = 6
    ctx.strokeStyle = '#123949'
    ctx.stroke()
    ctx.lineWidth = 3
    ctx.strokeStyle = '#56f4dd'
    ctx.stroke()
  }
  if (options.markers) drawMarkers(view, trajectory.markers, until, x, y)
  ctx.restore()
}
