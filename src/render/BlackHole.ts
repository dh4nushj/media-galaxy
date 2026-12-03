import * as THREE from 'three'
import { bendingTable, lensFragment, lensVertex, rayExtent } from './accretion'

export class BlackHole extends THREE.Group {
  private lateral = new THREE.Vector3()
  private anchor = new THREE.Vector3()
  private eye = new THREE.Vector3()
  private screen = new THREE.Vector3()
  readonly bounds = new THREE.Vector4()
  readonly lens = new THREE.Vector4()
  private clock = { value: 0 }
  private bending = bendingTable()
  constructor() {
    super()
    const forward = new THREE.Vector3(.854, -.391, .345).normalize()
    const right = forward.clone().cross(new THREE.Vector3(0, 1, 0)).normalize()
    const up = right.clone().cross(forward)
    this.lateral.copy(right)
    this.anchor.copy(forward).multiplyScalar(1260).addScaledVector(up, 330)
    const axis = right.clone().addScaledVector(up, .13).normalize()
    const normal = up.clone().addScaledVector(right, -.13).addScaledVector(forward, -.40).normalize()
    this.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, normal.clone().cross(axis), normal))
    const disk = new THREE.Mesh(new THREE.PlaneGeometry(2 * rayExtent, 2 * rayExtent),
      new THREE.ShaderMaterial({
        uniforms: { eye: { value: this.eye }, seconds: this.clock, bending: { value: this.bending } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
        vertexShader: lensVertex, fragmentShader: lensFragment,
      }))
    disk.renderOrder = -3
    this.add(disk)
  }
  dispose() { this.bending.dispose() }
  frame(aspect: number) {
    this.scale.setScalar(30 * Math.min(1, .43 + .48 * aspect))
    const landscape = THREE.MathUtils.smoothstep(aspect, .5, 1.4)
    const offset = THREE.MathUtils.lerp(273, 360, landscape) * Math.min(1.75, aspect)
    this.position.copy(this.anchor).addScaledVector(this.lateral, -offset)
  }
  update(camera: THREE.PerspectiveCamera, time: number) {
    this.worldToLocal(this.eye.copy(camera.position))
    this.clock.value = time * .001
    camera.updateMatrixWorld()
    this.getWorldPosition(this.screen).applyMatrix4(camera.matrixWorldInverse)
    const depth = -this.screen.z, radius = rayExtent * this.scale.x
    this.lens.set(this.screen.x, this.screen.y, this.screen.z, this.scale.x)
    this.screen.applyMatrix4(camera.projectionMatrix)
    if (depth <= radius || this.screen.z > 1) return false
    // Conservative projected sphere bounds, including off-axis perspective.
    const extent = radius / (depth - radius)
    const rx = extent * (camera.projectionMatrix.elements[0] + Math.abs(this.screen.x))
    const ry = extent * (camera.projectionMatrix.elements[5] + Math.abs(this.screen.y))
    this.bounds.set(
      (1 + this.screen.x - rx) / 2, (1 + this.screen.y - ry) / 2,
      (1 + this.screen.x + rx) / 2, (1 + this.screen.y + ry) / 2,
    )
    return this.bounds.x < 1 && this.bounds.y < 1 && this.bounds.z > 0 && this.bounds.w > 0
  }
}
