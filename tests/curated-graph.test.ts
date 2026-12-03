import { expect, it } from 'vitest'
import { validateGraph } from '../src/graph/schema'
import { indexNodes } from '../src/graph/queries'
import { shortestPath } from '../src/graph/path'
import { inventedCuratedAtlas } from './curated-fixture'

it('preserves overlapping objectives, one directed hop, and searchable pending nodes', () => {
  const graph = validateGraph(inventedCuratedAtlas(), 'music')
  const [a,b,pending] = graph.nodes
  const nodes = indexNodes(graph)
  expect(a.edges).toHaveLength(1)
  expect(a.edges[0].judgments?.map(j => j.category)).toEqual(['atmosphere', 'discovery'])
  expect(shortestPath(nodes, a.id, b.id)).toEqual([a.id, b.id])
  expect(shortestPath(nodes, b.id, a.id)).toBeNull()
  expect(nodes.has(pending.id)).toBe(true)
  expect(pending.curated).toBe(false)
})

it('rejects malformed private edges, ranks, identities, unsupported claims and coverage', () => {
  for (const mutate of [
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].edges[0].judgments[0].rank = 2 },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].edges[0].judgments[1].category = 'atmosphere' },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].edges[0].judgments[0].batch = 'unknown' },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].edges[0].judgments[0].explanation = 'Listeners voted for this.' },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { Object.assign(c.nodes[0].edges[0], { votes: 1 }) },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].edges[0].weight = 1 },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].id = 'bad-id' },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].edges[0].to = c.nodes[0].id },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.nodes[0].curated = false },
    (c: ReturnType<typeof inventedCuratedAtlas>) => { c.provenance.completed++ },
  ]) {
    const catalog = inventedCuratedAtlas()
    mutate(catalog)
    expect(() => validateGraph(catalog, 'music')).toThrow()
  }
})
