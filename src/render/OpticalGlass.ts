import * as THREE from 'three'
import type { Box } from './labelPlacement'

// Optical profile, directional rim and RGB displacement adapted from gentpan
// liquidglass (lib/liquid-glass.js and lib/glass-webgl.js). MIT, see
// public/gentpan-license.txt. Evaluate the map analytically so the selected
// lens can change shape without uploading a new displacement texture.
export type Lens = Box & { inner?: Box; segmented?: boolean }
export type Optics = {navBlur:number; navRadius:number; refraction:number; highlights:number; reflections:number; bevel?:number; ior?:number; dispersion?:number; internal?:number}

const vertexShader = `
uniform vec4 area;
void main() {
  gl_Position = vec4((area.xy + uv * area.zw)*2.0 - 1.0, 0., 1.);
}`
const fragmentShader = `
uniform sampler2D sky;
uniform vec4 crop, outerBox, innerBox;
uniform float ratio, radius, blurSize, strength, highlight, reflection, bevelDepth, ior, dispersion, internal;
uniform bool segmented, refresh, restore;
vec3 sampleSky(vec2 p) {
  return texture2D(sky, (p * ratio - crop.xy) / crop.zw).rgb;
}
// Returns displacement, specular radiance and coverage, in CSS pixels.
vec4 lens(vec2 point, vec4 box, float r, float bezel, float k) {
  vec2 halfSize = box.zw * .5;
  vec2 local = point - box.xy - halfSize;
  float s = min(halfSize.x, halfSize.y);
  r = clamp(r,0.,s);
  vec2 q = abs(local) - halfSize + r;
  vec2 corner = max(q,0.);
  float d = length(corner) + min(max(q.x,q.y),0.) - r;
  float coverage = clamp(.5 - d*ratio,0.,1.);
  if (coverage == 0.) return vec4(0.);
  vec2 n = sign(local) * (min(q.x,q.y)>0. ? normalize(corner)
    : (q.x>q.y ? vec2(1.,0.) : vec2(0.,1.)));
  float inset = max(0.,-d);
  float u = max(0.,1.-inset/max(.5,bezel*s*bevelDepth));
  // Snell's law, normalized to the original 1.5 profile.
  float slope = pow(u,k-1.) * pow(max(1.e-7,1.-pow(u,k)),1./k-1.);
  float theta = atan(slope);
  float bend = tan(theta-asin(sin(theta)/ior)) / sqrt(1.25);
  float light = dot(n,vec2(-.6,.8));
  float crisp = max(0.,1.-inset/1.5);
  float glow = max(0.,1.-inset/7.5);
  float rim = (highlight*crisp*crisp + .30*reflection*glow*glow)
    * (.12 + .88*max(light,-.4*light));
  return vec4(-n*bend, rim, coverage);
}
void main() {
  vec2 p = gl_FragCoord.xy / ratio;
  if (restore) { gl_FragColor=vec4(sampleSky(p),1.); return; }
  vec4 shell = lens(p,outerBox,radius,.56,3.);
  if (shell.a == 0. || (refresh && shell.a < 1.)) discard;
  vec4 inner = vec4(0.);
  if (innerBox.z>0.) inner = lens(p,innerBox,radius-4.,segmented?.35:.8,segmented?4.:3.);
  vec2 offset = strength*(shell.xy*.76 + inner.xy*inner.a*(segmented ? 5./14. : 1.));
  vec2 at = p+offset;
  float chroma = dispersion * (segmented ? 1. : .6);
  vec3 c = vec3(sampleSky(at-offset*chroma).r,sampleSky(at).g,sampleSky(at+offset*chroma).b);
  if (blurSize>0.) {
    vec2 step1 = vec2(.65,.27)*blurSize, step2 = vec2(-step1.y,step1.x);
    c = .32*c + .17*(sampleSky(at+step1)+sampleSky(at-step1)+sampleSky(at+step2)+sampleSky(at-step2));
  }
  // A second, much dimmer ray reflected from the inner face.
  vec3 echo = sampleSky(p-.45*offset);
  c += internal * min(1.,length(offset)*.16) * .22 * echo;
  // Compress only bright cores behind white glyphs. Keep dark sky detail.
  c /= 1. + .86*max(0.,max(max(c.r,c.g),c.b)-.32);
  c += shell.z + inner.a*(inner.z + .105*reflection);
  gl_FragColor = vec4(c,shell.a);
}`

function surface(geometry: THREE.PlaneGeometry) {
  const uniform = () => ({value:new THREE.Vector4()})
  const material = new THREE.ShaderMaterial({
    vertexShader,fragmentShader,transparent:true,depthTest:false,depthWrite:false,
    uniforms:{
      sky:{value:null}, area:uniform(), crop:uniform(), outerBox:uniform(), innerBox:uniform(),
      ratio:{value:1}, radius:{value:0}, strength:{value:0}, blurSize:{value:0},
      bevelDepth:{value:1}, ior:{value:1.5}, dispersion:{value:.1}, internal:{value:0},
      highlight:{value:0}, reflection:{value:0}, segmented:{value:false}, refresh:{value:false}, restore:{value:false},
    },
  })
  const mesh = new THREE.Mesh(geometry,material)
  mesh.frustumCulled = false
  return mesh
}

export class OpticalGlass {
  private scene = new THREE.Scene()
  private camera = new THREE.Camera()
  private geometry = new THREE.PlaneGeometry(2,2)
  private surfaces: ReturnType<typeof surface>[] = []
  private origin = new THREE.Vector2()
  constructor(private lenses: Lens[], public settings: Optics) {}

  update(lenses: Lens[], settings: Optics, retain = false) {
    this.lenses = lenses
    this.settings = settings
    if (retain) return
    while (this.surfaces.length > lenses.length) {
      const mesh = this.surfaces.pop()!
      this.scene.remove(mesh)
      mesh.material.uniforms.sky.value?.dispose()
      mesh.material.dispose()
    }
  }

  // When just the idle accretion disk repaints, include any intersecting
  // controls in its scissor so a lens never samples its previous frame.
  expand(dirty: Box) {
    const affected = new Set<Lens>()
    let changed
    do {
      changed = false
      for (const lens of this.lenses) {
        if (affected.has(lens) || lens.x>dirty.r || lens.r<dirty.x || lens.y>dirty.b || lens.b<dirty.y) continue
        affected.add(lens)
        dirty.x = Math.min(dirty.x,lens.x-38)
        dirty.y = Math.min(dirty.y,lens.y-38)
        dirty.r = Math.max(dirty.r,lens.r+38)
        dirty.b = Math.max(dirty.b,lens.b+38)
        changed = true
      }
    } while (changed)
    return affected
  }

  // Remove the old controls from a handoff snapshot using the sky crops
  // already on the GPU. The live lens then samples the blended galaxies.
  restoreSky(renderer: THREE.WebGLRenderer) {
    for (const mesh of this.surfaces) {
      mesh.visible = !!mesh.material.uniforms.sky.value
      mesh.material.uniforms.restore.value = true
    }
    const clear = renderer.autoClear
    renderer.autoClear = false
    renderer.render(this.scene,this.camera)
    renderer.autoClear = clear
    for (const mesh of this.surfaces) mesh.material.uniforms.restore.value = false
  }

  // Reuse the unmodified sky crop while only the selected segment moves.
  redrawSegment(renderer: THREE.WebGLRenderer, lens: Lens) {
    const mesh = this.surfaces[this.lenses.indexOf(lens)]
    if (!mesh?.material.uniforms.sky.value) return false
    this.draw(renderer,new Set([lens]),true)
    return true
  }

  draw(renderer: THREE.WebGLRenderer, affected?: Set<Lens>, refresh = false) {
    if (affected?.size === 0 || !this.lenses.length) return
    const {width,height} = renderer.domElement
    const ratio = renderer.getPixelRatio()
    const settings = this.settings
    const setBox = (v: THREE.Vector4, box: Box) => v.set(box.x,height/ratio-box.b,box.r-box.x,box.b-box.y)
    // Copy all sources before drawing any glass. These small copies never
    // cross the GPU/CPU boundary, even when the camera is moving.
    for (const [i,lens] of this.lenses.entries()) {
      if (!this.surfaces[i]) {
        const mesh = surface(this.geometry)
        this.surfaces.push(mesh)
        this.scene.add(mesh)
      }
      const mesh = this.surfaces[i]
      mesh.visible = !affected || affected.has(lens)
      if (!mesh.visible) continue
      const u = mesh.material.uniforms
      const pad = Math.ceil((settings.navBlur*.72 + settings.refraction*.5 + 2)*ratio)
      const x = Math.max(0,Math.floor(lens.x*ratio)-pad)
      const y = Math.max(0,height-Math.ceil(lens.b*ratio)-pad)
      const w = Math.min(width,Math.ceil(lens.r*ratio)+pad)-x
      const h = Math.min(height,height-Math.floor(lens.y*ratio)+pad)-y
      if (w <= 0 || h <= 0) { mesh.visible = false; continue }
      const previous = u.sky.value as THREE.FramebufferTexture | null
      if (previous?.image.width !== w || previous.image.height !== h) {
        previous?.dispose()
        const texture = new THREE.FramebufferTexture(w,h)
        texture.minFilter = texture.magFilter = THREE.LinearFilter
        u.sky.value = texture
      }
      u.refresh.value = refresh
      if (!refresh || previous !== u.sky.value) renderer.copyFramebufferToTexture(u.sky.value,this.origin.set(x,y))
      u.crop.value.set(x,y,w,h)
      u.area.value.set(lens.x*ratio/width,1-lens.b*ratio/height,(lens.r-lens.x)*ratio/width,(lens.b-lens.y)*ratio/height)
      setBox(u.outerBox.value,lens)
      if (lens.inner) setBox(u.innerBox.value,lens.inner)
      else u.innerBox.value.setScalar(0)
      u.segmented.value = !!lens.segmented
      u.radius.value = settings.navRadius
      u.ratio.value = ratio
      u.blurSize.value = settings.navBlur
      u.strength.value = settings.refraction
      u.bevelDepth.value = (settings.bevel ?? 50)/50
      u.ior.value = (settings.ior ?? 150)/100
      u.dispersion.value = (settings.dispersion ?? 10)/100
      u.internal.value = (settings.internal ?? settings.reflections)*.012
      u.highlight.value = settings.highlights*.012
      u.reflection.value = settings.reflections*.012
    }
    const clear = renderer.autoClear
    renderer.autoClear = false
    renderer.render(this.scene,this.camera)
    renderer.autoClear = clear
  }
  dispose() {
    this.update([],this.settings)
    this.geometry.dispose()
  }
}
