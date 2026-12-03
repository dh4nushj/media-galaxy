import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Category, Graph } from '../../graph/schema'
import { RecordingPicker } from './RecordingPicker'
import { api, type Recording, useOperation } from './service'

interface Edits { removed: string[]; canUndo: boolean; revision: string }
export function Editor({ graph, seed, reload }: { graph: Graph; seed: string; reload: () => Promise<void> }) {
  const [edits, setEdits] = useState<Edits>()
  const [loadError, setLoadError] = useState('')
  const [target, setTarget] = useState<Recording | null>(null)
  const [category, setCategory] = useState<Category>('atmosphere')
  const [why, setWhy] = useState('')
  const [notice, setNotice] = useState('')
  const work = useOperation()
  const index = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph])
  const node = index.get(seed)!
  const candidates = useMemo(() => graph.nodes.filter(n => n.id !== seed), [graph, seed])
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const state = await api<Edits>('edits', { seed }, signal)
    if (!signal?.aborted) { setEdits(state); setLoadError('') }
  }, [seed])
  useEffect(() => {
    const abort = new AbortController()
    refresh(abort.signal).catch(e => { if (!abort.signal.aborted) setLoadError(e.message) })
    return () => abort.abort()
  }, [refresh])
  async function change(action: 'add' | 'remove' | 'restore' | 'undo', targetId?: string) {
    if (!edits) return
    setNotice('')
    const payload = { seed, revision: edits.revision, ...(action !== 'undo' && { action, target: targetId }),
      ...(action === 'add' && { category, explanation: why.trim() }) }
    try {
      setEdits(await api<Edits>(action === 'undo' ? 'undo' : 'edit', payload))
      await reload()
      setNotice(action === 'undo' ? 'Last change undone.' : action === 'remove' ? 'Connection removed.' :
        action === 'restore' ? 'Connection restored.' : 'Your connection was added.')
    } catch (error) {
      // Other local windows may have edited the same recording.
      await refresh()
      await reload()
      throw error
    }
  }
  return <section className="catalog-section">
    <div className="catalog-subhead">{node.creator}{node.album && ' · ' + node.album}</div>
    <h3>{node.title}</h3>
    <p>Edits change this recording’s outgoing connections immediately. Choose Update galaxy in the Catalog Manager to recompute positions.</p>
    <fieldset disabled={work.busy || !edits}>
      {!!node.edges.length && <>
        <h4>Outgoing recommendations</h4>
        <ul className="catalog-list">{node.edges.map(edge => {
          const dest = index.get(edge.to)!
          return <li key={edge.to} className="edit-row"><div><strong>{dest.title}</strong><small>{dest.creator}</small>
            <span>{edge.judgments?.map(j => `${j.category === 'atmosphere' ? 'Atmosphere' : 'Discovery'} · ${j.author === 'user' ? 'You' : 'AI'}`).join(' / ')}</span></div>
            <button aria-label={'Remove connection to ' + dest.title} onClick={() => work.run(() => change('remove', dest.id))}>Remove</button>
          </li>
        })}</ul>
      </>}
      {!!edits?.removed.length && <details>
        <summary>Removed connections · {edits.removed.length}</summary>
        <ul className="catalog-list">{edits.removed.map(id => {
          const dest = index.get(id)
          return <li key={id} className="edit-row"><div>{dest?.title ?? id}<small>{dest?.creator}</small></div>
            <button onClick={() => work.run(() => change('restore', id))}>Restore</button>
          </li>
        })}</ul>
      </details>}
      <h4>Add a connection</h4>
      <RecordingPicker key={seed} label="Destination recording" rows={candidates} onSelect={setTarget} />
      <label>Recommendation type<select value={category} onChange={e => setCategory(e.target.value as Category)}>
        <option value="atmosphere">Similar atmosphere</option><option value="discovery">Musical discovery</option>
      </select></label>
      <label>Explanation <span>(optional)</span><textarea rows={2} maxLength={500} value={why} onChange={e => setWhy(e.target.value)} /></label>
      <div className="catalog-buttons">
        <button className="catalog-primary" disabled={!target || node.edges.some(e => e.to === target.id && e.judgments?.some(j => j.category === category))}
          onClick={() => work.run(() => change('add', target?.id))}>Add connection</button>
        <button disabled={!edits?.canUndo} onClick={() => work.run(() => change('undo'))}>Undo last edit</button>
      </div>
    </fieldset>
    {work.busy && <p role="status">Saving changes and updating your galaxy…</p>}
    {notice && <p role="status">{notice}</p>}
    {work.error && <p role="alert">{work.error}</p>}
    {loadError && <p role="alert">{loadError} <button onClick={() => work.run(() => refresh())}>Retry</button></p>}
  </section>
}
