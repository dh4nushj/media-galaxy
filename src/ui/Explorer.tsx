import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, Download, Footprints, History, Pause, Play, Route, Search, SkipForward, X } from 'lucide-react'
import { discover } from '../graph/discovery'
import { indexNodes } from '../graph/queries'
import { shortestPath } from '../graph/path'
import { searchFor } from '../graph/search'
import type { Graph } from '../graph/schema'
import { useTypeSearch } from './useTypeSearch'
import { Viewport } from './Viewport'
import { Constellations, type Constellation } from '../graph/constellations'
import { BrowseObjects } from './BrowseObjects'
import { useEnvironment } from './EnvironmentSettings'
import { ExplorationGuide } from './ExplorationGuide'
import { TrackExport } from './TrackExport'
import { navigateMedia, readMediaLink, shareable } from './mediaLinks'
import { Inspector } from './Inspector'

export interface Memory {
  trail: string[]
  cursor: number
  selected: string | null
}
const empty: Memory = { trail: [], cursor: -1, selected: null }
const noRoute: string[] = []
export function Explorer({
  graph,
  initial,
  remember,
  dockAction,
  recordingPlayer,
  editAction,
  suspended = false,
  requested,
}: {
  graph: Graph
  recordingPlayer?: (id: string) => ReactNode
  dockAction?: ReactNode
  editAction?: (id: string) => ReactNode
  requested?: ReturnType<typeof readMediaLink> | null
  suspended?: boolean
  initial?: Memory
  remember: (m: Memory) => void
}) {
  const {ambient} = useEnvironment()
  const [memory, setMemory] = useState(initial ?? empty)
  const { trail, cursor, selected } = memory
  const index = useMemo(() => indexNodes(graph), [graph])
  const search = useMemo(() => searchFor(graph), [graph])
  useEffect(() => search.warm(), [search])
  const groups = useMemo(
    () => new Constellations(graph.medium === 'music' || (graph.source === 'curated-cinema' || graph.source === 'local-cinema' || graph.source === 'expanded-cinema') ? graph.nodes : []),
    [graph],
  )
  const [constellation, setConstellation] = useState<Constellation | null>(null)
  const [searchEpoch, resetSearch] = useState(0)
  const [focus, setFocus] = useState<string[]>(selected ? [selected] : [])
  const [overlay, setOverlay] = useState<'trail' | 'browse' | 'exportTrail' | 'exportJourney' | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [origin, setOrigin] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [route, setRoute] = useState<string[]>(noRoute)
  const [message, setMessage] = useState('')
  const [step, setStep] = useState<number | null>(null),
    [playing, setPlaying] = useState(false)
  const current = step !== null ? route[step] : ((origin && preview) || selected)
  const node = current ? index.get(current) : undefined
  const inspected = !origin && preview && node?.edges.some(e => e.to === preview)
    ? index.get(preview) : undefined
  const captionStops = route.length <= 3 ? route : [route[0], route[route.length - 1]]
  const visibleRoute = useMemo(
    () => (step === null ? route : route.slice(0, step + 1)),
    [route, step],
  )
  useEffect(() => remember(memory), [memory, remember])
  useEffect(() => {
    if (overlay) {
      dialog.current?.showModal()
      if (overlay === 'trail') dialog.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' })
    }
    else dialog.current?.close()
  }, [overlay])
  function cancelPath() {
    setConstellation(null)
    setOrigin(null)
    setPreview(null)
    setRoute(noRoute)
    setStep(null)
    setPlaying(false)
    setMessage('')
  }
  function record(id: string) {
    setLinkError(false)
    if (shareable(graph)) navigateMedia(graph.medium, id)
    setMemory((m) =>
      m.trail[m.cursor] === id
        ? { ...m, selected: id }
        : {
            trail: [...m.trail.slice(0, m.cursor + 1), id],
            cursor: m.cursor + 1,
            selected: id,
          },
    )
  }
  function destination(id: string) {
    if (!origin) return
    if (origin === id) {
      setMessage('Choose a different destination.')
      return
    }
    const path = shortestPath(index, origin, id)
    setPreview(null)
    if (!path) {
      setMessage('No directed route. Choose another destination.')
      setFocus([origin])
      return
    }
    setMessage('')
    setOrigin(null)
    setRoute(path)
    setFocus(path)
  }
  function pick(id: string) {
    if (origin) {
      destination(id)
      return
    }
    cancelPath()
    record(id)
    setFocus([id])
  }
  function inspect(id: string, promote = false) {
    if (!origin && !route.length && !constellation && node) {
      if (id === node.id) { setPreview(null); return }
      if (!promote && node.edges.some(e => e.to === id)) { setPreview(id); return }
    }
    pick(id)
  }
  function showGroup(group: Constellation, anchor?: string, fromSearch = false) {
    cancelPath()
    setOverlay(null)
    setConstellation(group)
    const id = anchor && group.ids.includes(anchor) ? anchor : group.ids[0]
    record(id)
    setFocus(group.ids)
    if (!fromSearch) resetSearch((n) => n + 1)
  }
  function close() {
    if (shareable(graph)) navigateMedia(graph.medium, null)
    setLinkError(false)
    resetSearch((n) => n + 1)
    cancelPath()
    setMemory((m) => ({ ...m, selected: null }))
  }
  function startPath() {
    if (!node) return
    cancelPath()
    record(node.id)
    setOrigin(node.id)
    setFocus([])
  }
  function go(i: number) {
    if (shareable(graph)) navigateMedia(graph.medium, trail[i])
    cancelPath()
    setMemory((m) => ({ ...m, cursor: i, selected: m.trail[i] }))
    setFocus([trail[i]])
    setOverlay(null)
  }
  function journey(i: number) {
    setStep(i)
    record(route[i])
    setFocus([route[i]])
    if (i === route.length - 1) setPlaying(false)
  }
  useEffect(() => {
    if (suspended || ambient || !playing || step === null || step >= route.length - 1) return
    const t = window.setTimeout(() => {
      const i = step + 1
      setStep(i)
      record(route[i])
      setFocus([route[i]])
      if (i === route.length - 1) setPlaying(false)
    }, 2600)
    return () => clearTimeout(t)
  }, [suspended, ambient, playing, step, route, graph])
  const [linkError, setLinkError] = useState(false)
  useEffect(() => {
    if (!requested || !shareable(graph)) return
    const id = !requested.invalidMode && requested.id && index.has(requested.id) ? requested.id : null
    setLinkError(requested.invalidMode || (requested.id !== null && !id))
    cancelPath()
    setOverlay(null)
    resetSearch(n => n + 1)
    setMemory(m => {
      if (!id || m.trail[m.cursor] === id) return { ...m, selected: id }
      return { selected: id, trail: [...m.trail.slice(0, m.cursor + 1), id], cursor: m.cursor + 1 }
    })
    setFocus(id ? [id] : [])
  }, [requested, graph, index])
  const query = useTypeSearch(
    search,
    overlay || suspended || ambient ? null : (origin ?? 'exploring') + searchEpoch,
    (id) => {
      if (origin) {
        setPreview(id)
        setFocus([id])
      } else pick(id)
    },
    (id, text, confirmedChoice) => {
      if (origin && id) destination(id)
      else if (!origin && !confirmedChoice) {
        const group = groups.exact(text)
        if (group && (group.kind === 'album' || group.ids.length > 1)) {
          showGroup(group, id ?? undefined, true)
          return true
        }
      }
      return false
    },
    close,
  )
  const browse = () => {
    setOverlay('browse')
  }
  return (
    <>
      {linkError && <div className="route" role="status">This media link is unavailable. <button onClick={close}>Dismiss</button></div>}
      <Viewport
        graph={graph}
        id={current}
        preview={inspected?.id}
        route={visibleRoute}
        members={constellation?.ids ?? noRoute}
        focus={focus}
        flightKeys={!ambient && !overlay && !query.visible && !query.choice}
        onManual={() => setPlaying(false)}
        onDiscover={() => {
          const recent = trail.slice(Math.max(0, cursor - 30), cursor + 1)
          if (node) recent.push(node.id)
          const id = discover(graph.nodes, recent)
          if (id) {
            resetSearch(n => n + 1)
            cancelPath()
            record(id)
            setFocus([id])
          }
        }}
        onEmpty={close}
        onPick={inspect}
        onBrowse={browse}
        dockAction={<>{dockAction}
          <button className="touch-search" aria-label="Search galaxy" disabled={suspended || !!overlay}
            onClick={() => query.inputRef.current?.focus({ preventScroll: true })}><Search /></button>
          <input ref={query.inputRef} className="touch-query-input" aria-label="Galaxy search query"
            type="text" inputMode="search" enterKeyHint="search" autoCapitalize="none"
            autoComplete="off" spellCheck={false} maxLength={80} tabIndex={-1} />
        </>}
        onReset={() => {
          close()
          setFocus([])
        }}
      />
      <button
        className="trail-launch"
        aria-label="Discovery trail"
        onClick={() => setOverlay('trail')}
      >
        <History />
        <span>Discovery trail</span>
      </button>
      {node && !origin && (
        <Inspector
          node={node}
          inspected={inspected}
          onExplore={() => inspected && pick(inspected.id)}
          graph={graph}
          index={index}
          routeActive={!!route.length}
          onPick={inspect}
          onClose={close}
          constellation={constellation}
          onGroup={(kind, name) => {
            const group = groups.forNode(node, kind, name)
            if (group && group !== constellation) showGroup(group, node.id)
            else {
              setConstellation(null)
              setFocus([node.id])
            }
          }}
          onFocus={() => setFocus(constellation?.ids ?? [node.id])}
          onPath={startPath}
          recordingPlayer={!suspended && !overlay && recordingPlayer?.(inspected?.id ?? node.id)}
          editAction={editAction?.(node.id)}
        />
      )}
      {!node && !origin && !linkError && <ExplorationGuide />}
      {origin && (
        <div className="route path-picker" role="region" aria-label="Choose a destination">
          <Route aria-hidden="true" /><span role="status">
            {message ||
              `From ${index.get(origin)?.title} · Type or select a destination`}
          </span>
          <button onClick={browse}>Browse</button>
          <button
            onClick={() => {
              cancelPath()
              setFocus([origin])
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {!!route.length && (
        <section className="route" aria-label="Graph route">
          <div className="route-caption" aria-live="polite"><Route aria-hidden="true" /><span>
            {step === null
              ? `${captionStops.map(id => index.get(id)?.title).join(' → ')} · ${route.length - 1} ${route.length === 2 ? 'link' : 'links'}`
              : `Stop ${step + 1} of ${route.length}`}
          </span></div>
          {step !== null && <progress className="journey-progress" aria-label="Journey progress"
            value={step + 1} max={route.length} />}
          {step === null ? (
            <button
              onClick={() => {
                journey(0)
                setPlaying(true)
              }}
            >
              <Play />
              {(graph.source === 'curated-cinema' || graph.source === 'local-cinema' || graph.source === 'expanded-cinema') ? 'Film journey' : 'Journey'}
            </button>
          ) : (
            <>
              <select
                aria-label="Inspect journey stop"
                value={step}
                onChange={(e) => {
                  setPlaying(false)
                  journey(Number(e.target.value))
                }}
              >
                {route.map((id, i) => (
                  <option key={id} value={i}>
                    {index.get(id)?.title}
                  </option>
                ))}
              </select>
              <button
                aria-label={playing ? 'Pause journey' : 'Resume journey'}
                disabled={step === route.length - 1}
                onClick={() => setPlaying((v) => !v)}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <button
                aria-label="Skip to next stop"
                disabled={step === route.length - 1}
                onClick={() => journey(step + 1)}
              >
                <SkipForward />
              </button>
            </>
          )}
          {graph.medium === 'music' && <button className="journey-export" onClick={() => { setPlaying(false); setOverlay('exportJourney') }}><Download aria-hidden="true" />Export</button>}
          <button
            className="route-exit" aria-label="Exit path"
            onClick={() => {
              cancelPath()
              setFocus(selected ? [selected] : [])
            }}
          >
            <X />
          </button>
        </section>
      )}
      <div
        className={'query' + (query.visible ? '' : ' clear')}
        role="status"
        aria-live="polite"
        aria-hidden={!query.visible}
        inert={!query.visible}
      >
        {query.choice ? (
          <span className="search-choices">
            <button aria-label="Previous search match" onPointerDown={e => e.preventDefault()}
              onClick={() => query.cycle.current(-1)}><ChevronLeft aria-hidden="true" /></button>
            <button aria-label={`Confirm search match, ${index.get(query.choice.id)?.title}, ${query.choice.position + 1} of ${query.choice.count}`}
              onPointerDown={e => e.preventDefault()}
              onClick={() => query.confirm.current()}>
              <span>{index.get(query.choice.id)?.title}</span> <small>{query.choice.position + 1}/{query.choice.count}</small>
            </button>
            <button aria-label="Next search match" onPointerDown={e => e.preventDefault()}
              onClick={() => query.cycle.current(1)}><ChevronRight aria-hidden="true" /></button>
          </span>
        ) : query.text}
      </div>
      <dialog
        ref={dialog}
        className="atlas-sheet"
        onCancel={() => setOverlay(null)}
        aria-label={overlay === 'trail' ? 'Discovery trail' : overlay === 'exportJourney' ? 'Export journey' : overlay === 'exportTrail' ? 'Export trail' : 'Browse objects'}
      >
        <button
          className="sheet-close"
          aria-label="Close"
          onClick={() => setOverlay(null)}
        >
          <X />
        </button>
        {overlay === 'exportTrail' || overlay === 'exportJourney' ? (
          <>
            <h2>{overlay === 'exportTrail' ? 'Export trail' : 'Export journey'}</h2>
            <TrackExport ids={overlay === 'exportTrail' ? trail : route} index={index}
              name={overlay === 'exportTrail' ? 'discovery-trail' : 'journey'} />
          </>
        ) : overlay === 'trail' ? (
          <>
            <h2>Discovery trail</h2>
            {trail.length ? (
              <>
                <div className="entries trail-entries">
                  {trail.map((id, i) => (
                    <button
                      key={i}
                      aria-current={i === cursor ? 'step' : undefined}
                      onClick={() => go(i)}
                    >
                      <span className="visit-index">{i + 1}.</span>
                      <span className="entry-title">{index.get(id)?.title}<small>{index.get(id)?.creator}</small></span>
                      {i === cursor && <Check aria-label="Current stop" />}
                    </button>
                  ))}
                </div>
                {graph.medium === 'music' && <button className="trail-export" onClick={() => setOverlay('exportTrail')}><Download aria-hidden="true" />Export</button>}
                <div className="pager">
                  <button disabled={cursor < 1} onClick={() => go(cursor - 1)}>
                    Back
                  </button>
                  <button
                    onClick={() =>
                      setMemory((m) => ({ ...m, trail: [], cursor: -1 }))
                    }
                  >
                    Clear trail
                  </button>
                  <button
                    disabled={cursor >= trail.length - 1}
                    onClick={() => go(cursor + 1)}
                  >
                    Forward
                  </button>
                </div>
              </>
            ) : (
              <p className="empty-trail"><Footprints aria-hidden="true" />Select an object to begin your trail.</p>
            )}
          </>
        ) : (
          <BrowseObjects
            graph={graph}
            groups={groups}
            destination={!!origin}
            originTitle={origin ? index.get(origin)?.title : undefined}
            selected={selected}
            onGroup={(g) => showGroup(g)}
            onPick={(id) => {
              setOverlay(null)
              pick(id)
            }}
          />
        )}
      </dialog>
    </>
  )
}
