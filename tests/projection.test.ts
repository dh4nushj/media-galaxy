import { expect, it } from 'vitest'
import { orbitLimits, stellarDiameter, stellarSize, wheelFactor, zoomRadius } from '../src/render/projection'

it('reserves near-plane clearance and respects the current route framing limit', () => {
  expect(zoomRadius(5, 0.01, 800)).toBe(orbitLimits.min)
  expect(orbitLimits.min).toBeGreaterThan(orbitLimits.near)
  expect(zoomRadius(790, 2, 800)).toBe(800)
  expect(zoomRadius(850, 2, 1000)).toBe(1000)
})
it('normalizes wheel units and keeps small trackpad deltas reversible', () => {
  expect(wheelFactor(2, 1, 800, false)).toBe(wheelFactor(32, 0, 800, false))
  expect(wheelFactor(1, 2, 800, false)).toBe(wheelFactor(800, 0, 800, false))
  const near = zoomRadius(4, wheelFactor(-1, 0, 800, true), 800)
  expect(near).toBeGreaterThan(3.9)
  expect(zoomRadius(near, wheelFactor(1, 0, 800, true), 800)).toBeCloseTo(4)
  expect(wheelFactor(-10000, 0, 800, false)).toBeGreaterThan(0.6)
})

it('gives stable recording IDs continuous diameters with a sparse upper tail', () => {
  const ids = Array.from({ length: 2000 }, (_, i) => `recording-${i}`)
  const sizes = ids.map(id => stellarDiameter(id, null))
  expect(ids.reverse().map(id => stellarDiameter(id, null)).reverse()).toEqual(sizes)
  expect(new Set(sizes).size).toBe(2000)
  const sorted = sizes.slice().sort((a, b) => a - b)
  expect(sorted[1999] / sorted[0]).toBeCloseTo(4, 1)
  expect(sorted[1900]).toBeGreaterThan(sorted[1000] * 1.8)
  expect(sorted[1900]).toBeLessThan(stellarSize.max * .9)
  expect(stellarDiameter('quiet', 0)).toBe(stellarSize.min)
  expect(stellarDiameter('bright', 1)).toBeCloseTo(stellarSize.max)
})

it('keeps giant music stars rare while expanding the full size range', () => {
  const sizes = Array.from({ length: 2000 }, (_, i) =>
    stellarDiameter(`recording-${i}`, null, true)).sort((a, b) => a - b)
  expect(sizes[0]).toBeCloseTo(1.48, 1)
  expect(sizes[1000]).toBeGreaterThan(2.5)
  expect(sizes[1000]).toBeLessThan(3)
  expect(sizes[1900]).toBeLessThan(7.8)
  expect(sizes[1999]).toBeGreaterThan(9)
})
