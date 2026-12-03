import { describe, expect, it } from 'vitest'
import music from '../public/data/music.json'
import movies from '../public/data/movies.json'
import { validateGraph } from '../src/graph/schema'
import { indexNodes, lookup, neighbors } from '../src/graph/queries'

describe('graph contract', () => {
  it.each([
    ['music', music],
    ['movies', movies],
  ] as const)('validates the tracked %s fixture', (medium, value) => {
    const graph = validateGraph(value, medium)
    expect(graph.nodes).toHaveLength(126)
    expect(graph.nodes.every((n) => n.edges.length === 5)).toBe(true)
  })
  it('accepts an empty catalog', () => {
    expect(validateGraph({ ...music, nodes: [] }, 'music').nodes).toEqual([])
  })
  it.each([
    [
      'duplicate ID',
      (g: typeof music) => {
        g.nodes[1].id = g.nodes[0].id
      },
    ],
    [
      'invalid position',
      (g: typeof music) => {
        g.nodes[0].position[0] = NaN
      },
    ],
    [
      'missing target',
      (g: typeof music) => {
        g.nodes[0].edges[0].to = 'missing'
      },
    ],
    [
      'self edge',
      (g: typeof music) => {
        g.nodes[0].edges[0].to = g.nodes[0].id
      },
    ],
    [
      'unordered weights',
      (g: typeof music) => {
        g.nodes[0].edges[1].weight = 1
      },
    ],
    [
      'zero weight',
      (g: typeof music) => {
        g.nodes[0].edges[0].weight = 0
      },
    ],
    [
      'duplicate target',
      (g: typeof music) => {
        g.nodes[0].edges[1].to = g.nodes[0].edges[0].to
      },
    ],
    [
      'invalid group',
      (g: typeof music) => {
        g.nodes[0].group = -1
      },
    ],
  ] as const)('rejects %s', (_, change) => {
    const fixture = structuredClone(music)
    change(fixture)
    expect(() => validateGraph(fixture, 'music')).toThrow()
  })
  it('validates normalized popularity and opens older version-one nodes', () => {
    const legacy = music.nodes.map((n) =>
      Object.fromEntries(Object.entries(n).filter(([k]) => k !== 'popularity')),
    )
    expect(
      validateGraph({ ...music, nodes: legacy }, 'music').nodes[0].popularity,
    ).toBe(0.1)
    const invalid = structuredClone(music)
    invalid.nodes[0].popularity = 1.01
    expect(() => validateGraph(invalid, 'music')).toThrow()
  })
  it('checks medium and version', () => {
    expect(() => validateGraph(music, 'movies')).toThrow()
    expect(() => validateGraph({ ...music, version: 2 }, 'music')).toThrow()
  })
})

describe('graph queries', () => {
  const graph = validateGraph(music, 'music')
  it('resolves ranked directional neighbors with their weights', () => {
    const center = graph.nodes[0]
    const ranked = neighbors(center, indexNodes(graph))
    expect(ranked.map(({ node, weight }) => ({ to: node.id, weight }))).toEqual(
      center.edges,
    )
    expect(ranked.map((n) => n.weight)).toEqual(
      ranked.map((n) => n.weight).sort((a, b) => b - a),
    )
  })
  it('matches case-insensitive title and creator terms in any order', () => {
    expect(lookup(graph, '  ARCHIVE  drift ').map((n) => n.id)).toEqual([
      'music-001',
    ])
    expect(lookup(graph, 'missingxyz')).toEqual([])
    expect(lookup(graph, '')).toHaveLength(graph.nodes.length)
  })
})
