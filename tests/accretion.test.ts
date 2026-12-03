import { expect, it } from 'vitest'
import { bendingTable, rayExtent } from '../src/render/accretion'

it('distinguishes captured, near-critical, and escaping light paths', () => {
  const texture = bendingTable()
  const { data, width, height } = texture.image
  const inverseRadius = (impact: number, angle: number) =>
    data![Math.round((height-1)*angle/(2*Math.PI))*width + Math.round((width-1)*impact/rayExtent)]
  expect(inverseRadius(.5, 0)).toBe(0)
  expect(inverseRadius(.5, 2*Math.PI)).toBe(255)
  expect(inverseRadius(1, Math.PI)).toBeGreaterThan(200)
  expect(inverseRadius(4, Math.PI/2)).toBeGreaterThan(0)
  expect(inverseRadius(4, 2*Math.PI)).toBe(0)
  texture.dispose()
})
