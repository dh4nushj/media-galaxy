import { validateGraph, type Medium } from './schema'

export async function loadGraph(medium: Medium, signal: AbortSignal, page = new URL(location.href)) {
  const fixture =
    page.searchParams.get('catalog') === 'synthetic'
  const realMusic = medium === 'music' && !fixture
  const cinema = medium === 'movies' && !fixture
  const file = realMusic ? 'recordings' : cinema ? 'cinema' : medium
  const response = await fetch(new URL(`${import.meta.env.BASE_URL}data/${file}.json`, page), {
    signal,
  })
  if (!response.ok)
    throw new Error(`Catalog request failed (${response.status})`)
  const graph = validateGraph(await response.json(), medium)
  if (graph.source !== (realMusic ? 'curated-music' : cinema ? 'expanded-cinema' : 'synthetic'))
    throw new Error('Catalog source differs from the requested atlas')
  return graph
}
