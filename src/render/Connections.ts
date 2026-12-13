import * as THREE from 'three'

// Only the old and new sets coexist during a crossfade, even when search retargets rapidly.
export class Connections extends THREE.Group {
  private viewport = new THREE.Vector3(1,1,1)
  setViewport(width: number, height: number, ratio: number) {
    this.viewport.set(width,height,ratio)
  }
  private cold = true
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
    // Expand each directed segment in framebuffer pixels. Multiplying
    // the perpendicular distance by w cancels perspective interpolation.
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([0,-1,0,1,-1,0,1,1,0,0,1,0],3))
    geometry.setIndex([0,1,2,0,2,3])
    // compile() links the program, but Three checks driver logs and binds
    // attributes only on first use. Submit zero instances on the opening
    // frame so a selection never pays this synchronous cost.
    geometry.instanceCount = 0
    for (const name of ['startPoint','endPoint','tint'])
      geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(3),3))
    const lines = new THREE.Mesh(geometry,new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,
      uniforms:{viewport:{value:this.viewport}, alpha:{value:0}},
      vertexShader:`
        attribute vec3 startPoint, endPoint, tint;
        uniform vec3 viewport;
        varying vec3 ink;
        varying float across;
        void main(){
          vec4 a=projectionMatrix*modelViewMatrix*vec4(startPoint,1.);
          vec4 b=projectionMatrix*modelViewMatrix*vec4(endPoint,1.);
          float da=a.z+a.w, db=b.z+b.w;
          if(max(da,db)<=0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
          if(da<0.) a=mix(a,b,da/(da-db));
          if(db<0.) b=mix(b,a,db/(db-da));
          vec2 delta=(b.xy/b.w-a.xy/a.w)*viewport.xy;
          vec2 normal=vec2(-delta.y,delta.x)/max(length(delta),.0001);
          vec4 p=mix(a,b,position.x);
          across=position.y*(.52*viewport.z+1.)*p.w;
          p.xy+=normal*across*2./viewport.xy;
          gl_Position=p;
          ink=tint;
        }`,
      fragmentShader:`
        uniform float alpha;
        uniform vec3 viewport;
        varying vec3 ink;
        varying float across;
        void main(){
          float d=abs(across*gl_FragCoord.w);
          float halfWidth=.52*viewport.z;
          float coverage=clamp(halfWidth+.5-d,0.,min(1.,2.*halfWidth));
          gl_FragColor=vec4(ink,alpha*coverage);
          #include <colorspace_fragment>
        }`,
    }))
    lines.onAfterRender = () => { this.cold = false }
    lines.frustumCulled = false
    return lines
  }
  set(points: THREE.Vector3[], color: string, opacity: number, colors: number[], instant: boolean) {
    const changed = points.length !== this.points.length || points.some((p, i) => p !== this.points[i])
    if (changed) {
      const previous = this.active
      this.active = this.retiring
      this.retiring = previous
      this.outgoing = this.points.length ? previous.material.uniforms.alpha.value : 0
      const g = this.active.geometry
      g.dispose()
      g.instanceCount = points.length / 2
      for (const name of ['startPoint','endPoint','tint'])
        g.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(g.instanceCount*3),3))
      this.points = points
      this.started = performance.now()
    }
    this.strength = opacity
    const tint = this.active.geometry.getAttribute('tint')
    const base = new THREE.Color(color)
    for (let i=0; i<points.length; i+=2) {
      if (colors.length) base.fromArray(colors,i*3)
      tint.setXYZ(i/2,base.r,base.g,base.b)
    }
    if (tint) tint.needsUpdate = true
    this.update(performance.now(), instant)
  }
  update(time: number, instant: boolean) {
    const elapsed = instant ? 800 : Math.max(0, time - this.started)
    this.retiring.material.uniforms.alpha.value = this.outgoing * Math.max(0, 1 - elapsed / 190)
    this.retiring.visible = this.retiring.material.uniforms.alpha.value > 0
    this.active.visible = this.cold || this.points.length > 0
    this.active.material.uniforms.alpha.value = this.strength * Math.min(1, elapsed / 230)
    if (!this.started) return false
    const start = this.active.geometry.getAttribute('startPoint')
    const end = this.active.geometry.getAttribute('endPoint')
    for (let i = 0; i < this.points.length; i += 2) {
      const from = this.points[i], to = this.points[i + 1]
      const t = THREE.MathUtils.smoothstep(elapsed - Math.min(i / 2, 7) * 24, 0, 440)
      start.setXYZ(i/2, from.x, from.y, from.z)
      end.setXYZ(i/2, from.x + t * (to.x - from.x), from.y + t * (to.y - from.y), from.z + t * (to.z - from.z))
    }
    start.needsUpdate = end.needsUpdate = true
    if (elapsed >= 610) this.started = 0
    return !!this.started
  }
}
