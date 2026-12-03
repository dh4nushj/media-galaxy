import { describe, it, expect } from 'vitest'
import music from '../public/data/music.json'
import { validateGraph } from '../src/graph/schema'
import { indexNodes } from '../src/graph/queries'
import { SearchIndex } from '../src/graph/search'
import { discover } from '../src/graph/discovery'
import { shortestPath } from '../src/graph/path'

const graph = validateGraph(music, 'music')
const search = new SearchIndex(graph.nodes)
describe('type-to-search confidence', () => {
  it.each(['sola', 'solar drift', 'solar drfit', 'solar drft', 'sólar dríft'])(
    'resolves %s',
    (q) => expect(search.match(q)).toBe('music-001'),
  )
  it('resolves an exact creator to the strongest representative', () =>
    expect(search.match('Helios Archive')).toBe('music-001'))
  it('offers multiple candidates for a shared title prefix', () =>
    expect(search.candidates('copper').length).toBeGreaterThan(1))
  it.each(['a', 'so', 'xxqqyy'])(
    'rejects incomplete or implausible %s',
    (q) => expect(search.match(q)).toBeNull(),
  )
})
describe('directed maximum-product path', () => {
  const nodes = indexNodes({
    ...graph,
    nodes: ['a', 'b', 'c', 'd'].map((id, i) => ({
      ...graph.nodes[i],
      id,
      edges:
        i === 0
          ? [
              { to: 'b', weight: 0.9 },
              { to: 'c', weight: 0.5 },
            ]
          : i === 1
            ? [
                { to: 'c', weight: 0.9 },
                { to: 'a', weight: 1 },
              ]
            : [],
    })),
  })
  it('prefers two stronger edges and preserves direction', () => {
    expect(shortestPath(nodes, 'a', 'c')).toEqual(['a', 'b', 'c'])
    expect(shortestPath(nodes, 'c', 'a')).toBeNull()
  })
  it('handles identical, unknown and disconnected endpoints', () => {
    expect(shortestPath(nodes, 'a', 'a')).toEqual(['a'])
    expect(shortestPath(nodes, 'a', 'd')).toBeNull()
    expect(shortestPath(nodes, 'a', 'unknown')).toBeNull()
  })
})

it('refines shared prefixes, indexes isolated imports, and ranks text above visual prominence', () => {
  const film = { ...graph.nodes[0].film!, originalTitle: 'La Frontière II' }
  const nodes = [
    { ...graph.nodes[0], id: 'first', title: 'The Frontier', edges: [], year: 1990, film },
    { ...graph.nodes[1], id: 'second', title: 'The Frontier: Civil Skies', edges: [], year: 2019, film: { ...film, originalTitle: undefined } },
  ]
  const search = new SearchIndex(nodes)
  expect(search.match('frontier')).toBe('first')
  for (const q of ['frontiercivilskies', 'frontier civil', 'front civ', 'frontier skies', 'civil skies', 'Frontier: Civil Skies 2019'])
    expect(search.match(q)).toBe('second')
  expect(search.match('la frontiere part 2')).toBe('first')
  expect(search.match('frontier civil skies 1994')).toBeNull()
  const added = { ...graph.nodes[1], id: 'import', title: 'Civil Skies', creator: 'New Voice', popularity: 0, edges: [] }
  const updated = new SearchIndex([...nodes, added])
  expect(updated.match('civil skies')).toBe('import')
  expect(updated.match('civíl skies new voice')).toBe('import')
})

it('ranks literal short and symbolic titles before punctuation-insensitive alternatives', () => {
  const titles = ['0', '$0', 'Up', '!', 'A/C']
  const index = new SearchIndex(titles.map((title, i) => ({
    ...graph.nodes[i], title, id: title, creator: 'Cameron Example',
  })))
  for (const q of ['$0', '$0 cameron', '0', 'Up', '!'])
    expect(index.match(q)).toBe(q.split(' ')[0])
  expect(index.match('ac')).toBe('A/C')
})

it('enumerates and refines franchise titles including article and internal-word aliases', () => {
  const titles = ['The Avengers', 'Avengers: Age of Tomorrow', 'Avengers: Infinity War',
    'Avengers: Endgame', 'Captain America One', 'Captain America Two']
  const index = new SearchIndex(titles.map((title, i) => ({ ...graph.nodes[i], title, id: title })))
  expect(index.candidates('avengers')).toHaveLength(4)
  expect(index.match('avengers')).toBe(titles[0])
  for (const [i, q] of ['avengers age', 'avengers infinity war', 'avengers endgame'].entries())
    expect(index.match(q)).toBe(titles[i + 1])
  expect(index.candidates('captain america')).toHaveLength(2)
})

it('prefers connected discoveries and exhausts small catalogs before repeating', () => {
  const [a, b] = graph.nodes
  const isolated = { ...graph.nodes[2], edges: [] }
  const nodes = [isolated, a, b]
  expect(discover(nodes, [], () => 0)).toBe(a.id)
  expect(discover(nodes, [a.id], () => 0)).toBe(b.id)
  expect(discover(nodes, [a.id, b.id], () => 0)).toBe(isolated.id)
  expect(discover([a], [a.id])).toBe(a.id)
  expect(discover([], [])).toBeUndefined()
})
