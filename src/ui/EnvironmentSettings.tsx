import { createContext, useContext, useLayoutEffect, useRef } from 'react'
import type { Quality } from '../render/Environment'

interface EnvironmentControls {
  quality: Quality
  ambient: boolean
  available: boolean
  setAvailable: (value: boolean) => void
  setQuality: (value: Quality) => void
  startAmbient: () => void
}

export const EnvironmentSettings = createContext<EnvironmentControls | null>(null)
export function useEnvironment() {
  const controls = useContext(EnvironmentSettings)
  if (!controls) throw new Error('Missing environment controls')
  return controls
}

export function initialQuality(): Quality {
  try {
    const value = localStorage.getItem('media-galaxy:environment')
    if (value === 'cinematic' || value === 'minimal' || value === 'balanced') return value
  } catch { /* Keep settings usable without storage. */ }
  return 'balanced'
}

export function AmbientOverlay({ exit }: { exit: () => void }) {
  const down = useRef<[number,number] | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog className="ambient-overlay" ref={dialog} aria-label="Ambient mode"
    onPointerDown={e => { down.current = [e.clientX,e.clientY] }}
    onPointerUp={e => {
      if (down.current && Math.hypot(e.clientX-down.current[0],e.clientY-down.current[1]) > 5) exit()
      down.current = null
    }}
    onClick={exit} onWheel={exit} onCancel={e => { e.preventDefault(); exit() }}
    onKeyDown={e => { e.stopPropagation(); if (e.key !== 'Tab') { e.preventDefault(); exit() } }}>
    <button autoFocus onClick={e => { e.stopPropagation(); exit() }}>Exit ambient mode</button>
  </dialog>
}
