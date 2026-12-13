import { CurrentGlass } from './glass'
import { watchOverlays } from './overlays'
import { StellarPalette, SetStellarPalette } from './visualPreviewContext'
import { publicSession } from './mediaLinks'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Crosshair, Minus, Plus, Compass, Eclipse, Shuffle, Maximize, Minimize, Scan, Ellipsis } from 'lucide-react'
import { useEnvironment } from './EnvironmentSettings'
import { displayImportance, type Graph } from '../graph/schema'
import { openingVisuals } from './visualDefaults'
import type { AtlasScene } from '../render/AtlasScene'

const compactTools = '(max-width: 480px), (max-height: 500px) and (max-width: 920px)'
let entered = false

interface Props {
  graph: Graph
  id: string | null
  preview?: string
  route: readonly string[]
  members: readonly string[]
  onEmpty: () => void
  flightKeys: boolean
  focus: readonly string[]
  onPick: (id: string, promote?: boolean) => void
  dockAction?: ReactNode
  onDiscover: () => void
  onBrowse: () => void
  onManual: () => void
  onReset: () => void
}
export function Viewport({
  graph,
  id,
  preview,
  route,
  focus,
  flightKeys,
  members,
  onEmpty,
  onPick,
  dockAction,
  onBrowse,
  onDiscover,
  onReset,
  onManual,
}: Props) {
  const host = useRef<HTMLDivElement>(null),
    scene = useRef<AtlasScene | null>(null),
    callback = useRef({ onPick, onEmpty, onDiscover })
  const [mode, setMode] = useState<'loading' | '3D' | '2D'>('loading')
  const glass = useContext(CurrentGlass)
  useEffect(() => {
    if (mode === '3D' && host.current && scene.current) return watchOverlays(host.current,scene.current,glass)
  }, [mode,glass])
  const [landmark, setLandmark] = useState(() => {
    try { return localStorage.getItem('media-galaxy:landmark') !== 'off' }
    catch { return true }
  })
  const {quality, ambient, setAvailable} = useEnvironment()
  const palette = useContext(StellarPalette)
  const setPalette = useContext(SetStellarPalette)
  const qualityRef = useRef(quality)
  useEffect(() => { qualityRef.current = quality; scene.current?.setQuality(quality) }, [quality])
  useEffect(() => {
    setAvailable(mode === '3D')
    return () => setAvailable(false)
  }, [mode,setAvailable])
  useEffect(() => { scene.current?.setAmbient(ambient) }, [ambient,mode])
  const landmarkPreference = useRef(landmark)
  useEffect(() => {
    landmarkPreference.current = landmark
    scene.current?.setLandmark(landmark)
  }, [landmark])
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    callback.current = { onPick, onEmpty, onDiscover }
  }, [onPick, onEmpty, onDiscover])
  useLayoutEffect(() => {
    const bridge = publicSession() ? host.current?.closest('.universe')?.querySelector<HTMLElement>('.canvas-bridge') : null
    let alive = true
    const fallback = () => {
      if (alive) {
        scene.current?.dispose()
        scene.current = null
        setMode('2D')
      }
    }
    Promise.all([import('../render/AtlasScene'),openingVisuals(graph.medium)])
      .then(([{ AtlasScene }, opening]) => {
        if (!alive || !host.current) return
        const config = opening.config
        setPalette(config.palette)
        scene.current = new AtlasScene(
          host.current,
          graph,
          (id, promote) =>
            id === null
              ? callback.current.onEmpty()
              : callback.current.onPick(id, promote),
          fallback,
          landmarkPreference.current,
          () => callback.current.onDiscover(),
          qualityRef.current,
          config,
          opening.viewSeed,
          publicSession() && graph.provenance?.mode === 'curated',
          opening.landmarks,
        )
        setMode('3D')
      })
      .catch(fallback)
    return () => {
      alive = false
      setPalette(undefined)
      scene.current?.dispose(bridge)
      scene.current = null
    }
  }, [graph,setPalette])
  useLayoutEffect(() => {
    scene.current?.show(id, route, members, preview)
  }, [id, route, members, mode, preview])
  useLayoutEffect(() => {
    if (scene.current && !entered) {
      entered = true
      if (!focus.length) scene.current.enter()
      else scene.current.focus(focus)
    } else scene.current?.focus(focus)
    setZoom(1)
  }, [focus, mode])
  const magnify = (factor: number) => {
    onManual()
    scene.current?.zoom(factor)
    setZoom((z) => Math.min(3, Math.max(0.6, z / factor)))
  }
  const map = useMemo(
    () => new Map(mode === '2D' ? graph.nodes.map((n) => [n.id, n]) : []),
    [graph, mode],
  )
  const node = id ? map.get(id) : undefined
  const segments = route.length
    ? route.slice(1).map((to, i) => [route[i], to])
    : members.length && id
      ? members.filter((m) => m !== id).map((m) => [id, m])
      : (node?.edges.map((e) => [node.id, e.to]) ?? [])
  const memberSet = useMemo(() => new Set(members), [members])
  const center = focus.length === 1 ? map.get(focus[0])?.position : undefined
  const [compact, setCompact] = useState(() => matchMedia(compactTools).matches)
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement)
  const [fullscreenError, setFullscreenError] = useState(false)
  useEffect(() => {
    const media = matchMedia(compactTools)
    const resize = () => setCompact(media.matches)
    const sync = () => { setFullscreen(!!document.fullscreenElement); setFullscreenError(false) }
    media.addEventListener('change', resize)
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !document.fullscreenElement || document.querySelector('dialog[open], :popover-open')) return
      event.preventDefault()
      void document.exitFullscreen().catch(() => setFullscreenError(true))
    }
    document.addEventListener('keydown', escape)
    document.addEventListener('fullscreenchange', sync)
    return () => {
      media.removeEventListener('change', resize)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('fullscreenchange', sync)
    }
  }, [])
  const secondary = <>
    {mode !== '2D' && <button data-tip={landmark ? 'Hide black hole' : 'Show black hole'} aria-label="Black hole" aria-pressed={landmark}
      onClick={() => {
        setLandmark(!landmark)
        try { localStorage.setItem('media-galaxy:landmark', landmark ? 'off' : 'on') }
        catch { /* The in-memory preference still applies. */ }
      }}><Eclipse /></button>}
    {mode!=='2D' && <button aria-label="Fit entire galaxy" onClick={()=>{
      onManual()
      scene.current?.fitGalaxy()
      document.getElementById('secondary-tools')?.hidePopover()
    }}><Scan /></button>}
    <button aria-label="Reset view" onClick={onReset}><Crosshair /></button>
    {document.fullscreenEnabled && <button aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
      onClick={async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen()
          else await document.documentElement.requestFullscreen()
        } catch { setFullscreenError(true) }
      }}>{fullscreen ? <Minimize /> : <Maximize />}</button>}
  </>
  return (
    <>
      <section onKeyDown={e=>{
        if (flightKeys && !e.altKey && !e.ctrlKey && !e.metaKey && e.target instanceof HTMLCanvasElement &&
          scene.current?.pressFlightKey(e.key,e.shiftKey)) { e.preventDefault(); onManual() }
      }} onKeyUp={e=>scene.current?.releaseFlightKey(e.key)} onWheelCapture={onManual} onPointerDownCapture={onManual} className="viewport" aria-label="Galaxy map" data-mode={mode}>
        <div className="canvas-host" ref={host} />
        {mode === '2D' && (
          <>
            <svg
              className="flat-map"
              viewBox="-112 -75 224 150"
              aria-label="Two-dimensional similarity graph"
              onClick={onEmpty}
            >
              <g
                transform={`scale(${zoom}) translate(${-(center?.[0] ?? 0)} ${center?.[1] ?? 0})`}
              >
                {segments.map(([from, to]) => {
                  const a = map.get(from)!,
                    b = map.get(to)!
                  return (
                    <line
                      key={from + to}
                      x1={a.position[0]}
                      y1={-a.position[1]}
                      x2={b.position[0]}
                      y2={-b.position[1]}
                      stroke={to === preview ? '#fff2ce' : '#a3afd2'}
                      strokeWidth=".24"
                    />
                  )
                })}
                {graph.nodes.map((n) => (
                  <g
                    key={n.id}
                    opacity={members.length && !memberSet.has(n.id) ? 0.2 : 1}
                    onClick={(e) => {
                      e.stopPropagation()
                      onPick(n.id, e.detail > 1)
                    }}
                    fill={palette?.[n.group] ?? graph.groups[n.group].color}
                  >
                    {preview === n.id && <circle cx={n.position[0]} cy={-n.position[1]} r={2.5} fill="none" stroke="#fff2ce" strokeWidth=".3" />}
                    <circle
                      cx={n.position[0]}
                      cy={-n.position[1]}
                      r={1 + Math.sqrt(displayImportance(n)) * 4}
                      opacity=".14"
                    />
                    <circle
                      cx={n.position[0]}
                      cy={-n.position[1]}
                      r={0.4 + Math.sqrt(displayImportance(n)) * 1.6}
                    />
                  </g>
                ))}
              </g>
            </svg>
            <span className="fallback-note">2D fallback</span>
          </>
        )}
      </section>
      {fullscreenError && <div className="route" role="status">Fullscreen is unavailable. <button onClick={() => setFullscreenError(false)}>Dismiss</button></div>}
      <div className="dock" role="group" aria-label="Map tools">
        <div className="discovery-tools">
          {dockAction}
          <button
            aria-label="Browse objects"
            onClick={onBrowse}
          >
            <Compass /><span>Browse</span>
          </button>
          <button className="discover-control" aria-label="Discover a random star" onClick={onDiscover}><Shuffle /><span>Discover</span></button>
        </div>
        <div className="zoom-tools">
          <button
            aria-label="Zoom out"
            onClick={() => magnify(1.22)}
          >
            <Minus />
          </button>
          <button
            aria-label="Zoom in"
            onClick={() => magnify(0.82)}
          >
            <Plus />
          </button>
        </div>
        <div className="map-tools">
          {compact ? <>
            <button aria-label="More map tools" popoverTarget="secondary-tools"><Ellipsis /></button>
            <div id="secondary-tools" className="secondary-tools" popover="auto">{secondary}</div>
          </> : secondary}
        </div>
      </div>
    </>
  )
}
