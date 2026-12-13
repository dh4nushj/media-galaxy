import { MathUtils, Vector3 } from 'three'
import { factoryVisuals, type VisualConfig } from './visualConfig'
import { coreResponse, musicOptics, resolvedDiameter } from './projection'

export function musicCoreScale(diameter: number, depth: number, nearGain = 1) {
  const near = MathUtils.lerp(.48, 1, MathUtils.smoothstep(diameter, 1.5, 6))
  return MathUtils.lerp(near * nearGain, musicOptics.overviewScale,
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
  const left = new Float64Array(points.length)
  const right = new Float64Array(points.length)
  const delta = new Vector3()
  for (let pass = 0; pass < 96; pass++) {
    // A decaying tether favors short displacements. Finish with free collision
    // projections so returning toward an anchor cannot leave a residual overlap.
    const tether = .09 * Math.max(0, 1 - pass / 24)
    if (tether) points.forEach((p, i) => p.lerp(anchors[i], tether))
    // Sweep world-space intervals. Freeze their bounds for this pass; newly
    // created contacts enter the next sweep.
    for (let i=0; i<points.length; i++) {
      left[i] = points[i].x-radii[i]
      right[i] = points[i].x+radii[i]
    }
    order.sort((a, b) => left[a] - left[b] || (a === b ? 0 : nodes[a].id < nodes[b].id ? -1 : 1))
    let largest = 0
    for (let a = 0; a < order.length; a++) {
      const i = order[a]
      for (let b = a + 1; b < order.length && left[order[b]] < right[i]; b++) {
        const j = order[b]
        const target = radii[i] + radii[j]
        // Most overlapping x intervals are far apart on the other axes.
        // Check current coordinates so the correction order stays identical.
        if (Math.abs(points[j].y - points[i].y) >= target ||
            Math.abs(points[j].z - points[i].z) >= target) continue
        delta.subVectors(points[j], points[i])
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

// This relaxation runs once in world space. The two reference distances give
// nearby lines of sight breathing room across desktop and narrow framing.
// Only tangent components move here; orbiting still reveals the original depth.
function separateSightlines(points: Vector3[], sizes: readonly number[], optics: readonly number[],
  home: number, focalPixels: number, response: typeof coreResponse.music, back: Vector3) {
  const right = new Vector3(back.z, 0, -back.x).normalize()
  const up = new Vector3().crossVectors(back, right)
  const discs = points.map((p, i) => {
    const depth = Math.max(home * .18, home - p.dot(back))
    const projection = focalPixels / depth
    const px = sizes[i] * musicCoreScale(optics[i], depth, response.nearGain) * projection
    const radius = .56 * resolvedDiameter(Math.min(musicOptics.maxPixels, px), response.lift)
    const x = p.dot(right) * projection, y = p.dot(up) * projection
    return { x, y, startX: x, startY: y, radius, projection, i }
  })
  // Re-sort each pass because the tangent corrections move the left bounds.
  for (let pass = 0; pass < 18; pass++) {
    discs.sort((a, b) => (a.x-a.radius) - (b.x-b.radius) || a.i-b.i)
    for (let a = 0; a < discs.length; a++) {
      const u = discs[a]
      for (let b = a + 1; b < discs.length; b++) {
        const v = discs[b], clearance = u.radius + v.radius
        const dx = v.x-u.x, dy = v.y-u.y
        if (dx > clearance + 2) break
        if (Math.abs(dy) >= clearance || Math.abs(dx) >= clearance) continue
        const distance = Math.hypot(dx, dy)
        if (distance >= clearance) continue
        const push = (clearance-distance) * .43
        const x = push * (distance ? dx/distance : 1), y = distance ? push*dy/distance : 0
        u.x -= x; u.y -= y
        v.x += x; v.y += y
      }
    }
  }
  for (const d of discs) {
    points[d.i].addScaledVector(right, (d.x-d.startX) / d.projection)
      .addScaledVector(up, (d.y-d.startY) / d.projection)
  }
}

export function displayLayout(nodes: readonly { id: string; group: number; position: readonly number[] }[],
  sizes: readonly number[], optics: readonly number[], cinema: boolean,
  visual: VisualConfig = factoryVisuals[cinema ? 'movies' : 'music']) {
  const original = coreResponse[cinema ? 'cinema' : 'music']
  const response = { ...original, lift: original.lift * visual.distantLift }
  const anchors = cinema ? movieAnchors(nodes) : nodes
  const distances = cinema ? anchors.map(n => Math.hypot(...n.position)).sort((a,b) => a-b) : []
  const framingRadius = distances[Math.floor(.87*distances.length)] ?? 0
  const back = new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(67), MathUtils.degToRad(-112))
  // Use canonical catalog order so private IDs and anonymized release IDs give the same layout.
  let state = visual.seed
  const noise = () => {
    state = (Math.imul(state,1664525) + 1013904223) >>> 0
    return state / 2147483648 - 1
  }
  const jitter = visual.seed ? visual.strength : 0
  const centers = new Map<number, { sum: Vector3; count: number; drift: Vector3 }>()
  for (let i=0; i<nodes.length; i++) {
    const group = nodes[i].group
    let entry = centers.get(group)
    if (!entry) {
      entry = {sum:new Vector3(), count:0, drift:new Vector3(noise(),noise(),noise())}
      centers.set(group,entry)
    }
    entry.sum.add(new Vector3().fromArray(anchors[i].position))
    entry.count++
  }
  for (const entry of centers.values()) entry.sum.divideScalar(entry.count)
  const expanded = anchors.map((n, i) => {
    const p = new Vector3().fromArray(n.position)
    const group = centers.get(nodes[i].group)!
    const offset = p.clone().sub(group.sum)
    p.addScaledVector(group.sum, visual.separation-1)
    p.addScaledVector(offset, 1/visual.density-1)
    if (jitter) {
      p.addScaledVector(group.drift, jitter * (cinema ? 10 : 3))
      p.addScaledVector(new Vector3(noise(),noise(),noise()), jitter*(sizes[i]*.45 + offset.length()*.07))
    }
    const depth = p.dot(back)
    p.multiplyScalar(cinema ? 1.49 : 1.48)
    p.addScaledVector(back, depth * (cinema ? -.17 : -.54))
    p.addScaledVector(back, p.dot(back)*(visual.depth-1))
    p.multiplyScalar(visual.spacing)
    // The distributable catalog retains record order across ID anonymization.
    return { id: String(i), position: p.toArray() }
  })
  const positions = separateCores(expanded, sizes)
  const halfField = MathUtils.degToRad(22)
  const home = Math.max(156, .95 * framingRadius / Math.sin(halfField))
  const portraitHome = Math.max(252, .95 * framingRadius / Math.sin(Math.atan(.62 * Math.tan(halfField))))
  const side = new Vector3(back.z, back.y, -back.x)
  separateSightlines(positions, sizes, optics, home, 900/(2*Math.tan(halfField)), response, side)
  separateSightlines(positions, sizes, optics, portraitHome, 844/(2*Math.tan(halfField)), response, back)
  separateSightlines(positions, sizes, optics, home, 900/(2*Math.tan(halfField)), response, back)
  return { positions, framingRadius }
}
