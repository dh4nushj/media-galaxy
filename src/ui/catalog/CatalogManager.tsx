import { useEffect, useState } from 'react'
import type { Graph } from '../../graph/schema'
import { ImportRecordings } from './ImportRecordings'
import { Curation } from './Curation'
import { api, type Status, useOperation } from './service'

export function CatalogManager({ graph, reload }: { graph: Graph | null; reload: () => Promise<void> }) {
  const [tab, setTab] = useState<'import' | 'curate'>('import')
  const [status, setStatus] = useState<Status>()
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const build = useOperation()
  useEffect(() => {
    const abort = new AbortController()
    api<Status>('status', {}, abort.signal).then(s => {
      if (!abort.signal.aborted) { setStatus(s); setLoadError('') }
    }).catch(e => { if (!abort.signal.aborted) setLoadError(e.message) })
    return () => abort.abort()
  }, [attempt])
  async function refresh() { setStatus(await api<Status>('status')) }
  return <>
    <div className="catalog-subhead">{status ? `${status.total.toLocaleString()} recordings · Local library` : 'Local library'}</div>
    {loadError && <div role="alert">{loadError} <button onClick={() => setAttempt(a => a + 1)}>Retry</button></div>}
    {status && <>
      <nav className="catalog-tabs" aria-label="Catalog tools">
        <button aria-pressed={tab === 'import'} onClick={() => setTab('import')}>Add recordings</button>
        <button aria-pressed={tab === 'curate'} onClick={() => setTab('curate')}>Curate library</button>
      </nav>
      <div hidden={tab !== 'import'}><ImportRecordings status={status} onConfirm={async () => {
        await refresh()
        setNotice('')
      }} onCurate={() => setTab('curate')} /></div>
      <div hidden={tab !== 'curate'}><Curation status={status} graph={graph} refresh={refresh} onChanged={() => setNotice('')} /></div>
      <footer className="catalog-footer">
        <button disabled={build.busy} onClick={() => build.run(async () => {
          setNotice('')
          await api('build')
          await reload()
          await refresh()
          setNotice('Your updated galaxy is open behind this window.')
        })}>{build.busy ? 'Updating galaxy…' : 'Update galaxy'}</button>
        <a href="?catalog=private&file=1">Open a graph file</a>
      </footer>
      {build.error && <p role="alert">{build.error}</p>}
      {notice && <p role="status">{notice}</p>}
    </>}
    {!status && !loadError && <p role="status">Reading private catalog…</p>}
  </>
}
