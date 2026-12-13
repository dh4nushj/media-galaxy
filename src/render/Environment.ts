import * as THREE from 'three'
import { GalacticBand } from './GalacticBand'
import artwork from './environment.png'

export type Quality = 'minimal' | 'balanced' | 'cinematic'
const tau = Math.PI * 2
const projection = 'projectionMatrix * modelViewMatrix'
function material(vertexShader: string, fragmentShader: string, uniforms: THREE.ShaderMaterialParameters['uniforms']) {
  return new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, forceSinglePass: true,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
}
function geometry(positions: number[], phases: number[]) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1))
  return geo
}
function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Offsets in the tangent plane of the opening view. Other longitudes become
// visible as the camera orbits. All coordinates belong to the distant sky.
function frame(longitude: number, latitude: number) {
  const angle = 68 * Math.PI / 180 + longitude
  const elevation = -23 * Math.PI / 180 + latitude
  const normal = new THREE.Vector3(Math.sin(angle) * Math.cos(elevation), Math.sin(elevation), Math.cos(angle) * Math.cos(elevation))
  const right = normal.clone().cross(new THREE.Vector3(0, 1, 0)).normalize()
  return { normal, right, up: right.clone().cross(normal) }
}

function constellationMap() {
  const rng = seeded(719)
  const dots: number[] = [], lines: number[] = [], phases: number[] = [], linePhases: number[] = []
  for (let i = 0; i < 32; i++) {
    const { normal, right, up } = frame(i === 0 ? -.31 : i * 2.4, i === 0 ? .25 : Math.asin(2 * rng() - 1))
    const center = normal.multiplyScalar(1090)
    const phase = rng() * tau
    const nodes: THREE.Vector3[] = []
    const count = 4 + Math.floor(rng() * 4)
    const slope = rng() - .5
    for (let j = 0; j < count; j++) {
      const x = (j - count / 2) * (18 + rng() * 12)
      const star = center.clone().addScaledVector(right, x).addScaledVector(up, x * slope + (rng() - .5) * 60)
      dots.push(star.x, star.y, star.z); phases.push(phase)
      if (j) {
        const parent = nodes[j > 2 && rng() < .3 ? j - 2 : j - 1]
        lines.push(parent.x, parent.y, parent.z, star.x, star.y, star.z)
        linePhases.push(phase, phase)
      }
      nodes.push(star)
    }
  }
  return {dots, phases, lines, linePhases}
}
export const skyPatterns = constellationMap()

function constellationLines(seconds: {value: number}) {
  const vertex = `attribute float phase; uniform float seconds; varying float fade;
    void main(){fade=.62+.32*sin(phase+seconds*(.095+.012*phase));
    gl_Position=${projection}*vec4(position,1.);}`
  const lines = new THREE.LineSegments(geometry(skyPatterns.lines, skyPatterns.linePhases), material(vertex,
    'varying float fade; void main(){gl_FragColor=vec4(.30,.39,.53,fade*.32);}', {seconds}))
  lines.renderOrder = -6
  return lines
}

function landmarks(seconds: {value: number}, texture: THREE.Texture) {
  const quad = new THREE.PlaneGeometry(2, 2)
  const geo = new THREE.InstancedBufferGeometry()
  geo.setIndex(quad.index)
  geo.setAttribute('position', quad.attributes.position)
  const centers: number[] = [], axes: number[] = [], heights: number[] = [], tiles: number[] = []
  for (let i = 0; i < 16; i++) {
    const cloud = i % 2 === 0
    const {normal, right, up} = frame(i === 0 ? -.34 : i === 1 ? -.38 : i * 2.37, i === 0 ? -.04 : i === 1 ? .17 : .52 * Math.sin(i * 4.1))
    const tilt = .34 + i * .93
    const width = cloud ? 355 + 50 * Math.sin(i) : 65 + 14 * Math.sin(i)
    const axis = right.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(up, Math.sin(tilt))
    axes.push(...axis.toArray().map(x => x * width))
    heights.push(...axis.cross(normal).multiplyScalar(width * (cloud ? .68 : .37 + .31 * Math.abs(Math.sin(i)))).toArray())
    centers.push(...normal.multiplyScalar(1240).toArray())
    tiles.push((Math.floor(i / 2) % 3) + (cloud ? 3 : 0))
  }
  for (const [name, values, size] of [['center', centers, 3], ['across', axes, 3], ['high', heights, 3], ['tile', tiles, 1]] as const)
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), size))
  const mesh = new THREE.Mesh(geo, material(`attribute vec3 center,across,high;attribute float tile;
    varying vec2 coord; varying float sprite;
    void main(){coord=position.xy;sprite=tile;
    gl_Position=${projection}*vec4(center+across*position.x+high*position.y,1.);}`,
    `uniform sampler2D atlas;uniform float seconds;varying vec2 coord;varying float sprite;
    void main(){float id=floor(sprite+.5);vec2 p=coord;if(id<3.){float a=seconds*.004*(1.+id*.16);
      p=mat2(cos(a),-sin(a),sin(a),cos(a))*p;}
    vec2 uv=(clamp(p*.5+.5,.001,.999)+vec2(mod(id,3.),floor(id/3.)))/vec2(3.,2.);
    vec3 rgb=texture2D(atlas,uv).rgb;
    gl_FragColor=vec4(rgb,id<3.?.78:.59);}`, {seconds, atlas:{value:texture}}))
  mesh.frustumCulled = false
  mesh.renderOrder = -8
  return mesh
}

function dust(seconds: {value: number}, compact: boolean) {
  const rng = seeded(5671), pos: number[] = [], phases: number[] = []
  for (let i=0; i<(compact ? 190 : 360); i++) {
    const {normal} = frame(rng()*tau, Math.asin(rng()*2-1))
    pos.push(...normal.multiplyScalar(130 + rng()*650).toArray())
    phases.push(rng()*tau)
  }
  const points = new THREE.Points(geometry(pos,phases), material(`attribute float phase; uniform float seconds;
    varying float light;void main(){vec3 p=position+vec3(sin(seconds*.045+phase),cos(seconds*.032+phase),sin(phase+seconds*.023))*5.;
    vec4 view=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*view;
    gl_PointSize=clamp(1.+100./max(30.,-view.z),1.,2.5);
    light=smoothstep(70.,220.,-view.z)*(.12+.065*sin(phase));}`,
    'varying float light;void main(){gl_FragColor=vec4(.58,.52,.51,light*(1.-smoothstep(.1,.52,length(gl_PointCoord-.5))));}', {seconds}))
  points.renderOrder = -4
  return points
}

function release(group: THREE.Object3D) {
  group.traverse(obj => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose()
      obj.material.dispose()
    }
  })
  group.removeFromParent()
}

export class Environment extends THREE.Group {
  constructor(private manager?: THREE.LoadingManager) { super() }
  readonly seconds = {value: 0}
  readonly twinkle = {value: 0}
  quality: Quality = 'minimal'
  private band?: GalacticBand
  private patterns?: THREE.LineSegments
  private deep?: THREE.Group
  private atlas?: THREE.Texture
  private meteor?: THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial>
  private random = seeded(Math.floor(Math.random()*0xffffffff))
  private nextMeteor = 5 + this.random()*16
  private start = new THREE.Vector3()
  private peak = 0
  private birth = -100
  private duration = 1
  private direction = new THREE.Vector3()
  private lastTick = 0
  private elapsed = 0
  setBandBrightness(value: number) {
    if (this.band) this.band.material.uniforms.exposure.value = (this.quality === 'cinematic' ? 1 : .72) * value
  }
  setQuality(value: Quality, compact: boolean, refresh: () => void) {
    if (this.quality === value) return
    this.quality = value
    this.twinkle.value = value === 'minimal' ? 0 : 1
    if (value !== 'minimal' && !this.patterns) {
      this.band = new GalacticBand(() => { if (this.band) refresh() },this.manager)
      this.add(this.band)
      this.patterns = constellationLines(this.seconds)
      this.meteor = new THREE.Mesh(new THREE.PlaneGeometry(1,1), material(
        'varying vec2 coord;void main(){coord=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        `uniform float light;varying vec2 coord;void main(){float x=coord.x;
        float y=(coord.y-.5)/(.25+.75*x);float core=exp(-160.*y*y);
        float trail=pow(x,2.4)*(1.-smoothstep(.94,1.,x));
        gl_FragColor=vec4(.74,.84,1.,light*trail*(core+.25*exp(-18.*y*y)));}`, {light:{value:0}}))
      this.meteor.visible = false
      this.meteor.renderOrder = -4
      this.add(this.patterns, this.meteor)
    } else if (value === 'minimal' && this.patterns && this.meteor) {
      this.band?.dispose(); this.band = undefined
      release(this.patterns); release(this.meteor)
      this.patterns = undefined; this.meteor = undefined
    }
    if (this.band) this.band.material.uniforms.exposure.value = value === 'cinematic' ? 1.0 : .72
    if (value === 'cinematic' && !this.deep) {
      this.atlas = new THREE.TextureLoader(this.manager).load(artwork, loaded => { if (this.atlas === loaded) refresh() })
      this.deep = new THREE.Group().add(landmarks(this.seconds, this.atlas), dust(this.seconds, compact))
      this.add(this.deep)
    } else if (value !== 'cinematic' && this.deep) {
      release(this.deep); this.deep = undefined
      this.atlas?.dispose(); this.atlas = undefined
    }
  }
  pauseClock() { this.lastTick = 0 }
  get streaking() { return !!this.meteor?.visible }
  update(now: number, frozen: boolean, camera: THREE.PerspectiveCamera) {
    if (this.lastTick && !frozen) this.elapsed += Math.max(0,Math.min(1,(now-this.lastTick)/1000))
    this.lastTick = now
    this.seconds.value = frozen ? 0 : this.elapsed
    if (!this.meteor) return
    const t = this.elapsed
    if (!frozen && t >= this.nextMeteor) {
      this.birth = t
      this.duration = .85 + this.random()*.85
      this.nextMeteor = t + 23 + this.random()*37
      const side = this.random() < .5 ? -1 : 1
      const angle = (side < 0 ? 0 : Math.PI) + (this.random()-.5)*.9
      // Confine the event to a distant upper-sky lane at its birth.
      const depth = 980, half = depth * Math.tan(camera.fov*Math.PI/360)
      this.meteor.position.set(side*(.28+.40*this.random())*half*camera.aspect,(.30+.46*this.random())*half,-depth)
        .applyQuaternion(camera.quaternion).addScaledVector(camera.position,.1)
      this.meteor.quaternion.copy(camera.quaternion)
      this.meteor.rotateZ(angle)
      this.direction.set(1,0,0).applyQuaternion(this.meteor.quaternion)
      this.meteor.scale.set(46+32*this.random(),4.5+2*this.random(),1)
      this.start.copy(this.meteor.position)
      this.peak = .68+.31*this.random()
    }
    const progress = (t-this.birth)/this.duration
    this.meteor.visible = !frozen && progress >= 0 && progress < 1
    if (this.meteor.visible) {
      this.meteor.position.copy(this.start).addScaledVector(this.direction,progress*175)
      this.meteor.material.uniforms.light.value = this.peak * Math.sin(progress*Math.PI)**.7
    }
  }
  dispose() { this.setQuality('minimal',false,()=>{}); this.removeFromParent() }
}
