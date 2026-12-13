import { expect, it, vi } from 'vitest'
import { Mesh, Vector3 } from 'three'
import { Connections } from '../src/render/Connections'

it('reveals directed segments, crossfades replacements and settles immediately with reduced motion', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
  try {
    const links = new Connections()
    const a = new Vector3(2, 0, 0), b = new Vector3(12, 0, 0)
    links.set([a,b], '#ffffff', .52, [], false)
    const active = links.children.find(o => o.visible) as Mesh
    const end = () => active.geometry.getAttribute('endPoint').getX(0)
    expect(end()).toBe(2)
    links.update(1220, false)
    expect(end()).toBeCloseTo(7)
    clock.mockReturnValue(1220)
    links.set([], '#ffffff', .52, [], false)
    expect(active.visible).toBe(true)
    links.update(1430, false)
    expect(active.visible).toBe(false)
    links.set([a,b], '#ffffff', .52, [], true)
    const instant = links.children.find(o => o.visible) as Mesh
    expect(instant.geometry.getAttribute('endPoint').getX(0)).toBe(12)
    expect(links.update(1500, true)).toBe(false)
  } finally { clock.mockRestore() }
})
