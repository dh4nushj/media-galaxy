import { useRef, useState } from 'react'
import type { Graph } from '../../graph/schema'
import { RecordingPicker } from './RecordingPicker'
import { api, fileText, type Recording, type Status, useOperation } from './service'

type RequestResult = { batch: string; request: { model: string; seeds: string[] }; prompt: string } | { batch: null }
type Prepared = Extract<RequestResult, { batch: string }>
interface Summary { recommendations: number; abstentions: number }

function saveRequest(prepared: Prepared) {
  const blob = new Blob([JSON.stringify(prepared.request, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url; link.download = 'curation-' + prepared.batch.slice(0, 12) + '.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Curation({ status, graph, refresh, onChanged }: {
  status: Status; graph: Graph | null; refresh: () => Promise<void>; onChanged: () => void
}) {
  const [batch, setBatch] = useState<Prepared | null>(null)
  const [raw, setRaw] = useState('')
  const [validated, setValidated] = useState<Summary | null>(null)
  const [notice, setNotice] = useState('')
  const [model, setModel] = useState('')
  const [size, setSize] = useState(8)
  const [seed, setSeed] = useState<Recording | null>(null)
  const [queue, setQueue] = useState<'next' | 'refresh'>('next')
  const [showPrompt, setShowPrompt] = useState(false)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const work = useOperation()
  function response(value: string) {
    setRaw(value); setValidated(null); setNotice('')
  }
  async function open(result: RequestResult) {
    if (!result.batch) { setNotice('No eligible recordings are waiting for curation.'); return }
    setBatch(result); setValidated(null); setRaw(''); setNotice(''); setShowPrompt(false)
    await refresh()
  }
  return <section className="catalog-section">
    <h3>{batch ? 'Curate this batch' : 'Prepare AI curation'}</h3>
    <p>{status.completed.toLocaleString()} of {status.total.toLocaleString()} curated · {status.needsCuration.length.toLocaleString()} eligible and waiting
      {status.ambiguous > 0 && ` · ${status.ambiguous} ambiguous identities`}</p>
    {!!status.needsCuration.length && <details>
      <summary>Recordings awaiting curation</summary>
      <ul className="catalog-list">
        {status.needsCuration.map(r => <li key={r.id}>{r.title}<small>{r.creator} · {r.album}</small></li>)}
      </ul>
    </details>}
    {!batch && <>
      {!!status.pending.length && <div className="catalog-pending"><h4>Saved requests</h4>
        {status.pending.map(p => <button disabled={work.busy} key={p.batch}
          onClick={() => work.run(async () => open(await api<RequestResult>('resume', { batch: p.batch })))}>
          Resume · {p.seeds} recording{p.seeds === 1 ? '' : 's'} · {p.model} · {p.batch.slice(0, 8)}
        </button>)}</div>}
      <form onSubmit={e => {
        e.preventDefault()
        void work.run(async () => open(await api<RequestResult>('prepare', {
          model: model.trim(), size, ...(queue === 'refresh' && seed && { seeds: [seed.id] }),
        })))
      }}>
        <fieldset disabled={work.busy}>
          <label>Recordings to curate<select value={queue} onChange={e => setQueue(e.target.value as typeof queue)}>
            <option value="next">Next uncurated recordings</option>
            <option value="refresh">Refresh an existing recording</option>
          </select></label>
          {queue === 'refresh' && <>
            <RecordingPicker label="Recording to refresh" rows={graph?.nodes ?? []} onSelect={setSeed} />
            <p>Accepting a refresh replaces this recording’s outgoing AI lists. Choose a recording whose recommendations you want to reconsider.</p>
          </>}
          <label>Assistant and model name<input value={model} required maxLength={120}
            placeholder="Enter the model you will use" onChange={e => setModel(e.target.value)} /></label>
          {queue === 'next' && <label>Recordings per request<input type="number" value={size || ''} min={1} max={128} required
            onChange={e => setSize(Number(e.target.value))} /></label>}
          <p>Each request includes the eligible catalog so the assistant can choose destinations across your library. You decide where to share it.</p>
          <button className="catalog-primary" type="submit"
            disabled={!model.trim() || (queue === 'next' ? !status.needsCuration.length : !seed)}>
            Generate request
          </button>
        </fieldset>
      </form>
    </>}
    {batch && <fieldset disabled={work.busy}>
      <p>{batch.request.seeds.length} recording{batch.request.seeds.length === 1 ? '' : 's'} · {batch.request.model} · Batch {batch.batch.slice(0, 8)}</p>
      <p>Copy the complete prompt into your chosen assistant, or attach the request file and ask it to follow the enclosed instructions. Ask for the JSON answer. Return here with its response.</p>
      <div className="catalog-buttons">
        <button className="catalog-primary" onClick={() => work.run(async () => {
          try {
            await navigator.clipboard.writeText(batch.prompt); setNotice('Complete prompt copied.')
          } catch {
            setShowPrompt(true); setNotice('Select and copy the complete prompt below.')
            requestAnimationFrame(() => { promptRef.current?.focus(); promptRef.current?.select() })
          }
        })}>Copy complete prompt</button>
        <button onClick={() => saveRequest(batch)}>Download request JSON</button>
        <button onClick={() => setShowPrompt(!showPrompt)}>{showPrompt ? 'Hide prompt' : 'Read prompt'}</button>
      </div>
      {showPrompt && <label>Complete curation prompt<textarea ref={promptRef} readOnly rows={6} value={batch.prompt} /></label>}
      <label>Paste JSON response<textarea spellCheck={false} rows={5} value={raw} onChange={e => response(e.target.value)} /></label>
      <label>Or upload response JSON<input type="file" accept=".json,application/json" onChange={e => {
        const file = e.currentTarget.files?.[0]
        if (file) void work.run(async () => response(await fileText(file)))
      }} /></label>
      {validated && <p role="status">Validated {validated.recommendations} recommendation{validated.recommendations === 1 ? '' : 's'} and {validated.abstentions} category abstention{validated.abstentions === 1 ? '' : 's'}.</p>}
      <div className="catalog-buttons">
        {!validated ? <button className="catalog-primary" disabled={!raw.trim()} onClick={() => work.run(async () => {
          setValidated(await api<Summary>('validate', { batch: batch.batch, raw }))
        })}>Validate response</button> : <button className="catalog-primary" onClick={() => work.run(async () => {
          await api('accept', { batch: batch.batch, raw })
          setBatch(null); setRaw(''); setValidated(null); onChanged()
          setNotice('Batch accepted. Update the galaxy to explore these recommendations.')
          await refresh()
        })}>Accept recommendations</button>}
        <button onClick={() => { setBatch(null); response(''); setNotice('The frozen request is available under Saved requests.') }}>Leave batch</button>
      </div>
    </fieldset>}
    {work.busy && <p role="status">Working…</p>}
    {work.error && <p role="alert">{work.error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>
}
