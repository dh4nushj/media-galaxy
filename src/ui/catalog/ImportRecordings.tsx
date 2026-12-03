import { useState } from 'react'
import { api, fileText, type Status, useOperation } from './service'

type Kind = 'url' | 'csv' | 'manual'
type RowState = 'new' | 'existing' | 'duplicate' | 'skipped' | 'conflict'
interface Preview {
  notice?: string
  previewId: string
  counts: Record<RowState, number>
  rows: { title: string; creator: string; album?: string; status: RowState; reason?: string }[]
}
const labels: Record<RowState, string> = {
  new: 'New', existing: 'In library', duplicate: 'Repeated', skipped: 'Skipped', conflict: 'Conflicting identity',
}
export function ImportRecordings({ status, onConfirm, onCurate }: {
  status: Status; onConfirm: () => Promise<void>; onCurate: () => void
}) {
  const [kind, setKind] = useState<Kind>('url')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('')
  const [added, setAdded] = useState<number | null>(null)
  const work = useOperation()
  const rows = preview?.rows.filter(r => !filter || r.status === filter) ?? []
  const pages = Math.max(1, Math.ceil(rows.length / 15))
  function chooseKind(next: Kind) { work.clearError(); setKind(next) }
  async function extract(data: FormData) {
    const file = data.get('file')
    const text = file instanceof File && file.size ? await fileText(file) : ''
    const payload = kind === 'url' ? { kind, url: data.get('url'), musicKit: data.has('musicKit'), ...(text && { text }) } :
      kind === 'csv' ? { kind, text } :
      { kind, title: data.get('title'), creator: data.get('creator'), album: data.get('album'), isrc: data.get('isrc') }
    const result = await api<Preview>('preview', payload)
    setPreview(result); setAdded(null); setPage(0); setFilter('')
  }
  return <section className="catalog-section">
    {!preview && added === null && <>
      <form onSubmit={e => { e.preventDefault(); const data = new FormData(e.currentTarget); void work.run(() => extract(data)) }}>
        <fieldset disabled={work.busy}>
          <label>Import from
            <select value={kind} onChange={e => chooseKind(e.target.value as Kind)}>
              <option value="url">Apple Music link</option><option value="csv">Library CSV or playlist text</option>
              <option value="manual">Recording details</option>
            </select>
          </label>
          {kind === 'url' && <>
            <label>Apple Music URL
              <input type="url" name="url" required placeholder="https://music.apple.com/…" autoComplete="off" />
            </label>
            <p>Album and song links use public iTunes and MusicBrainz lookups. Playlist links need MusicKit. You can also import a playlist text file.</p>
            <details><summary>Advanced import options</summary>
              <label>Library export for unmatched recordings
                <input type="file" name="file" accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values" />
              </label>
              {status.appleConfigured && <label><input type="checkbox" name="musicKit" /> Use MusicKit for song lookup</label>}
              <p>For catalog playlist lookup, create a Media ID and key in your Apple developer account, then generate a signed developer token using Apple’s instructions. Save <code>APPLE_MUSIC_DEVELOPER_TOKEN=your-signed-token</code> in <code>.env.catalog.local</code> in the project folder and restart the local service. Use independently supplied recording details or a playlist text export for private playlists and Spotify.</p>
              <a href="https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens" target="_blank" rel="noreferrer">Apple developer token instructions</a>
            </details>
          </>}
          {kind === 'csv' && <>
            <label>Library export <input type="file" name="file" required accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values" /></label>
            <p>In Music on Mac, select the playlist and choose File › Library › Export Playlist, then Text files. You can also use a CSV with title and artist columns. Album, ISRC and Apple ID help distinguish versions.</p>
          </>}
          {kind === 'manual' && <>
            <label>Recording title <input name="title" required maxLength={300} /></label>
            <label>Artist credit <input name="creator" required maxLength={300} /></label>
            <label>Album <span>(optional)</span><input name="album" maxLength={300} /></label>
            <label>ISRC <span>(optional)</span><input name="isrc" maxLength={15} /></label>
          </>}
          <button className="catalog-primary" type="submit">{work.busy ? 'Reading recordings…' : kind === 'url' ? 'Extract recordings' : 'Preview recordings'}</button>
        </fieldset>
      </form>
    </>}
    {preview && <>
      <h3>Review recordings</h3>
      {preview.notice && <p role="status">{preview.notice}</p>}
      {kind === 'url' && preview.counts.skipped > 0 && <p>Some entries could not be imported. Choose Skipped below to see why.</p>}
      <p>{(Object.keys(labels) as RowState[]).map(k => `${labels[k]} ${preview.counts[k] || 0}`).join(' · ')}</p>
      <label>Show recordings<select value={filter} onChange={e => { setFilter(e.target.value); setPage(0) }}>
        <option value="">All entries</option>
        {(Object.keys(labels) as RowState[]).map(k => <option key={k} value={k}>{labels[k]}</option>)}
      </select></label>
      <ol className="catalog-list" aria-label="Import preview" start={page * 15 + 1}>
        {rows.slice(page * 15, page * 15 + 15).map((r, i) => <li key={i}>
          <strong>{r.title || 'Unavailable recording'}</strong><small>{[r.creator, r.album].filter(Boolean).join(' · ')}</small>
          <span>{labels[r.status]}{r.reason && ' · ' + r.reason}</span>
        </li>)}
      </ol>
      {pages > 1 && <div className="pager">
        <button disabled={page === 0} onClick={() => setPage(p => p - 1)}>Previous</button>
        <span>{page + 1} / {pages}</span><button disabled={page + 1 >= pages} onClick={() => setPage(p => p + 1)}>Next</button>
      </div>}
      {!!preview.counts.new && !!status.pending.length && <p role="status">
        Adding recordings supersedes saved curation requests from this catalog. Finish any pending responses first if you want to keep them.
      </p>}
      <div className="catalog-buttons">
        <button className="catalog-primary" disabled={!preview.counts.new || work.busy}
          onClick={() => work.run(async () => {
            const result = await api<{ added: number }>('confirm', { previewId: preview.previewId })
            setAdded(result.added); setPreview(null)
            await onConfirm()
          })}>{work.busy ? 'Adding…' : `Add ${preview.counts.new} new recording${preview.counts.new === 1 ? '' : 's'}`}</button>
        <button disabled={work.busy} onClick={() => setPreview(null)}>Change import</button>
      </div>
    </>}
    {added !== null && <>
      <h3 role="status">{added} recording{added === 1 ? '' : 's'} added to your library</h3>
      <p>Prepare a curation request to find connections, or update the galaxy to browse these additions now.</p>
      <div className="catalog-buttons"><button className="catalog-primary" onClick={onCurate}>Prepare AI curation</button>
        <button onClick={() => setAdded(null)}>Add more recordings</button></div>
    </>}
    {work.error && <><p role="alert">{work.error}</p>
      {kind === 'url' && !preview && <button onClick={() => chooseKind('csv')}>Use a playlist export</button>}
    </>}
  </section>
}
