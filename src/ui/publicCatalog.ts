import { loadGraph } from '../graph/load'
import type { Graph, Medium } from '../graph/schema'
import { searchFor } from '../graph/search'
import { preparedLayouts, type OpeningLayout } from '../render/openingLayout'
import { openingVisuals } from './visualDefaults'

// At most two successful public loads per page. Never retain a private import,
// an aborted request or a failed response. Synthetic fixtures bypass the cache.
const loaded = new Map<Medium, Graph>()
export async function publicCatalog(medium: Medium, signal: AbortSignal) {
  if (new URLSearchParams(location.search).get('catalog') === 'synthetic')
    return loadGraph(medium, signal)
  const hit = loaded.get(medium)
  if (hit) return hit
  const { config } = await openingVisuals(medium)
  signal.throwIfAborted()
  let worker: Worker
  try {
    worker = new Worker(new URL('./catalog.worker.ts',import.meta.url), {type:'module'})
  } catch { return loadGraph(medium, signal) }
  let graph: Graph | undefined
  let stop = () => {}
  let abort = () => {}
  try {
    return await new Promise<Graph>((resolve,reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort)
      worker.onerror = event => {
        event.preventDefault()
        resolve(loadGraph(medium, signal))
      }
      worker.onmessage = ({data}: MessageEvent<{graph?: Graph; layout?: OpeningLayout; complete?:boolean}>) => {
        if (signal.aborted) return
        if (data.graph) {
          graph = data.graph
          // Build the prefix index in short slices while the worker solves
          // the sightlines. An early keystroke can still query the full index.
          stop = searchFor(graph).warm()
        } else if (graph && (data.layout || data.complete)) {
          if (data.layout) preparedLayouts.set(graph, data.layout)
          loaded.set(medium, graph)
          resolve(graph)
        } else reject(Error('Catalog preparation failed'))
      }
      worker.postMessage({medium, config, page: location.href})
    })
  } finally {
    worker.terminate()
    signal.removeEventListener('abort', abort)
    stop()
  }
}
