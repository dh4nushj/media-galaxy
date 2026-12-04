import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { validateGraph } from '../src/graph/schema'

it.each([
  ['music', 'recordings', 'curated-music', 1307, 5993],
  ['movies', 'cinema', 'expanded-cinema', 4000, 12002],
] as const)('validates the production %s graph and its directed links', (medium, file, source, nodes, edges) => {
  const data = JSON.parse(readFileSync(`public/data/${file}.json`, 'utf8'))
  const graph = validateGraph(data, medium)
  expect(graph.source).toBe(source)
  expect(graph.nodes).toHaveLength(nodes)
  expect(graph.nodes.reduce((count, n) => count + n.edges.length, 0)).toBe(edges)
  for (const n of data.nodes) {
    if (medium === 'music' && !/^recording-\d{4}$/.test(n.id)) throw new Error('Unexpected public recording ID')
    if ('isrc' in n || 'thumbnail' in (n.film ?? {})) throw new Error('Private recording or image data')
    for (const e of n.edges) {
      for (const judgment of e.judgments ?? []) {
        if ('batch' in judgment || 'model' in judgment) throw new Error('Internal curation metadata')
      }
    }
  }
})
