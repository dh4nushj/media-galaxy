import { expect, it } from 'vitest'
import { validateGraph } from '../src/graph/schema'
import { shortestPath } from '../src/graph/path'
import { indexNodes } from '../src/graph/queries'

export const example = {
  version: 1,
  medium: 'music',
  source: 'apple-private',
  provenance: {
    dataset: 'Local Apple library',
    version: '1',
    license: 'Private preview',
    layout: 'test',
    mode: 'hybrid',
  },
  groups: [{ name: 'Genre unknown', color: '#ffffff' }],
  nodes: ['Invented North', 'Invented South', 'Invented East'].map(
    (title, i) => ({
      id: String(i),
      title,
      creator: 'Invented artist',
      group: 0,
      position: [i, 0, 0],
      year: null,
      popularity: null,
      album: 'Invented album',
      tags: [],
      search: title.toLowerCase(),
      edges:
        i === 0
          ? [
              {
                to: '1',
                weight: Math.exp(-0.3),
                distance: 0.3,
                kind: 'inferred',
                source: 'AcousticBrainz low-level descriptors v1',
              },
            ]
          : [],
    }),
  ),
}
it('keeps acoustic ranks directed and rejects unsupported or disguised links', () => {
  const graph = validateGraph(example, 'music')
  expect(shortestPath(indexNodes(graph), '0', '1')).toEqual(['0', '1'])
  expect(shortestPath(indexNodes(graph), '1', '0')).toBeNull()
  const copy = structuredClone(example)
  copy.provenance.mode = 'observed'
  expect(() => validateGraph(copy, 'music')).toThrow('acoustic evidence')
  copy.provenance.mode = 'hybrid'
  copy.nodes[0].edges[0].kind = 'observed'
  expect(() => validateGraph(copy, 'music')).toThrow('provenance')
})
