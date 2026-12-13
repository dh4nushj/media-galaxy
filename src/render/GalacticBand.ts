import * as THREE from 'three'
import artwork from './galactic-band.webp'

// A ray at infinity depends only on camera orientation and projection. Sample
// the periodic band once per pixel, before the parallax shells and local stars.
export class GalacticBand extends THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  private map: THREE.Texture

  constructor(refresh: () => void, manager?: THREE.LoadingManager) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0],3))
    const forward = new THREE.Vector3().setFromSphericalCoords(1, 67*Math.PI/180, -112*Math.PI/180).negate()
    const right = forward.clone().cross(new THREE.Vector3(0,1,0)).normalize()
    const up = right.clone().cross(forward)
    // Place the opening sightline just below a gently tilted galactic plane.
    const pole = up.addScaledVector(right,.32).addScaledVector(forward,-.095).normalize()
    const zero = forward.clone().addScaledVector(pole,-forward.dot(pole)).normalize()
    const east = pole.clone().cross(zero)
    const basis = new THREE.Matrix3().set(...zero.toArray(), ...east.toArray(), ...pole.toArray())
    const map = new THREE.TextureLoader(manager).load(artwork,refresh)
    map.wrapS = THREE.RepeatWrapping
    const material = new THREE.ShaderMaterial({
      uniforms: { band: {value:map}, basis:{value:basis}, exposure:{value:.72} },
      depthWrite:false,
      vertexShader: `uniform mat3 basis; varying vec3 direction;
        void main(){
          vec3 ray=vec3(position.xy/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.);
          direction=basis*(ray*mat3(viewMatrix));
          gl_Position=vec4(position.xy,1.,1.);
        }`,
      fragmentShader: `uniform sampler2D band; uniform float exposure; varying vec3 direction;
        void main(){
          vec3 d=normalize(direction);
          vec2 uv=vec2(atan(d.y,d.x)/6.2831853, .5+.5*d.z);
          // Analytic longitude derivatives prevent a blurred mip column at the wrap.
          vec2 du=vec2(-d.y,d.x)/(6.2831853*max(.001,dot(d.xy,d.xy)));
          vec2 dx=vec2(dot(du,dFdx(d.xy)),dFdx(uv.y));
          vec2 dy=vec2(dot(du,dFdy(d.xy)),dFdy(uv.y));
          vec3 light=textureGrad(band,uv,dx,dy).rgb;
          gl_FragColor=vec4(vec3(3.,4.,8.)/255.+exposure*light,1.);
        }`,
    })
    super(geometry,material)
    this.map = map
    this.frustumCulled = false
    this.renderOrder = -100
  }

  dispose() {
    this.removeFromParent()
    this.map.dispose()
    this.material.dispose()
    this.geometry.dispose()
  }
}
