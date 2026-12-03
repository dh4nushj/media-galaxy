import { useEffect, useRef, useState } from 'react'
import { ListVideo } from 'lucide-react'
import { validateGraph, type Graph } from '../../graph/schema'
import { Explorer, type Memory } from '../Explorer'
import { api, useOperation } from './service'
import { Sheet } from './Sheet'
import './catalog.css'

interface Status { total: number; available: number; date: string | null; languages: string[]; genres: string[] }
interface Proposal { id: string; title: string; year: number; creator: string; rating: string; existing: boolean }
interface Preview { date: string; total: number; items: Proposal[] }

function MovieCatalog({ reload }: { reload: () => Promise<void> }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [checked, setChecked] = useState<string[]>([])
  const [filters, setFilters] = useState({ mode: 'popular', query: '', genre: '', language: '', decade: '', minSites: '5' })
  const [page, setPage] = useState(0)
  const [message, setMessage] = useState('')
  const { busy, error, run } = useOperation()
  useEffect(() => {
    const stop = new AbortController()
    api<Status>('movie-status', {}, stop.signal).then(setStatus).catch(e => {
      if (!stop.signal.aborted) setMessage(e.message)
    })
    return () => stop.abort()
  }, [])
  function change(key: keyof typeof filters, value: string) {
    setFilters(f => ({ ...f, [key]: value }))
    setPreview(null)
    setChecked([])
    setPage(0)
    setMessage('')
  }
  async function find(p: number) {
    const data = await api<Preview>('movie-preview', { ...filters, offset: p * 40 })
    setPage(p)
    setPreview(data)
    setChecked([])
    setMessage('')
  }
  return <div className="catalog-section">
    <p>{status ? status.total + ' titles in your galaxy' : 'Opening movie catalog…'}</p>
    {status?.date && <small>{status.available} eligible titles · Wikidata index {status.date}</small>}
    <fieldset disabled={busy}>
      <label>Film title<input type="search" value={filters.query} onChange={e => change('query', e.target.value)} /></label>
      <label>Discover by<select value={filters.mode} onChange={e => change('mode', e.target.value)}>
        <option value="popular">Wikipedia coverage</option><option value="rated">Audience ratings</option>
        <option value="rising">Rising Wikimedia coverage</option><option value="recent">Recent releases</option>
      </select></label>
      <details><summary>Discovery filters</summary>
        {(['language', 'genre'] as const).map(key => <label key={key}>{key === 'genre' ? 'Genre' : 'Language'}
          <select value={filters[key]} onChange={e => change(key, e.target.value)}>
            <option value="">All</option>{(key === 'genre' ? status?.genres : status?.languages)?.map(v => <option key={v}>{v}</option>)}
          </select></label>)}
        <label>Decade<select value={filters.decade} onChange={e => change('decade', e.target.value)}><option value="">All</option>
          {Array.from({ length: Math.floor((new Date().getFullYear()-1900)/10)+1 }, (_, i) => 1900+i*10).reverse().map(v => <option key={v} value={v}>{v}s</option>)}
        </select></label>
        <label>Minimum Wikimedia sitelinks<input type="number" min="5" max="500" value={filters.minSites} onChange={e => change('minSites', e.target.value)} /></label>
      </details>
      <div className="catalog-buttons">
        <button className="catalog-primary" disabled={!status?.date} onClick={() => run(() => find(0))}>Preview titles</button>
        <button onClick={() => run(async () => {
          setMessage('Refreshing the local index. Completed pages are saved.')
          await api('movie-refresh')
          setStatus(await api<Status>('movie-status'))
          setPreview(null)
          setMessage('Discovery index refreshed.')
        })}>Refresh discovery index</button>
      </div>
      {preview && <>
        <p>{preview.total} matching titles</p>
        <ul className="catalog-list">{preview.items.map(f => <li key={f.id}><label>
          <input type="checkbox" disabled={f.existing} checked={checked.includes(f.id)}
            onChange={e => setChecked(ids => e.target.checked ? [...ids, f.id] : ids.filter(id => id !== f.id))} />
          {' '}{f.title} ({f.year}){f.existing && ' · In galaxy'}<small>{f.creator} · {f.rating}</small>
        </label></li>)}</ul>
        <div className="catalog-buttons">
          <button disabled={!page} onClick={() => run(() => find(page-1))}>Previous</button>
          <button disabled={(page+1)*40 >= preview.total} onClick={() => run(() => find(page+1))}>Next</button>
          <button onClick={() => setChecked(preview.items.filter(f => !f.existing).map(f => f.id))}>Select new on page</button>
          <button disabled={!checked.length} onClick={() => run(async () => {
            const result = await api<{added:number}>('movie-add', { date:preview.date, ids:checked })
            await reload()
            setStatus(await api<Status>('movie-status'))
            await find(page)
            setMessage(result.added + (result.added === 1 ? ' title' : ' titles') + ' added to the galaxy.')
          })}>Add selected ({checked.length})</button>
        </div>
      </>}
      <button onClick={() => run(async () => { await api('movie-build'); await reload(); setMessage('Movie galaxy rebuilt.') })} disabled={!status?.date}>Rebuild movie galaxy</button>
    </fieldset>
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    <details><summary>Sources and credits</summary><p>Film metadata from Wikidata (CC0). Community rating similarity uses MovieTweetings by Simon Dooms, Toon De Pessemier and Luc Martens (2013, MIT). The ratings snapshot ends in 2021.</p></details>
  </div>
}

export default function ManagedMovies({ graph, onGraph, initial, remember }: {
  graph: Graph | null; onGraph: (g: Graph) => void; initial?: Memory; remember: (m: Memory) => void
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const mounted = useRef(false)
  async function reload() {
    const next = validateGraph(await api('movie-graph'), 'movies', true)
    if (mounted.current) {
      onGraph(next)
      setVersion(v => v + 1)
    }
  }
  useEffect(() => {
    mounted.current = true
    const stop = new AbortController()
    api('movie-graph', {}, stop.signal).then(raw => {
      if (!stop.signal.aborted) onGraph(validateGraph(raw, 'movies', true))
    }).catch(e => { if (!stop.signal.aborted) setError(e.message) })
    return () => { mounted.current = false; stop.abort() }
  }, [onGraph])
  return <>
    {graph ? <Explorer key={version} graph={graph} initial={initial} remember={remember} suspended={open}
      dockAction={<button title="Movie catalog" aria-label="Movie catalog" onClick={() => setOpen(true)}><ListVideo /></button>} /> :
      <section className="state">{error || 'Opening movie galaxy…'}<button onClick={() => setOpen(true)}>Movie catalog</button></section>}
    {open && <Sheet title="Movie catalog" onClose={() => setOpen(false)}><MovieCatalog reload={reload} /></Sheet>}
  </>
}
