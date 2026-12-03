import { useEffect, useState } from 'react'
import { Play, X } from 'lucide-react'
import { api } from './service'

export function RecordingPlayer({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const [country, setCountry] = useState('in')
  const [song, setSong] = useState('')
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!open) return
    const abort = new AbortController()
    api<{ song: unknown }>('recording-player', { seed: id, country }, abort.signal)
      .then(result => {
        if (abort.signal.aborted) return
        if (typeof result.song === 'string' && /^[1-9][0-9]{0,19}$/.test(result.song)) {
          setSong(result.song)
          setStatus('')
        } else setStatus('No verified preview for this recording in this storefront.')
      }).catch(() => {
        if (!abort.signal.aborted) setStatus('Apple Music lookup is unavailable. Close and retry later.')
      })
    return () => abort.abort()
  }, [id, country, open])
  function reset() {
    setSong('')
    setStatus('Checking the recording with Apple…')
  }
  return <section className="recording-preview" aria-label="Apple Music preview">
    <button aria-expanded={open} onClick={() => { reset(); setOpen(!open) }}>
      {open ? <X aria-hidden="true" /> : <Play aria-hidden="true" />}
      {open ? 'Close preview' : 'Preview on Apple Music'}
    </button>
    {open && <>
      <label>Storefront <select value={country} onChange={event => { reset(); setCountry(event.target.value) }}>
        <option value="in">India</option><option value="us">United States</option>
        <option value="gb">United Kingdom</option>
      </select></label>
      {status && <p role="status">{status}</p>}
      {song && <>
        <iframe title="Apple Music player" width="100%" height="175" frameBorder="0"
          referrerPolicy="no-referrer" src={'https://embed.music.apple.com/' + country + '/song/' + song} />
        <a target="_blank" rel="noreferrer" href={'https://music.apple.com/' + country + '/song/' + song}>Open song in Apple Music ↗</a>
      </>}
    </>}
  </section>
}
