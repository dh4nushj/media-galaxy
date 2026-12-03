import { useId, useMemo, useState } from 'react'
import type { Recording } from './service'

export function RecordingPicker({ rows, label, onSelect }: {
  rows: Recording[]; label: string; onSelect: (recording: Recording | null) => void
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Recording | null>(null)
  const resultId = useId()
  const matches = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    return rows.filter(r => {
      const text = [r.title, r.creator, r.album, r.id].join(' ').toLowerCase()
      return terms.every(term => text.includes(term))
    }).slice(0, 12)
  }, [query, rows])
  return <div>
    <label>{label}<input type="search" value={query} aria-controls={resultId}
      placeholder="Search title, artist or album" onChange={e => {
        setQuery(e.target.value); setPicked(null); onSelect(null)
      }} /></label>
    <div id={resultId} className="recording-results">
      {picked ? <small role="status">Selected · {picked.title} · {picked.creator}</small> : matches.map(row => (
        <button key={row.id} type="button" onClick={() => { setPicked(row); onSelect(row) }}>
          {row.title}<small>{row.creator}{row.album && ' · ' + row.album}</small>
        </button>
      ))}
      {!picked && query.trim() && !matches.length && <p>No matching recordings.</p>}
    </div>
  </div>
}
