import { loadGraph } from '../graph/load'
import { openingLayout } from '../render/openingLayout'

self.onmessage = async ({data: {medium, page, config}}) => {
  try {
    const graph = await loadGraph(medium, new AbortController().signal, new URL(page))
    self.postMessage({graph})
    if (graph.provenance?.mode !== 'curated') {
      self.postMessage({complete:true})
      return
    }
    const layout = openingLayout(graph, config)
    self.postMessage({layout}, {transfer:[layout.centers.buffer]})
  } catch {
    self.postMessage({failed:true})
  }
}
