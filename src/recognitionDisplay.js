export const UNSURE_HOLD_MS = 150

// This affects the displayed letter only. The matcher still records every
// rejection and requires fresh evidence before confirming any new letter.
export function createLetterDisplay() {
  let letter = null
  let until = null
  return (state, candidate, now) => {
    if (until !== null && now >= until) letter = null
    if (state === 'confirmed') {
      letter = candidate
      until = null
    } else if (letter && state === 'unsure') {
      // Repeated unsure results must never extend the original deadline.
      until ??= now + UNSURE_HOLD_MS
    } else if (state === 'pending' && candidate === letter) {
      // The same sign recovered before expiry. Keep it visible while the
      // matcher independently rebuilds its confirmation history.
      until = null
    } else {
      letter = null
      until = null
    }
    return { letter, until }
  }
}
