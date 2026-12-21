// Plain data in V2 palm space. Finger rows run index to pinky and contain
// base, middle, tip, sideways turn and optional fan angles in degrees.
// Thumb vectors point along each segment (+X thumb side, +Y fingers,
// +Z out of the palm). Attachment offsets are mm and times are seconds.
export const gestures = {
  A: {
    // Keep the tips relaxed and leave clearance for the thumb pad.
    fingers: [[88, 114, 12, 3], [93, 109, 12, 1], [91, 118, 15, 1], [82, 123, 16, 0]],
    fingerTiming: { start: .55, end: 1.38, delay: .012, jointDelay: [-.01, -.07, .06] },
    thumbAngles: [25.7, 13.4, 68.4],
    thumbStart: .73,
    offset: [-1.5, 0, 4],
  },
  B: {
    fingers: [[1, 1, 1, 0, 2.6], [1, 1, 1, 0, 1], [1, 1, 1, 0, -1], [1, 1, 1, 0, -3]],
    // Guide the straight thumb diagonally toward the pinky base.
    sweep: [[.48, .6, .64], [-.25, .52, .82], [-.32, .5, .8]],
    thumb: [[.14, .8, .58], [-.91, .43, -.16], [-.91, .43, -.21]],
    thumbStart: 1.04,
    offset: [-1, -4, 0],
  },
  S: {
    fingers: [[88, 109, 81, 5], [89, 109, 73, 3.8], [89, 109, 72, 2.5], [89, 108, 72, 0]],
    // Lift first, then wrap around the closed fingers.
    lift: [[.57, .58, .58], [.08, .66, .75], [-.55, .7, .46]],
    liftStart: .55,
    thumb: [[14, 30.6, 25.4], [-14, 15, 23.2], [-22, 7, 1]],
    thumbStart: 1.24,
    offset: [4, -4, -1],
  },
}
