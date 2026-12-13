import * as THREE from 'three'

// One retained display-space frame, with no second catalog or depth buffer.
// Reversing mid-fade captures the visible composite, not either endpoint.
export class GalaxyDissolve {
  private frame: THREE.FramebufferTexture
  private plane = new THREE.PlaneGeometry(2,2)
  private opacity = {value:1}
  private material: THREE.ShaderMaterial
  private quad: THREE.Mesh
  private start?: number

  constructor(renderer: THREE.WebGLRenderer) {
    const {width,height} = renderer.domElement
    this.frame = new THREE.FramebufferTexture(width,height)
    this.frame.minFilter = this.frame.magFilter = THREE.LinearFilter
    renderer.copyFramebufferToTexture(this.frame)
    this.material = new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, depthTest:false,
      uniforms:{frame:{value:this.frame},opacity:this.opacity},
      vertexShader:`varying vec2 coord;
        void main(){ coord=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader:`uniform sampler2D frame; uniform float opacity; varying vec2 coord;
        void main(){ gl_FragColor=vec4(texture2D(frame,coord).rgb,opacity); }`,
    })
    this.quad = new THREE.Mesh(this.plane,this.material)
    this.quad.frustumCulled = false
  }

  progress(time:number, ready:boolean, reduced:boolean) {
    if (!ready) return 0
    if (reduced) return 1
    return this.start === undefined ? 0 : THREE.MathUtils.smoothstep(time-this.start,0,540)
  }

  composite(renderer:THREE.WebGLRenderer, camera:THREE.Camera, progress:number, ready:boolean) {
    this.opacity.value = 1-progress
    const clear = renderer.autoClear
    renderer.autoClear = false
    renderer.render(this.quad,camera)
    renderer.autoClear = clear
    // First draw pays any remaining shader and texture upload costs.
    if (ready) this.start ??= performance.now()
  }

  dispose() {
    this.frame.dispose()
    this.plane.dispose()
    this.material.dispose()
  }
}
