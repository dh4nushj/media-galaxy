import detailURL from './convection.webp'
import * as T from 'three'
import file from './stellar-fields.webp'
import * as shader from './landmarkShaders'
import type { Universe } from './landmarkConfig'

const rad = T.MathUtils.degToRad
const objects = ['planets', 'binary', 'pulsar', 'remnant'] as const
type Id = (typeof objects)[number]
const colors = ['#ffe4a4', '#ae8464', '#4586bd', '#cf6941', '#edbd97', '#ffe5b1', '#56999f', '#7094c1']
const sizes = [19, 3.6, 6, 4.8, 11, 9, 7, 6]
const orbits = [0, 38, 59, 81, 110, 152, 191, 220]
const phase = [0, 0.12, 2.9, 4.8, 1.4, 3.38, 5.68, 2.1]
const unitY = new T.Vector3(0, 1, 0)
const color = (s: string) => new T.Color(s).convertLinearToSRGB()
function shell(layer: number) {
  const shape = new T.SphereGeometry(1, 112, 64)
  const p = shape.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const r =
      1 +
      0.12 * Math.sin(4 * x + 3 * z + layer) * Math.sin(5 * y - 3 * z) +
      0.043 * Math.cos(18 * z + 11 * y + layer) +
      0.021 * Math.sin(32 * x - 14 * y) +
      0.014 * Math.cos(42 * x + 27 * y + 19 * z + layer * 3)
    p.setXYZ(i, x * r * 1.12, y * r * 0.81, z * r)
  }
  shape.computeVertexNormals()
  return shape
}

export class Landmarks extends T.Group {
  private map = new T.TextureLoader().load(file, () => {
    this.loaded = true
    this.refresh?.()
  })
  private loaded = false
  private relief?: T.Texture
  private reliefReady = false
  private prepareDetail() {
    if (this.relief) return
    this.relief = new T.TextureLoader().load(detailURL, () => {
      this.reliefReady = true
      this.refresh?.()
    })
    this.relief.wrapS = T.RepeatWrapping
  }
  refresh?: () => void
  private sphere = new T.SphereGeometry(1, 64, 40)
  private small = new T.SphereGeometry(1, 16, 12)
  private plane = new T.PlaneGeometry(8, 8)
  private ring = new T.RingGeometry(1.22, 2.18, 128)
  private jet = new T.CylinderGeometry(1, 1, 2, 32)
  private volumes = [shell(0), shell(1), shell(2)]
  private frustum = new T.Frustum()
  private projection = new T.Matrix4()
  private bound = new T.Sphere()
  private near = new T.Vector3()
  private updates: Record<Id, ((time: number, high: boolean) => void)[]> = {
    planets: [],
    binary: [],
    pulsar: [],
    remnant: [],
  }
  readonly groups = {
    planets: new T.Group(),
    binary: new T.Group(),
    pulsar: new T.Group(),
    remnant: new T.Group(),
  }
  config: Universe
  constructor(config: Universe) {
    super()
    this.config = config
    this.map.wrapS = T.RepeatWrapping
    this.visible = false
    for (const id of objects) this.add(this.groups[id])
    this.buildPlanets()
    this.buildPair()
    this.buildPulsar()
    this.buildRemnant()
    this.configure(config)
  }
  radius(id: Id) {
    const c = this.config
    return (
      this.groups[id].scale.x *
      {
        planets: orbits[c.planets.count] * c.planets.spacing + 22,
        binary: 70 * c.binary.separation + 45,
        pulsar: 184 * c.pulsar.length,
        remnant: 204,
      }[id]
    )
  }
  configure(config: Universe) {
    this.config = config
    for (const id of objects) {
      const g = this.groups[id],
        c = config[id]
      g.position.setFromSphericalCoords(c.distance, rad(90 - c.elevation), rad(c.azimuth))
      g.rotation.set(id === 'planets' ? 0.47 : id === 'binary' ? 0.56 : 0, 0, rad(c.orientation), 'ZXY')
      g.scale.setScalar(5 * c.scale)
    }
  }
  private mesh(id: Id, geometry: T.BufferGeometry, fragment: string, kind = 0) {
    const additive = fragment !== shader.body && fragment !== shader.rings
    const halo = fragment === shader.halo
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: fragment === shader.body,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
      side: fragment === shader.body ? T.FrontSide : fragment === shader.beam ? T.BackSide : T.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        fields: { value: this.map },
        convection: { value: this.map },
        baked: { value: 0 },
        seed: { value: 0 },
        compactStar: { value: id === 'pulsar' ? 1 : 0 },
        clock: { value: 0 },
        tint: { value: color(colors[kind]) },
        second: { value: new T.Color() },
        kind: { value: kind },
        power: { value: 1 },
        glow: { value: 1 },
        detail: { value: 1 },
        density: { value: 1 },
        opacity: { value: 1 },
        atmosphere: { value: 1 },
        sun: { value: new T.Vector3() },
        axis: { value: new T.Vector3() },
      },
      vertexShader: halo ? shader.haloVertex : shader.vertex,
      fragmentShader: halo ? fragment : shader.header + fragment,
    })
    const mesh = new T.Mesh(geometry, material)
    mesh.renderOrder = additive ? -1 : fragment === shader.body ? -2 : -1.5
    this.groups[id].add(mesh)
    this.updates[id].push((t, high) => {
      const c = this.config[id],
        u = material.uniforms
      u.clock.value = t
      u.power.value = c.brightness
      u.glow.value = c.glow
      u.detail.value = high ? 1 : 0
      u.baked.value = high && this.reliefReady ? 1 : 0
      u.convection.value = u.baked.value ? this.relief : this.map
      if (fragment === shader.body) mesh.geometry = high ? this.sphere : this.small
    })
    return mesh
  }
  private star(id: Id, r: number, paint: () => string) {
    const disk = this.mesh(id, this.sphere, shader.body)
    const corona = this.mesh(id, this.plane, shader.halo)
    disk.material.uniforms.seed.value = r * 0.119
    disk.add(corona)
    disk.scale.setScalar(r)
    this.updates[id].push((t) => {
      disk.rotation.y = t * 0.067
      const tint = disk.material.uniforms.tint.value
      tint.set(paint()).convertLinearToSRGB()
      corona.material.uniforms.tint.value.copy(tint)
    })
    return disk
  }
  private buildPlanets() {
    this.star('planets', sizes[0], () => colors[0])
    const group = this.groups.planets
    for (let i = 1; i <= 7; i++) {
      const planet = this.mesh('planets', this.sphere, shader.body, i)
      const ring = i === 5 ? this.mesh('planets', this.ring, shader.rings) : null
      if (ring) ring.rotation.set(1.12, 0.18, -0.42, 'ZXY')
      const sky = i === 2 ? this.mesh('planets', this.sphere, shader.air) : null
      if (sky) planet.add(sky)
      this.updates.planets.push((t) => {
        const c = this.config.planets
        planet.visible = i <= c.count
        const angle = phase[i] + (t * c.orbit * 0.29) / Math.pow(i, 0.94)
        planet.position
          .set(Math.cos(angle), 0.079 * Math.sin(i + angle), Math.sin(angle))
          .multiplyScalar(orbits[i] * c.spacing)
        planet.scale.setScalar(sizes[i] * c.planetScale)
        planet.rotation.set(0.13 * i, t * (0.08 + 0.021 * i), 0.054 * i)
        const u = planet.material.uniforms
        u.sun.value.copy(planet.position).negate().applyQuaternion(group.quaternion)
        u.atmosphere.value = c.atmosphere
        if (sky) {
          sky.scale.setScalar(1.065)
          sky.material.uniforms.sun.value.copy(u.sun.value)
          sky.material.uniforms.atmosphere.value = c.atmosphere
        }
        if (ring) {
          planet.quaternion.copy(ring.quaternion)
          planet.rotateX(Math.PI / 2)
          planet.rotateY(t * 0.18)
          ring.visible = c.rings
          ring.position.copy(planet.position)
          ring.scale.copy(planet.scale)
          ring.material.uniforms.sun.value.copy(u.sun.value)
          u.axis.value
            .set(0, 0, c.rings ? 1 : 0)
            .applyQuaternion(ring.quaternion)
            .applyQuaternion(group.quaternion)
        }
      })
    }
  }
  private buildPair() {
    const warm = this.star('binary', 27, () => this.config.binary.warm)
    const cool = this.star('binary', 19, () => this.config.binary.cool)
    this.updates.binary.push((t) => {
      const c = this.config.binary,
        a = t * 0.19 * c.orbit + 0.6
      warm.position.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(46 * c.separation)
      cool.position.copy(warm.position).multiplyScalar(-1.5)
      cool.scale.setScalar(19 * c.ratio)
    })
  }
  // Sample magnetic dipole field lines r = L sin²(theta) in the beam's
  // local frame. All loops share one buffer, with sparser points in the wind.
  private dipole() {
    const lines: number[] = [],
      sparks: number[] = []
    const p = new T.Vector3()
    for (let i = 0; i < 34; i++) {
      const a = i * 2.39996,
        radius = 19 + (48 * ((i * 61) % 37)) / 37
      for (let j = 0; j <= 80; j++) {
        const theta = (Math.PI * j) / 80
        const r = radius * Math.sin(theta) ** 2
        if (j > 0) lines.push(p.x, p.y, p.z)
        p.setFromSphericalCoords(r, theta, a + 0.22 * Math.cos(theta))
        if (j > 0) lines.push(p.x, p.y, p.z)
        if ((j * 71 + i * 17) % 19 === 0) sparks.push(p.x, p.y, p.z)
      }
    }
    function buffer(data: number[]) {
      return new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(data, 3))
    }
    const style = { transparent: true, blending: T.AdditiveBlending, depthWrite: false, color: 0x629bef }
    const field = new T.LineSegments(buffer(lines), new T.LineBasicMaterial(style))
    const dust = new T.Points(
      buffer(sparks),
      new T.PointsMaterial({ ...style, size: 1.45, sizeAttenuation: false }),
    )
    field.renderOrder = dust.renderOrder = -1
    field.add(dust)
    this.groups.pulsar.add(field)
    return { field, dust }
  }
  private buildPulsar() {
    this.star('pulsar', 9, () => '#b0e3ff')
    const { field, dust } = this.dipole()
    const jet = this.mesh('pulsar', this.jet, shader.beam)
    const wind = this.mesh('pulsar', this.volumes[2], shader.wind)
    wind.scale.set(85, 46, 85)
    this.updates.pulsar.push((t, high) => {
      const c = this.config.pulsar
      wind.rotation.y = t * 0.05
      jet.scale.set(55 * c.width, 184 * c.length, 55 * c.width)
      jet.quaternion.setFromAxisAngle(unitY, t * c.rotation * 0.91)
      jet.rotateZ(rad(c.tilt))
      field.visible = high
      field.quaternion.copy(jet.quaternion)
      field.material.opacity = 0.066 * c.glow * c.brightness
      dust.material.opacity = 0.42 * c.glow * c.brightness
      dust.rotation.y = t * 0.26
      jet.material.uniforms.density.value = c.beam
    })
  }
  // Sparse ejecta follow the outer shock. Use a single cloud of unresolved
  // knots in the close LOD, leaving the shell shader to carry the larger structures.
  private ejecta() {
    const xyz: number[] = []
    const shell = this.volumes[0].attributes.position
    for (let i = 0; i < 680; i++) {
      const j = (i * 577) % shell.count
      const scale = 159 + 8 * Math.sin(i * 9.1)
      xyz.push(shell.getX(j) * scale, shell.getY(j) * scale, shell.getZ(j) * scale)
    }
    const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
    const m = new T.PointsMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      size: 1.25,
      sizeAttenuation: false,
    })
    const cloud = new T.Points(g, m)
    cloud.renderOrder = -1
    this.groups.remnant.add(cloud)
    this.updates.remnant.push((t, high) => {
      const c = this.config.remnant
      cloud.visible = high
      cloud.rotation.y = t * 0.003
      m.color.set(c.front)
      m.opacity = 0.31 * c.brightness * c.density
    })
  }
  private buildRemnant() {
    this.ejecta()
    this.volumes.forEach((geometry, i) => {
      const sheet = this.mesh('remnant', geometry, shader.shell, i)
      sheet.scale.setScalar(164 - i * 19)
      this.updates.remnant.push((t, high) => {
        const c = this.config.remnant,
          u = sheet.material.uniforms
        sheet.visible = i < 2 || high
        sheet.rotation.set(i * 0.45, i * 2 + t * 0.003, i * 0.73)
        u.tint.value.set(c.front).convertLinearToSRGB()
        u.second.value.set(c.dust).convertLinearToSRGB()
        u.density.value = c.density
        u.opacity.value = c.opacity
      })
    })
  }
  // Return the desired interval for quiet-sky refreshes. During navigation
  // the caller draws every frame. Offscreen objects cost one bounds test.
  update(camera: T.PerspectiveCamera, time: number, minimal: boolean) {
    if (!this.loaded || !this.config.visible) {
      this.visible = false
      return Infinity
    }
    this.visible = true
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    let interval = Infinity
    for (const id of objects) {
      const group = this.groups[id],
        c = this.config[id]
      const radius = this.radius(id)
      group.visible = c.visible && this.frustum.intersectsSphere(this.bound.set(group.position, radius))
      if (!group.visible) continue
      const close = this.near.subVectors(camera.position, group.position).length() < radius * 5
      const high = c.detail && !minimal && close
      if (high) this.prepareDetail()
      for (const animate of this.updates[id]) animate(time * 0.001 * c.speed, high)
      if (c.speed) interval = Math.min(interval, close || id === 'pulsar' ? 33 : 120)
    }
    return interval
  }
  dispose() {
    this.refresh = undefined
    this.traverse((m) => {
      if (m instanceof T.Mesh) m.material.dispose()
      if (m instanceof T.Points || m instanceof T.LineSegments) {
        m.material.dispose()
        m.geometry.dispose()
      }
    })
    for (const geometry of [this.sphere, this.small, this.plane, this.ring, this.jet, ...this.volumes])
      geometry.dispose()
    this.relief?.dispose()
    this.map.dispose()
  }
}
