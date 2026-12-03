import { useEffect, useRef, useState } from 'react'
import { Disc3, ListMusic, SlidersHorizontal } from 'lucide-react'
import type { Graph } from '../../graph/schema'
import { Explorer, type Memory } from '../Explorer'
import { RecordingPlayer } from './RecordingPlayer'
import { Editor } from './RecommendationEditor'
import { CatalogManager } from './CatalogManager'
import { loadManagedGraph } from './service'
import { Sheet } from './Sheet'
import './catalog.css'

export default function ManagedLibrary({ graph, onGraph, initial, remember }: {
  graph: Graph | null
  onGraph: (graph: Graph) => void
  initial?: Memory
  remember: (memory: Memory) => void
}) {
  const mounted = useRef(false)
  const [sheet, setSheet] = useState<'manager' | 'edit' | null>(null)
  const [seed, setSeed] = useState('')
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    mounted.current = true
    const abort = new AbortController()
    loadManagedGraph(abort.signal).then(g => {
      if (!abort.signal.aborted) { onGraph(g); setLoaded(true) }
    }).catch(e => { if (!abort.signal.aborted) { setError(e.message); setLoaded(true) } })
    return () => { mounted.current = false; abort.abort() }
  }, [onGraph])
  async function reload() {
    const next = await loadManagedGraph()
    if (!mounted.current) return
    onGraph(next)
    setError('')
    setVersion(v => v + 1)
  }
  return <>
    {graph?.nodes.length ? (
      <Explorer key={version} graph={graph} initial={initial} remember={remember} suspended={!!sheet}
        dockAction={<button title="Catalog Manager" aria-label="Catalog Manager" onClick={() => setSheet('manager')}><ListMusic /></button>}
        recordingPlayer={id => <RecordingPlayer key={id} id={id} />}
        editAction={id => <button title="Edit recommendations" aria-label="Edit recommendations" onClick={() => { setSeed(id); setSheet('edit') }}><SlidersHorizontal /></button>}
      />
    ) : (
      <section className="state catalog-welcome">
        <Disc3 />
        <h2>{loaded ? 'Your private galaxy' : 'Opening your private galaxy…'}</h2>
        {error && <p role="status">{error}</p>}
        <button onClick={() => setSheet('manager')}>Catalog Manager</button>
        <a href="?catalog=private&file=1">Open a graph file</a>
      </section>
    )}
    {sheet === 'manager' && <Sheet title="Catalog Manager" onClose={() => setSheet(null)}>
      <CatalogManager graph={graph} reload={reload} />
    </Sheet>}
    {sheet === 'edit' && graph && <Sheet title="Edit recommendations" onClose={() => setSheet(null)}>
      <Editor graph={graph} seed={seed} reload={reload} />
    </Sheet>}
  </>
}
