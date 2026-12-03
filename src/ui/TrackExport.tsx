import { useState } from 'react'
import type { AtlasNode } from '../graph/schema'

type Track = Pick<AtlasNode, 'title' | 'creator' | 'album' | 'isrc'>

export function trackList(tracks: Track[], format: 'csv' | 'txt') {
  const line = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim()
  if (format === 'txt') return tracks.map(t => line(t.creator) + ' — ' + line(t.title)).join('\n')
  function field(value = '') {
    const safe = /^[\s\uFEFF]*[=+@-]/u.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return ['Track,Artist,Album,ISRC', ...tracks.map(t =>
    [t.title, t.creator, t.album, t.isrc].map(field).join(','))].join('\r\n') + '\r\n'
}

export function TrackExport({ ids, index, name }: {
  ids: string[]
  index: Map<string, AtlasNode>
  name: string
}) {
  const [status, setStatus] = useState('')
  const [manual, setManual] = useState('')
  const tracks = ids.flatMap(id => index.get(id) ?? [])
  if (tracks.length !== ids.length) return <p role="alert">Part of this list is missing from the loaded catalog.</p>
  function download(format: 'csv' | 'txt') {
    const blob = new Blob([format === 'csv' ? '\uFEFF' : '', trackList(tracks, format)],
      { type: (format === 'csv' ? 'text/csv' : 'text/plain') + ';charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = name + '.' + format
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  async function copy() {
    const text = trackList(tracks, 'txt')
    try {
      await navigator.clipboard.writeText(text)
      setStatus('Track list copied.')
    } catch {
      setManual(text)
      setStatus('Select the text below and copy it.')
    }
  }
  return <section aria-label="Track list export">
    <p>{tracks.length} {tracks.length === 1 ? 'recording' : 'recordings'} in traversal order</p>
    <div className="actions">
      <button onClick={() => download('csv')}>Download CSV</button>
      <button onClick={() => download('txt')}>Download text</button>
      <button onClick={copy}>Copy track list</button>
    </div>
    {status && <p role="status">{status}</p>}
    {manual && <textarea aria-label="Track list to copy" readOnly value={manual} onFocus={e => e.target.select()} />}
  </section>
}
