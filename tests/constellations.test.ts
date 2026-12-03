import { expect, it } from 'vitest'
import music from '../public/data/music.json'
import { validateGraph } from '../src/graph/schema'
import { Constellations } from '../src/graph/constellations'
import { SearchIndex } from '../src/graph/search'

const base = validateGraph(music, 'music').nodes[0]
const nodes = ['One', 'Two', 'Three', 'Four'].map((id, i) => ({
  ...base,
  id,
  creator: i < 3 ? 'A.C/D-C' : 'Another credit',
  album: i === 2 ? 'Second' : 'First',
  title: i === 0 ? 'Can’t—Stop!' : id,
  edges: [],
}))
it('uses recording credits to disambiguate album names and never edits graph data', () => {
  const before = structuredClone(nodes)
  const groups = new Constellations(nodes)
  expect(groups.exact('acdc')?.ids).toEqual(['One', 'Two', 'Three'])
  expect(groups.exact('First')).toBeNull()
  expect(groups.forNode(nodes[0], 'album')?.ids).toEqual(['One', 'Two'])
  expect(nodes).toEqual(before)
})
it('finds punctuated titles and credits with omitted or substituted separators', () => {
  const search = new SearchIndex(nodes)
  for (const query of ['cantstop', 'cant stop', 'CAN’T.STOP'])
    expect(search.match(query)).toBe('One')
  expect(search.match('acdc')).toBeTruthy()
})
