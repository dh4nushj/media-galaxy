import { it, expect } from 'vitest'
import catalog from '../public/data/music-real.json'
import { validateGraph } from '../src/graph/schema'
import { indexNodes } from '../src/graph/queries'
import { SearchIndex } from '../src/graph/search'
import { shortestPath } from '../src/graph/path'

const graph = validateGraph(catalog, 'music')
const index = indexNodes(graph)
const search = new SearchIndex(graph.nodes)

it('resolves a recording ID and follows its observed comparison pairs', () => {
  const start = search.match('southbound')!
  expect(start).toBe('mtt-00cafff08da516e1e94ad8a5')
  const recording = index.get(start)!
  expect(recording.popularity).toBeNull()
  expect(recording.year).toBeNull()
  const middle = 'mtt-cec8531f8940af4725199f83'
  expect(recording.edges[0]).toEqual({
    to: middle,
    weight: 22 / 25,
    votes: 22,
    comparisons: 25,
  })
  const end = search.match('maaz zami')!
  expect(shortestPath(index, start, end)).toEqual([start, middle, end])
})

it('rejects altered evidence, missing reciprocal arcs and incorrect attribution', () => {
  const altered = structuredClone(catalog)
  altered.nodes[0].edges[0].comparisons += 1
  expect(() => validateGraph(altered, 'music')).toThrow('comparison evidence')
  const partial = structuredClone(catalog)
  partial.nodes[0].edges.pop()
  expect(() => validateGraph(partial, 'music')).toThrow('Asymmetric')
  expect(() => validateGraph({ ...catalog, provenance: {} }, 'music')).toThrow(
    'provenance',
  )
  expect(() =>
    validateGraph({ ...catalog, medium: 'movies' }, 'movies'),
  ).toThrow()
})
