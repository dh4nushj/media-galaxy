import { useState } from 'react'
import { validateGraph } from '../../graph/schema'

export interface Recording {
  id: string
  title: string
  creator: string
  album?: string
}
export interface Status {
  total: number
  completed: number
  remaining: number
  ambiguous: number
  pending: { batch: string; seeds: number; model: string }[]
  appleConfigured: boolean
  needsCuration: Recording[]
  graphAvailable: boolean
}

export async function api<T>(action: string, payload: object = {}, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/__catalog/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Media-Galaxy': 'local' },
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal,
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('Start the local catalog service with npm run catalog, then reopen this page.')
  const data = await response.json()
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'The catalog operation failed.')
  return data
}

export async function loadManagedGraph(signal?: AbortSignal) {
  const graph = validateGraph(await api<unknown>('graph', {}, signal), 'music')
  if (graph.source !== 'apple-private' || graph.provenance?.mode !== 'curated')
    throw new Error('The local service returned an unexpected galaxy.')
  return graph
}

export function useOperation() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(work: () => Promise<void>) {
    setError('')
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The catalog operation failed.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, clearError: () => setError('') }
}

export async function fileText(file: File) {
  if (file.size > 4 * 1024 * 1024) throw new Error('Choose a file smaller than 4 MiB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
    bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new Error('Choose a UTF-8 file or an Apple Music Unicode text export.')
  }
}
