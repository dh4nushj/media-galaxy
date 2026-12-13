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
  // Negative exposure selects the original approved material.
  uniform vec4 diskParams;
  uniform sampler2D flowMap;
  uniform bool fullDetail;
  uniform bool flowReady;
  uniform vec3 eye;
  uniform sampler2D bending;
  varying vec2 impact;
  varying vec3 across;
  varying vec3 up;
  const float pi = 3.14159265;

  float sampleFlow(vec2 uv) {
    // atan jumps by a full turn along one meridian. Its unwrapped derivative
    // would pick the coarsest mip and draw a seam across the disk.
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x+.5);
    dy.x -= floor(dy.x+.5);
    return textureGrad(flowMap,uv,dx,dy).r;
  }
  float density(float radius, float a) {
    if (!flowReady) return .48+.13*sin(22.*radius+2.*a-seconds*.6);
    float v = (radius-1.15)*.25;
    // Overlapping windows of Keplerian advection keep the fine grain
    // from winding into subpixel rings during long sessions.
    float orbit = .18 * inversesqrt(radius*radius*radius);
    float phase = fract(seconds/12.);
    float turn = a/(2.*pi) - seconds*.036;
    float shear = 12.*(orbit-.036);
    vec2 uv = vec2(turn-shear*(phase-.5),v);
    if (!fullDetail) uv.x = turn;
    float gas = sampleFlow(uv);
    if (fullDetail) {
      uv.x = turn-shear*(fract(phase+.5)-.5);
      gas = mix(gas,sampleFlow(uv),abs(2.*phase-1.));
    }
    if (diskParams.x>0. && fullDetail) {
      // Two differently sheared scales of flow. Keep the radial perturbation
      // small so the inner edge stays thin at grazing incidence.
      float drift = sampleFlow(vec2(turn*2.+.014*seconds, .07+.83*v));
      float ripple = sampleFlow(vec2(turn*3.-.013*seconds,
                         v+.026*(drift-.5)+.009*sin(6.*a-seconds*.43+v*31.)));
      gas += diskParams.y*(.28*(ripple-.48)+.14*(drift-.48));
    }
    return gas;
  }
  vec4 emission(float radius, vec2 disk, vec3 view) {
    if (radius < 1.15 || radius > 5.15) return vec4(0.);
    float a = atan(disk.y,disk.x);
    float gas = density(radius,a);
    float toward = dot(vec2(-disk.y,disk.x),view.xy);
    float doppler = 1./(1.-.44*toward*inversesqrt(radius));
    float heat = exp(-.72*(radius-1.32))*doppler*doppler;
    float edge = smoothstep(1.15,1.38,radius)*(1.-smoothstep(3.25,5.15,radius));
    float flux = heat*(.16 + 6.1*gas*gas*gas)*doppler;
    if (diskParams.x>0.) {
      // Radius is in critical impact parameters. Approximate the frequency
      // shift with a static lapse and a circular, line-of-sight velocity.
      float lapse = sqrt(1.-.3849/radius);
      float velocity = sqrt(.19245/(radius-.3849));
      float shift = lapse*sqrt(1.-velocity*velocity)/(1.-velocity*toward);
      float edgeHeat = exp(-49.*(radius-1.44)*(radius-1.44));
      float profile = pow(1.35/radius,2.14)*(1.+.55*edgeHeat);
      float energy = diskParams.x*profile*(.15+5.8*pow(max(0.,gas),3.45))*shift*shift*shift;
      float thermal = clamp(shift*pow(1.32/radius,.72),0.,1.25);
      vec3 c = mix(vec3(.89,.084,.013),vec3(1.,.47,.113),smoothstep(.24,.86,thermal));
      c=mix(c,vec3(1.,.94,.81),smoothstep(.64,1.23,thermal)*.80+.18*smoothstep(.4,2.,energy));
      float coverage=edge*(1.-exp(-4.4*energy));
      return vec4(c*energy*1.85*coverage,coverage);
    }
    vec3 amber = vec3(.92,.14,.018);
    vec3 gold = mix(amber,vec3(1.,.62,.22),smoothstep(.15,1.,flux));
    vec3 tint = mix(gold,vec3(1.,.94,.80),smoothstep(.85,2.6,flux));
    float alpha = edge*(1.-exp(-2.7*flux));
    return vec4(tint*flux*alpha,alpha);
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
    vec4 back = .53 * emission(diskRadius(b,phi+pi),-normalize(radial.xy),view);
    float aa = max(.002,fwidth(b));
    float shadow = 1.-smoothstep(1.-aa,1.+aa,b);
    float rim = exp(-abs(b-1.018)/(.011+aa*.25))*(.15+.15*clamp(-impact.x,0.,1.));
    if(diskParams.x>0.) {
      float width=.007+aa*.43;
      rim=diskParams.z*(.25+.55*smoothstep(-1.,1.,-impact.x))*
        (.014/width*exp(-abs(b-1.012)/width)+.14*exp(-abs(b-1.025)/.073));
    }
    // Optically thin gas outside the shadow gives the midplane a soft skirt.
    float haze = .15*exp(-3.7*abs(impact.y)/(1.+.15*b))
               * (1.-smoothstep(2.3,5.4,b))*(1.-shadow);
    // Integrate a faint, thicker skin above and below the emitting midplane.
    if (fullDetail) {
      float opening = asin(min(.8,.075/max(.05,length(vec2(view.z,tangent.z)))));
      vec2 skin = vec2(diskRadius(b,max(0.,phi-opening)),diskRadius(b,min(pi,phi+opening)));
      vec2 scatter = smoothstep(vec2(1.04),vec2(1.45),skin)*exp(-.90*max(skin-1.45,0.));
      haze += .25*(scatter.x+scatter.y)*(1.-shadow);
    }
    if(diskParams.x>0.) haze*=mix(.19,.73,1.-abs(view.z))*diskParams.x;
    vec3 light = front.rgb + (1.-front.a)*(back.rgb + rim*vec3(1.,.62,.28) + haze*vec3(.84,.31,.067));
    float alpha = 1.-(1.-front.a)*(1.-back.a)*(1.-shadow)*(1.-rim)*(1.-haze);
    if(alpha < .002) discard;
    gl_FragColor = vec4(1.-exp(-1.24*light/max(alpha,.002)),alpha);
    #include <colorspace_fragment>
  }`
