import { MathUtils, Vector3 } from 'three'
import { musicOptics } from './projection'

export function musicCoreScale(diameter: number, depth: number) {
  const near = MathUtils.lerp(.48, 1, MathUtils.smoothstep(diameter, 1.5, 6))
  return MathUtils.lerp(near, musicOptics.overviewScale,
    MathUtils.smoothstep(depth, musicOptics.nearDepth, musicOptics.farDepth))
}

// The uncapped core at the near end of the 36–67 unit inspection range is a
// conservative world radius. Perspective and the screen cap only shrink it.
export function clearanceRadius(diameter: number) {
  return 1.5 * diameter * musicCoreScale(diameter, musicOptics.nearDepth) / 2
}

export function separateCores(nodes: readonly { id: string; position: readonly number[] }[], diameters: readonly number[]) {
  const points = nodes.map(n => new Vector3().fromArray(n.position))
  const anchors = points.map(p => p.clone())
  const radii = diameters.map(clearanceRadius)
  const order = nodes.map((_, i) => i)
  const delta = new Vector3()
  for (let pass = 0; pass < 96; pass++) {
    // A decaying tether favors short displacements. Finish with free collision
    // projections so returning toward an anchor cannot leave a residual overlap.
    const tether = .09 * Math.max(0, 1 - pass / 24)
    if (tether) points.forEach((p, i) => p.lerp(anchors[i], tether))
    // Sweep world-space intervals. Freeze their bounds for this pass; newly
    // created contacts enter the next sweep.
    const left = points.map((p, i) => p.x - radii[i])
    const right = points.map((p, i) => p.x + radii[i])
    order.sort((a, b) => left[a] - left[b] || (a === b ? 0 : nodes[a].id < nodes[b].id ? -1 : 1))
    let largest = 0
    for (let a = 0; a < order.length; a++) {
      const i = order[a]
      for (let b = a + 1; b < order.length && left[order[b]] < right[i]; b++) {
        const j = order[b]
        delta.subVectors(points[j], points[i])
        const target = radii[i] + radii[j]
        if (delta.lengthSq() >= target * target) continue
        const distance = delta.length()
        if (distance > 0) delta.divideScalar(distance)
        else {
          // Stable spherical direction for exactly coincident input centers.
          let hash = 2166136261
          for (const c of nodes[i].id + ':' + nodes[j].id)
            hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
          const z = (hash >>> 16) / 32768 - 1
          const angle = (hash & 65535) * Math.PI / 32768
          const radial = Math.sqrt(1 - z * z)
          delta.set(radial * Math.cos(angle), radial * Math.sin(angle), z)
        }
        const overlap = target - distance
        largest = Math.max(largest, overlap)
        points[i].addScaledVector(delta, -.5 * overlap)
        points[j].addScaledVector(delta, .5 * overlap)
      }
    }
    if (largest < .0001) break
  }
  return points
}

// Move genre neighborhoods apart and open their dense interiors without changing
// the relative directions of neighbors around each original genre centroid.
export function movieAnchors(nodes: readonly { id: string; group: number; position: readonly number[] }[]) {
  const groups = new Map<number, { center: Vector3; count: number }>()
  const origin = new Vector3()
  for (const n of nodes) {
    const group = groups.get(n.group) ?? { center: new Vector3(), count: 0 }
    const p = new Vector3().fromArray(n.position)
    group.center.add(p)
    group.count++
    groups.set(n.group, group)
    origin.add(p)
  }
  origin.divideScalar(nodes.length || 1)
  for (const group of groups.values()) group.center.divideScalar(group.count)
  return nodes.map(n => {
    const center = groups.get(n.group)!.center
    const offset = new Vector3().fromArray(n.position).sub(center)
    offset.multiplyScalar(1.9 + .65 / (1 + offset.length() / 35))
    offset.addScaledVector(center, 2.95).addScaledVector(origin, -2.95)
    // The original genre clouds also overlap around the galaxy center. A
    // smooth radial stretch gives the inner regions more room along all axes.
    offset.multiplyScalar(1 + .95 / (1 + offset.length() / 110))
    return { id: n.id, position: offset.toArray() }
  })
}
