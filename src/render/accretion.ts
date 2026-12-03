import * as THREE from 'three'

export const rayExtent = 5.8
const impacts = 768, angles = 256

// Parallel incoming rays, in units of the critical impact parameter. Tabulate
// inverse radius versus swept angle once, then sample at disk-plane crossings.
// For a Schwarzschild light ray, u'' = -u + 3GM u² (c = 1).
export function bendingTable() {
  const bytes = new Uint8Array(impacts * angles)
  const step = 2 * Math.PI / (angles - 1)
  const acceleration = (u: number) => -u + u*u / Math.sqrt(3)
  for (let x = 0; x < impacts; x++) {
    let u = 0, slope = 1 / Math.max(.002, rayExtent * x / (impacts - 1))
    let stopped = false
    for (let y = 1; y < angles; y++) {
      if (!stopped) {
        slope += .5 * step * acceleration(u)
        u += step * slope
        slope += .5 * step * acceleration(u)
        stopped = u <= 0 || u >= 2.598
      }
      // All emitting matter is outside r=1. Caught rays saturate and escaped
      // rays stay at zero, so neither can emit a spurious further image.
      bytes[y * impacts + x] = Math.round(255 * THREE.MathUtils.clamp(u, 0, 1))
    }
  }
  const texture = new THREE.DataTexture(bytes, impacts, angles, THREE.RedFormat)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

export const lensVertex = `
  uniform vec3 eye;
  varying vec2 impact;
  varying vec3 across;
  varying vec3 up;
  void main() {
    vec3 view = normalize(eye);
    across = normalize(vec3(-view.y, view.x + .000001, 0.));
    up = cross(view, across);
    impact = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(across*impact.x + up*impact.y, 1.);
  }`

export const lensFragment = `
  uniform float seconds;
  uniform vec3 eye;
  uniform sampler2D bending;
  varying vec2 impact;
  varying vec3 across;
  varying vec3 up;
  const float pi = 3.14159265;

  float hash(vec2 p) {
    vec3 h = fract(p.xyx * vec3(.1031,.1030,.0973));
    h += dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  // Periodic across the azimuth seam. Higher radial frequency stretches
  // the emitting filaments along the local direction of flow.
  float noise(vec2 p, float period) {
    vec2 cell = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    vec2 lo = vec2(mod(cell.x,period), cell.y);
    vec2 hi = vec2(mod(cell.x+1.,period),cell.y+1.);
    return mix(mix(hash(lo),hash(vec2(hi.x,lo.y)),f.x),
               mix(hash(vec2(lo.x,hi.y)),hash(hi),f.x),f.y);
  }
  float stream(float r, float angle) {
    float turn = angle/(2.*pi);
    float eddy = noise(vec2(7.*turn,r*2.3),7.);
    vec2 p = vec2(24.*turn + 1.8*log(r) + eddy, r*3.8 + 2.4*eddy
                  + .70*sin(5.*angle-2.6*r));
    return .52*noise(p,24.) + .32*noise(p*2.,48.) + .16*noise(p*4.,96.);
  }
  vec4 emission(float radius, vec2 disk, vec3 view) {
    if (radius < 1.14 || radius > 5.1) return vec4(0.);
    float a = atan(disk.y,disk.x);
    float omega = 1.45*pow(radius,-1.5);
    // Crossfade overlapping advection windows to limit accumulated shear.
    float t = fract(seconds/10.);
    float base = a - .28*seconds;
    float gas = mix(stream(radius,base-(omega-.28)*(t-.5)*10.),
                    stream(radius,base-(omega-.28)*(fract(t+.5)-.5)*10.),abs(2.*t-1.));
    float heat = exp(-.46*(radius-1.35));
    float toward = dot(vec2(-disk.y,disk.x),view.xy);
    float beam = pow(1. / (1.-.39*toward/sqrt(radius)), 2.6);
    float light = heat * beam * (.13+2.65*gas*gas);
    float edge = smoothstep(1.14,1.48,radius)*(1.-smoothstep(3.7,5.1,radius));
    vec3 tint = mix(vec3(.65,.095,.015),vec3(1.,.48,.14),smoothstep(.1,.72,light));
    tint = mix(tint,vec3(1.,.94,.80),smoothstep(.65,1.8,light));
    float opacity = edge*(1.-exp(-2.6*light));
    return vec4(tint*light*opacity,opacity);
  }
  float diskRadius(float b, float phi) {
    vec2 uv = vec2(b/${rayExtent},phi/(2.*pi));
    uv = (uv*vec2(${impacts-1}.,${angles-1}.)+.5)/vec2(${impacts}.,${angles}.);
    float u = texture2D(bending,uv).r;
    return 1./max(.001,u);
  }
  void main() {
    float b = max(.0001,length(impact));
    if (b >= ${rayExtent}) discard;
    vec3 view = normalize(eye);
    vec3 tangent = (across*impact.x+up*impact.y)/b;
    float phi = mod(atan(view.z,-tangent.z)+pi,pi);
    vec3 radial = view*cos(phi)+tangent*sin(phi);
    vec4 front = emission(diskRadius(b,phi),normalize(radial.xy),view);
    vec4 back = .34 * emission(diskRadius(b,phi+pi),-normalize(radial.xy),view);
    float aa = max(.002,fwidth(b));
    float shadow = 1.-smoothstep(1.-aa,1.+aa,b);
    float rim = exp(-abs(b-1.018)/(.011+aa*.25))*(.018+.02*clamp(-impact.x,0.,1.));
    // Optically thin gas outside the shadow gives the midplane a soft skirt.
    float haze = .095*exp(-5.*abs(impact.y)/(1.+.15*b))
               * (1.-smoothstep(2.3,5.4,b))*(1.-shadow);
    // Integrate a faint, thicker skin above and below the emitting midplane.
    float opening = asin(min(.8,.045/max(.05,length(vec2(view.z,tangent.z)))));
    vec2 skin = vec2(diskRadius(b,max(0.,phi-opening)),diskRadius(b,min(pi,phi+opening)));
    vec2 scatter = smoothstep(vec2(1.04),vec2(1.55),skin)*exp(-.85*max(skin-1.5,0.));
    haze += .095*(scatter.x+scatter.y)*(1.-shadow);
    vec3 light = front.rgb + (1.-front.a)*(back.rgb + rim*vec3(1.,.62,.28) + haze*vec3(.78,.30,.08));
    float alpha = 1.-(1.-front.a)*(1.-back.a)*(1.-shadow)*(1.-rim)*(1.-haze);
    if(alpha < .002) discard;
    gl_FragColor = vec4(1.-exp(-1.65*light/max(alpha,.002)),alpha);
    #include <colorspace_fragment>
  }`
