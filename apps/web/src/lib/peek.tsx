import { useEffect, useState } from 'react'

/**
 * The host's card sits in plain sight, so unrevealed answers stay hidden and
 * show only while this button is physically held down.
 */
export function usePeek() {
  const [peeking, setPeeking] = useState(false)
  useEffect(() => {
    if (!peeking) return
    // Released anywhere, or interrupted by a call or app switch: hide again.
    const hide = () => setPeeking(false)
    const events = ['pointerup', 'pointercancel', 'keyup', 'blur'] as const
    events.forEach((e) => window.addEventListener(e, hide))
    document.addEventListener('visibilitychange', hide)
    return () => {
      events.forEach((e) => window.removeEventListener(e, hide))
      document.removeEventListener('visibilitychange', hide)
    }
  }, [peeking])

  const button = (
    <button
      className="peek"
      aria-pressed={peeking}
      onPointerDown={() => setPeeking(true)}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setPeeking(true)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {peeking ? 'Let go to hide' : 'Hold to peek at the answers'}
    </button>
  )
  return { peeking, button }
}
