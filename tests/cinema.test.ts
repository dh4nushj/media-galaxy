import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { Constellations } from '../src/graph/constellations'
import { validateGraph } from '../src/graph/schema'
import { SearchIndex } from '../src/graph/search'

const data = JSON.parse(readFileSync('public/data/movies-curated.json', 'utf8'))
const graph = validateGraph(data, 'movies')
const receipts = JSON.parse(readFileSync('data/cinema/manifest.json', 'utf8')) as {batch: string, sources: string[]}[]

it('resolves all film and television seeds to distinct, dated identities', () => {
  const seeds = [
    ['Twin Peaks', 1990], ['Twin Peaks: Fire Walk with Me', 1992], ['Twin Peaks: The Return', 2017],
    ['Lost Highway', 1997], ['Dune', 2021], ['Dune: Part Two', 2024], ['Black Swan', 2010],
    ['The Elephant Man', 1980], ['Eraserhead', 1977], ['Whiplash', 2014], ['Chungking Express', 1994],
    ['Pulp Fiction', 1994], ['Blue Velvet', 1986], ['Mulholland Drive', 2001], ['Paris, Texas', 1984],
    ['Dead Poets Society', 1989], ['Good Will Hunting', 1997], ['Batman: Under the Red Hood', 2010],
    ['Batman: Mask of the Phantasm', 1993], ['The Batman', 2022], ['The Dark Knight', 2008],
    ['The Dark Knight Rises', 2012], ['Brokeback Mountain', 2005],
  ] as const
  for (const [title, year] of seeds) expect(graph.nodes.find(n => n.title === title)?.year).toBe(year)
  expect(graph.nodes.filter(n => n.film?.format !== 'Film')).toHaveLength(3)
  const groups = new Constellations(graph.nodes)
  expect(groups.director.get('mark frost')?.ids).toHaveLength(2)
  expect(groups.decade.get('1990s')?.ids.length).toBeGreaterThan(10)
  expect(groups.genre.get('mystery')?.ids.length).toBeGreaterThan(10)
  const french = graph.nodes.find(n => n.title === 'The 400 Blows')!
  expect(new SearchIndex(graph.nodes).match('Les Quatre Cents Coups')).toBe(french.id)
})

it('binds every judgment to a completed receipt and connects the full directed graph', () => {
  const sources = new Map(receipts.flatMap(r => r.sources.map(id => [id, r.batch] as const)))
  expect(sources.size).toBe(graph.nodes.length)
  const forward = new Map<string, string[]>(), reverse = new Map<string, string[]>()
  for (const n of graph.nodes) reverse.set(n.id, [])
  for (const n of graph.nodes) {
    const judgments = n.edges.flatMap(e => e.judgments!)
    expect(judgments.filter(j => j.category === 'atmosphere')).toHaveLength(3)
    expect(judgments.filter(j => j.category === 'discovery')).toHaveLength(2)
    expect(judgments.every(j => j.batch === sources.get(n.id))).toBe(true)
    forward.set(n.id, n.edges.map(e => e.to))
    n.edges.forEach(e => reverse.get(e.to)!.push(n.id))
  }
  for (const adjacency of [forward, reverse]) {
    const visited = new Set([graph.nodes[0].id])
    for (const id of visited) for (const neighbor of adjacency.get(id)!) visited.add(neighbor)
    expect(visited.size).toBe(graph.nodes.length)
  }
})

it('checks movie metadata and media isolation at the runtime boundary', () => {
  expect(() => validateGraph(data, 'music')).toThrow()
  const first = data.nodes[0]
  const invalid = { ...first, film: { ...first.film, credits: [''], runtime: -1 } }
  expect(() => validateGraph({ ...data, nodes: [invalid] }, 'movies')).toThrow('film metadata')
})

it('requires local opt-in and verifies the evidence on community links', () => {
  const local = structuredClone(data)
  local.source = 'local-cinema'
  local.provenance.dataset = 'Local movie catalog'
  local.provenance.license = 'Wikidata CC0; MovieTweetings MIT; original curation'
  const source = local.nodes[0]
  const to = graph.nodes.find(n => n.id !== source.id && !graph.nodes[0].edges.some(e => e.to === n.id))!.id
  const edge = { to, weight: .25, cosine: .75, shared: 20, source: 'MovieTweetings', kind: 'community' }
  source.edges.push(edge)
  source.edges.sort((a: { weight: number }, b: { weight: number }) => b.weight-a.weight)
  expect(() => validateGraph(local, 'movies')).toThrow()
  expect(validateGraph(local, 'movies', true).nodes[0].edges).toContainEqual(edge)
  edge.shared--
  expect(() => validateGraph(local, 'movies', true)).toThrow('community evidence')
  edge.shared = 100
  expect(() => validateGraph(local, 'movies', true)).toThrow('community evidence')
})

it('can select a specific remake by title and year', () => {
  const films = [1993, 2023].map(year => ({ ...graph.nodes[0], title: 'Paper Planet', year,
    id: String(year), film: { ...graph.nodes[0].film!, originalTitle: 'Planète papier' } }))
  const index = new SearchIndex(films)
  expect(index.candidates('Paper Planet').sort()).toEqual(['1993', '2023'])
  expect(index.match('Paper Planet 1993')).toBe('1993')
  expect(index.match('Planete papier 2023')).toBe('2023')
})
