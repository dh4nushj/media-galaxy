import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

export function Instructions() {
  return <p>Drag to orbit. Scroll or pinch to zoom, and keep moving forward to fly through a star’s neighborhood. With the map focused, use the arrow keys to fly and hold Shift for speed. Fit entire galaxy brings every star back into view. Type anywhere to search, or use the search icon on touch screens. Select a star to discover related music or movies.</p>
}

export function ExplorationGuide() {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem('media-galaxy:guide') === 'dismissed' }
    catch { return false }
  })
  const [showHint, setShowHint] = useState(true)
  useEffect(() => {
    if (!dismissed) return
    const timeout = window.setTimeout(() => setShowHint(false), 3000)
    return () => clearTimeout(timeout)
  }, [dismissed])
  if (dismissed) return showHint ? <p className="hint">
    <span className="desktop">Type to discover</span><span className="mobile">Tap a star to explore</span>
  </p> : null
  return <section className="exploration-guide" aria-label="Exploration instructions">
    <button className="sheet-close" aria-label="Dismiss instructions" onClick={() => {
      setDismissed(true)
      try { localStorage.setItem('media-galaxy:guide', 'dismissed') } catch { /* Storage is optional. */ }
    }}><X /></button>
    <h2>Explore the atlas</h2>
    <p>Drag to orbit. Scroll or pinch to zoom. Select a star to see its recommendations.</p>
    <small>
      <span className="typing-tip">Type anywhere to search. </span>
      <span className="touch-tip">Tap the magnifying glass to search. </span>
      Find more controls in the atlas info.
    </small>
  </section>
}
