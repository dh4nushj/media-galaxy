import * as THREE from 'three'

// Only the old and new sets coexist during a crossfade, even when search retargets rapidly.
export class Connections extends THREE.Group {
  private active = this.makeLines()
  private retiring = this.makeLines()
  private points: readonly THREE.Vector3[] = []
  private started = 0
  private strength = 0
  private outgoing = 0

  constructor() {
    super()
    this.add(this.active, this.retiring)
  }
  private makeLines() {
    const lines = new THREE.LineSegments(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }))
    lines.frustumCulled = false
    return lines
  }
  set(points: THREE.Vector3[], color: string, opacity: number, colors: number[], instant: boolean) {
    const changed = points.length !== this.points.length || points.some((p, i) => p !== this.points[i])
    if (changed) {
      const previous = this.active
      this.active = this.retiring
      this.retiring = previous
      this.outgoing = this.points.length ? previous.material.opacity : 0
      this.active.geometry.dispose()
      this.active.geometry = new THREE.BufferGeometry()
      this.active.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.length * 3, 3))
      this.points = points
      this.started = performance.now()
    }
    this.strength = opacity
    const material = this.active.material
    material.color.set(color)
    material.vertexColors = colors.length > 0
    if (colors.length) this.active.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    else this.active.geometry.deleteAttribute('color')
    material.needsUpdate = true
    this.update(performance.now(), instant)
  }
  update(time: number, instant: boolean) {
    const elapsed = instant ? 800 : Math.max(0, time - this.started)
    this.retiring.material.opacity = this.outgoing * Math.max(0, 1 - elapsed / 190)
    this.retiring.visible = this.retiring.material.opacity > 0
    this.active.visible = this.points.length > 0
    this.active.material.opacity = this.strength * Math.min(1, elapsed / 230)
    if (!this.started) return false
    const position = this.active.geometry.getAttribute('position')
    for (let i = 0; i < this.points.length; i += 2) {
      const from = this.points[i], to = this.points[i + 1]
      const t = THREE.MathUtils.smoothstep(elapsed - Math.min(i / 2, 7) * 24, 0, 440)
      position.setXYZ(i, from.x, from.y, from.z)
      position.setXYZ(i + 1, from.x + t * (to.x - from.x), from.y + t * (to.y - from.y), from.z + t * (to.z - from.z))
    }
    if (position) position.needsUpdate = true
    if (elapsed >= 610) this.started = 0
    return !!this.started
  }
}
