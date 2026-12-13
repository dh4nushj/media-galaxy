import { CurrentGlass, glassStyle, useGlass } from './glass'
import { useSelectionLens } from './overlays'
import capsuleNormal from './capsule-normal.png'
import { useEffect, useRef, useState } from 'react'
import { StellarPalette, SetStellarPalette } from './visualPreviewContext'
import { Music2, Clapperboard, Info } from 'lucide-react'
import { publicCatalog } from './publicCatalog'
import { type Graph, type Medium } from '../graph/schema'
import { AmbientOverlay, EnvironmentSettings, initialQuality } from './EnvironmentSettings'
import type { Quality } from '../render/Environment'
import { AtlasInfo } from './AtlasInfo'
import { Explorer, type Memory } from './Explorer'

import { navigateMedia, readMediaLink, publicSession } from './mediaLinks'

export default function App() {
  const glass = useGlass()
  const [medium, setMedium] = useState<Medium>(() => readMediaLink().medium)
  const switchRef = useSelectionLens(medium === 'movies',glass)
  const [requested, setRequested] = useState<ReturnType<typeof readMediaLink> | null>(readMediaLink)
  const [graph, setGraph] = useState<Graph | null>(null)
  const [palette,setPalette] = useState<string[]>()
  const [quality, changeQuality] = useState(initialQuality)
  const [ambient, setAmbient] = useState(false)
  const [available, setAvailable] = useState(false)
  useEffect(() => { if (!available) setAmbient(false) }, [available])
  const infoButton = useRef<HTMLButtonElement>(null)
  const [about, setAbout] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const switching = !!graph && publicSession() && graph.medium !== medium
  const memory = useRef<Partial<Record<Medium, Memory>>>({})
  useEffect(() => {
    const abort = new AbortController()
    const pending = publicCatalog(medium, abort.signal)
    pending
      .then((g) => {
        if (!abort.signal.aborted) setGraph(g)
      })
      .catch(() => {
        if (!abort.signal.aborted) { setGraph(null); setFailed(true) }
      })
    return () => abort.abort()
  }, [medium, attempt])
  useEffect(() => {
    function restore() {
      if (!publicSession()) return
      const next = readMediaLink()
      setAbout(false)
      setAmbient(false)
      if (medium !== next.medium) {
        setFailed(false)
        setMedium(next.medium)
      }
      setRequested(next)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [medium])
  return (
    <EnvironmentSettings.Provider value={{quality, ambient, available, setAvailable,
      startAmbient: () => { setAbout(false); setAmbient(true) },
      setQuality: (value: Quality) => {
        changeQuality(value)
        try { localStorage.setItem('media-galaxy:environment',value) } catch { /* Session preference still applies. */ }
      }}}>
    <SetStellarPalette.Provider value={setPalette}>
    <StellarPalette.Provider value={palette}>
    <CurrentGlass.Provider value={glass}>
    <main data-optical={glass.optical || undefined} style={glassStyle(glass)} data-light-glass={glass.panelOpacity < 75 || glass.panelTint !== '#102035' || undefined} data-refract={glass.refraction > 0 || undefined} className={'universe' + (ambient && available ? ' is-ambient' : '')}>
      {ambient && available && <AmbientOverlay exit={() => { setAmbient(false); infoButton.current?.focus() }} />}
      <div className="canvas-bridge" aria-hidden="true" />
      <header className="brand">
        <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <defs>
            {/* Only the switch backdrop is displaced. Keep its text and icons sharp. */}
            <filter id="mode-lens" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feImage href={capsuleNormal} width="100%" height="100%" preserveAspectRatio="none" result="rim" />
              <feDisplacementMap in="SourceGraphic" in2="rim" scale={glass.refraction} xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <linearGradient id="orbit-light" x2=".7" y2="1">
              <stop stopColor="#fff" /><stop offset="1" stopColor="#8bc4ff" />
            </linearGradient>
          </defs>
          <g transform="rotate(-34 24 24)" stroke="url(#orbit-light)" strokeWidth="1.8">
            <ellipse cx="24" cy="24" rx="23" ry="9" />
            <path d="M8 21a16.3 16.3 0 0 1 32 0M8 27a16.3 16.3 0 0 0 32 0" />
          </g>
          <path d="M24 13c1 8 2 10 9 11-7 1-8 3-9 11-1-8-2-10-9-11 7-1 8-3 9-11Z" fill="white" />
          <circle cx="41.6" cy="9" r="2.8" fill="white" />
        </svg>
        <div>
          <h1>Media <em>Galaxy</em></h1>
          <button ref={infoButton} className="atlas-info" disabled={!graph || switching} aria-haspopup="dialog"
            aria-label={'About the ' + (medium === 'music' ? 'music' : 'movie') + ' atlas'}
            onClick={() => setAbout(true)}>
            {medium === 'music' ? 'Music atlas' : 'Movie atlas'} <Info aria-hidden="true" />
          </button>
        </div>
      </header>
      {about && graph && <AtlasInfo graph={graph} onClose={() => setAbout(false)} />}
      <nav ref={switchRef} onKeyDown={event => {
        if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return
        event.preventDefault()
        const next = event.currentTarget.querySelector<HTMLButtonElement>('[aria-pressed=false]')
        next?.focus()
        next?.click()
      }} data-medium={medium} className="modes" aria-label="Media universe">
        {(['music', 'movies'] as const).map((m) => (
          <button
            key={m}
            aria-pressed={m === medium}
            onClick={() => {
              if (m !== medium) {
                if (!publicSession()) setGraph(null)
                setFailed(false)
                setRequested(null)
                navigateMedia(m, memory.current[m]?.selected ?? null)
                setMedium(m)
              }
            }}
          >
            {m === 'music' ? <Music2 /> : <Clapperboard />}
            {m === 'music' ? 'Music' : 'Movies'}
          </button>
        ))}
      </nav>
      {graph?.nodes.length ? (
        <>
        {switching && <span role="status" className="switch-status">Opening {medium === 'movies' ? 'Movies' : 'Music'}…</span>}
        <div className="atlas-content" inert={switching}>
        <Explorer
          key={graph.medium}
          suspended={switching}
          requested={switching ? null : requested}
          graph={graph}
          initial={memory.current[graph.medium]}
          remember={(m) => {
            memory.current[graph.medium] = m
          }}
        />
        </div>
        </>
      ) : (
        <section className="state" role="status">
          <h2>
            {failed
              ? 'Couldn’t load this atlas'
              : graph
                ? 'No nodes in this atlas'
                : 'Loading atlas…'}
          </h2>
          {failed && (
            <button
              onClick={() => {
                setFailed(false)
                retry((a) => a + 1)
              }}
            >
              Retry loading
            </button>
          )}
        </section>
      )}
    </main>
    </CurrentGlass.Provider>
    </StellarPalette.Provider>
    </SetStellarPalette.Provider>
    </EnvironmentSettings.Provider>
  )
}
