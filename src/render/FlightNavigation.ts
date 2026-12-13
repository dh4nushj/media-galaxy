import { Box3, MathUtils, PerspectiveCamera, Sphere, Vector3 } from 'three'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { orbitLimits, zoomRadius } from './projection'

const directions: Record<string, readonly [number,number,number]> = {
  ArrowUp: [0,0,-1], ArrowDown: [0,0,1], ArrowLeft: [-1,0,0], ArrowRight: [1,0,0],
  PageUp: [0,1,0], PageDown: [0,-1,0],
}

export class FlightNavigation {
  readonly bounds = new Sphere()
  skyReach = 0
  fitDistance = 1
  private points: readonly Vector3[] = []
  private readonly offset = new Vector3()
  private readonly keys = new Set<string>()
  private boost = false
  private heldTime = 0
  private pending = 0

  constructor(private camera: PerspectiveCamera, private controls: OrbitControls) {}

  measure(points: readonly Vector3[], sizes: readonly number[]) {
    this.points = points
    new Box3().setFromPoints([...points]).getCenter(this.bounds.center)
    this.bounds.radius = points.reduce((r,p,i)=>Math.max(r,p.distanceTo(this.bounds.center)+sizes[i]/2),1)
    this.updateLimits()
  }

  updateLimits() {
    const halfFov = MathUtils.degToRad(this.camera.fov/2)
    const field = Math.atan(Math.tan(halfFov)*Math.min(1,this.camera.aspect))
    this.fitDistance = 1.12*this.bounds.radius/Math.sin(field)
    this.controls.maxDistance = Math.max(orbitLimits.max,8*this.fitDistance)
    this.updateClipping()
  }

  updateClipping() {
    const distance = this.camera.position.distanceTo(this.bounds.center)
    // Preserve near precision through the stars. Include the parallax sky at every camera position.
    const near = Math.max(orbitLimits.near,(distance-1.5*this.bounds.radius)*.0001)
    const far = Math.max(orbitLimits.far, this.skyReach ? this.skyReach+this.camera.position.length() : 0, distance+2*this.bounds.radius, 1800+.1*this.camera.position.length())
    // Use headroom and hysteresis so ordinary motion rarely changes the projection.
    if (far>this.camera.far || this.camera.far>far*1.6 || near>this.camera.near*1.4 || near<this.camera.near*.8) {
      this.camera.near = near
      this.camera.far = far*1.25
      this.camera.updateProjectionMatrix()
    }
  }

  zoom(factor: number) {
    this.pending = MathUtils.clamp(this.pending+Math.log(factor),-3,3)
  }
  press(key: string, fast: boolean) {
    if (!Object.hasOwn(directions,key)) return false
    this.keys.add(key)
    this.boost = fast
    return true
  }
  release(key: string) {
    this.keys.delete(key)
    if (key==='Shift') this.boost=false
    if (!this.keys.size) this.heldTime=0
  }
  stop() {
    this.keys.clear()
    this.heldTime=0
    this.pending=0
    this.boost=false
  }
  get moving() { return !!this.pending || this.keys.size>0 }

  private travelScale() {
    let nearest = Infinity
    for (const p of this.points) nearest = Math.min(nearest,p.distanceToSquared(this.camera.position))
    return MathUtils.clamp(Math.sqrt(nearest)*.9,4,Math.max(12,this.bounds.radius*.8))
  }
  private translate(delta: Vector3) {
    this.camera.position.add(delta)
    this.controls.target.add(delta)
  }

  advance(dt: number, reduced: boolean) {
    if (this.pending) {
      const step = reduced || Math.abs(this.pending)<.001 ? this.pending : this.pending*(1-Math.exp(-18*dt))
      this.pending -= step
      const back = this.offset.copy(this.camera.position).sub(this.controls.target)
      const radius = Math.max(this.controls.minDistance,back.length())
      back.normalize()
      const pivot = Math.min(radius,MathUtils.clamp(this.bounds.radius*.04,8,36))
      const factor = Math.exp(step)
      const desired = radius*factor
      if (desired >= pivot) {
        this.camera.position.copy(this.controls.target).addScaledVector(back,zoomRadius(radius, factor, this.controls.maxDistance))
      } else {
        // Consume the dolly up to the near pivot, then carry eye and pivot through it together.
        this.camera.position.copy(this.controls.target).addScaledVector(back,pivot)
        const travel = Math.max(pivot,this.travelScale())*Math.log(desired/pivot)
        this.translate(back.multiplyScalar(travel))
      }
    }
    if (this.keys.size) {
      const move = this.offset.set(0,0,0)
      for (const key of this.keys) {
        const [x,y,z] = directions[key]
        move.x+=x; move.y+=y; move.z+=z
      }
      this.heldTime+=dt
      const speed = this.boost ? Math.max(this.travelScale()*3,this.bounds.radius*1.25) : this.travelScale()
      const ramp = reduced ? 1 : Math.min(1,.25+this.heldTime*5)
      this.translate(move.normalize().applyQuaternion(this.camera.quaternion).multiplyScalar(dt*speed*ramp))
    }
  }
}
