import { expect, it } from 'vitest'
import { clearanceRadius, displayLayout, movieAnchors, separateCores } from '../src/render/separation'

it('separates coincident and mixed-size cores deterministically in three dimensions', () => {
  const nodes = Array.from({ length: 24 }, (_, i) => ({
    id: 'seed-' + i, position: [0, 0, 0],
  }))
  nodes.push({ id: 'distant', position: [50, 20, 100] })
  const sizes = nodes.map((_, i) => i % 3 ? 1.5 : 8)
  const positions = separateCores(nodes, sizes)
  expect(separateCores([...nodes].reverse(), [...sizes].reverse()).reverse()).toEqual(positions)
  expect(positions.at(-1)?.toArray()).toEqual([50, 20, 100])
  expect(nodes[0].position).toEqual([0, 0, 0])
  for (let i = 0; i < sizes.length; i++)
    for (let j = 0; j < i; j++)
      expect(positions[i].distanceTo(positions[j])).toBeGreaterThan(
        clearanceRadius(sizes[i]) + clearanceRadius(sizes[j]) - .001)
})

it('opens movie neighborhoods in three axes while retaining local directions', () => {
  const nodes = [-1, 1].flatMap((sign, group) => [-1, 1].map(side => ({
    id: group + ':' + side, group,
    position: [sign * 10 + side, sign * 20 + side, sign * 30 + side],
  })))
  const result = movieAnchors(nodes)
  expect(movieAnchors(nodes)).toEqual(result)
  for (let axis = 0; axis < 3; axis++) {
    expect(result[1].position[axis] - result[0].position[axis]).toBeGreaterThan(2)
    expect(result[2].position[axis]).toBeGreaterThan(result[1].position[axis])
  }
})

it('keeps display coordinates identical across anonymization and separate from catalog coordinates', () => {
  const nodes = Array.from({ length: 45 }, (_, i) => ({
    id: 'internal-' + i, group: i % 3, position: [i % 5, i % 7, i % 4],
  }))
  const input = structuredClone(nodes)
  const sizes = nodes.map((_, i) => 6 + i % 8)
  for (const cinema of [false, true]) {
    const local = displayLayout(nodes, sizes, sizes, cinema)
    const published = displayLayout(nodes.map((n, i) => ({ ...n, id: 'public-' + i })), sizes, sizes, cinema)
    expect(published).toEqual(local)
    expect(new Set(local.positions.map(p => p.toArray().join(','))).size).toBe(nodes.length)
  }
  expect(nodes).toEqual(input)
})
