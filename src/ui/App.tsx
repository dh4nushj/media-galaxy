import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Music2, Clapperboard, Info } from 'lucide-react'
import { loadGraph } from '../graph/load'
import { validateGraph, type Graph, type Medium } from '../graph/schema'
import { AmbientOverlay, EnvironmentSettings, initialQuality } from './EnvironmentSettings'
import type { Quality } from '../render/Environment'
import { AtlasInfo } from './AtlasInfo'
import { Explorer, type Memory } from './Explorer'

const ManagedLibrary = import.meta.env.DEV && import.meta.env.MODE === 'catalog'
  ? lazy(() => import('./catalog/ManagedLibrary'))
  : null

const ManagedMovies = import.meta.env.DEV && import.meta.env.MODE === 'catalog'
  ? lazy(() => import('./catalog/ManagedMovies'))
  : null

import { navigateMedia, readMediaLink, publicSession } from './mediaLinks'

export default function App() {
  const [medium, setMedium] = useState<Medium>(() => readMediaLink().medium)
  const [requested, setRequested] = useState<ReturnType<typeof readMediaLink> | null>(readMediaLink)
  const [graph, setGraph] = useState<Graph | null>(null)
  const [quality, changeQuality] = useState(initialQuality)
  const [ambient, setAmbient] = useState(false)
  const [available, setAvailable] = useState(false)
  useEffect(() => { if (!available) setAmbient(false) }, [available])
  const infoButton = useRef<HTMLButtonElement>(null)
  const [about, setAbout] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const privateMode =
    medium === 'music' &&
    new URLSearchParams(location.search).get('catalog') === 'private'
  const localPreview =
    import.meta.env.DEV &&
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const managed = privateMode && localPreview && ManagedLibrary &&
    !new URLSearchParams(location.search).has('file')
  const movieManager = medium === 'movies' && localPreview && ManagedMovies &&
    new URLSearchParams(location.search).get('catalog') === 'private'
  const [privateFile, setPrivateFile] = useState<File | null>(null)
  const memory = useRef<Partial<Record<Medium, Memory>>>({})
  useEffect(() => {
    const abort = new AbortController()
    if (managed || movieManager || privateMode && (!localPreview || !privateFile)) return
    const pending =
      privateMode && privateFile
        ? privateFile.text().then((text) => {
            const data = validateGraph(JSON.parse(text), 'music')
            if (data.source !== 'apple-private')
              throw new Error('Expected a local catalog')
            return data
          })
        : loadGraph(medium, abort.signal)
    pending
      .then((g) => {
        if (!abort.signal.aborted) setGraph(g)
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true)
      })
    return () => abort.abort()
  }, [medium, attempt, privateMode, localPreview, privateFile, managed, movieManager])
  useEffect(() => {
    function restore() {
      if (!publicSession()) return
      const next = readMediaLink()
      setAbout(false)
      setAmbient(false)
      if (medium !== next.medium) {
        setGraph(null)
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
    <main className={'universe' + (ambient && available ? ' is-ambient' : '')}>
      {ambient && available && <AmbientOverlay exit={() => { setAmbient(false); infoButton.current?.focus() }} />}
      <header className="brand">
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <g
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            transform="rotate(-35 22 22)"
          >
            <ellipse cx="22" cy="22" rx="19.3" ry="8" />
            <ellipse
              cx="22"
              cy="22"
              rx="16.5"
              ry="5.3"
              transform="rotate(55 22 22)"
            />
          </g>
          <circle cx="22" cy="22" r="3" fill="currentColor" />
          <circle cx="37" cy="10" r="1.9" fill="currentColor" />
        </svg>
        <div>
          <h1>Media Galaxy</h1>
          <button ref={infoButton} className="atlas-info" disabled={!graph} aria-haspopup="dialog"
            aria-label={'About the ' + (medium === 'music' ? 'music' : 'movie') + ' atlas'}
            onClick={() => setAbout(true)}>
            {medium === 'music' ? 'Music atlas' : 'Movie atlas'} <Info aria-hidden="true" />
          </button>
        </div>
      </header>
      {about && graph && <AtlasInfo graph={graph} onClose={() => setAbout(false)} />}
      <nav data-medium={medium} className="modes" aria-label="Media universe">
        {(['music', 'movies'] as const).map((m) => (
          <button
            key={m}
            aria-pressed={m === medium}
            onClick={() => {
              if (m !== medium) {
                setGraph(null)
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
      {movieManager && ManagedMovies ? (
        <Suspense fallback={<section className="state">Opening movie galaxy…</section>}>
          <ManagedMovies graph={graph} onGraph={setGraph} initial={memory.current.movies}
            remember={m => { memory.current.movies = m }} />
        </Suspense>
      ) : managed && ManagedLibrary ? (
        <Suspense fallback={<section className="state" role="status">Opening your library…</section>}>
          <ManagedLibrary graph={graph} onGraph={setGraph} initial={memory.current.music}
            remember={(m) => { memory.current.music = m }} />
        </Suspense>
      ) : graph?.nodes.length ? (
        <Explorer
          key={medium}
          requested={requested}
          graph={graph}
          initial={memory.current[medium]}
          remember={(m) => {
            memory.current[medium] = m
          }}
        />
      ) : privateMode && (!privateFile || failed || !localPreview) ? (
        <section className="state">
          <h2>
            {localPreview
              ? 'Open a local library atlas'
              : 'Private preview requires localhost development mode'}
          </h2>
          {localPreview && (
            <label>
              Choose curated.json or a legacy atlas
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) {
                    setFailed(false)
                    setPrivateFile(file)
                  }
                }}
              />
            </label>
          )}
          {failed && <p role="alert">Couldn’t read this private catalog.</p>}
        </section>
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
    </EnvironmentSettings.Provider>
  )
}
