import { musicOptics, stellarSize } from './projection'

// Both passes use the same radius in world units. The quad is tangent to the
// viewing ray's cone around the sphere, including near the edges of the viewport.
const geometry = `
attribute vec3 center;
attribute vec3 tint;
attribute float diameter;
attribute float previous;
attribute float emphasis;
uniform float blend;
uniform vec2 viewport;
varying vec2 local;
varying vec3 hue;
varying float level;
varying vec3 origin;
varying vec3 plane;
varying float radius;
void main() {
  origin = (modelViewMatrix * vec4(center, 1.)).xyz;
  level = mix(previous, emphasis, blend);
  float limit = mix(${stellarSize.maxPixels.toFixed(1)}, ${stellarSize.selectedPixels.toFixed(1)}, clamp(level - 1., 0., 1.));
  radius = min(.5 * diameter, max(0., -origin.z) * limit / (projectionMatrix[1][1] * viewport.y));
  vec3 back = normalize(-origin);
  vec3 right = normalize(cross(vec3(0., 1., 0.), back));
  vec3 up = cross(back, right);
  float tangentRadius = radius * inversesqrt(max(.01, 1. - radius * radius / max(dot(origin, origin), .0001)));
  plane = origin + (right * position.x + up * position.y) * tangentRadius * EXTENT;
  gl_Position = projectionMatrix * vec4(plane, 1.);
  if (origin.z >= -.08) gl_Position = vec4(2., 2., 2., 1.);
  local = position.xy;
  hue = tint;
}`
const musicExtent = 3.5
export const musicVertex = `
attribute vec3 center;
attribute vec3 tint;
attribute float diameter, previous, emphasis;
uniform float blend;
uniform vec2 viewport;
varying vec2 local;
varying vec3 hue;
varying float level;
void main() {
  vec4 view = modelViewMatrix * vec4(center, 1.);
  float depth = -view.z;
  level = mix(previous, emphasis, blend);
  float nearScale = mix(.48, 1., smoothstep(1.5, 6., diameter));
  float scale = mix(nearScale, ${musicOptics.overviewScale}, smoothstep(${musicOptics.nearDepth}., ${musicOptics.farDepth}., depth));
  float limit = mix(${musicOptics.maxPixels}., ${musicOptics.selectedPixels}., clamp(level - 1., 0., 1.));
  float pixels = min(limit, diameter * scale * projectionMatrix[1][1] * viewport.y / (2. * max(.08, depth)));
  gl_Position = projectionMatrix * view;
  gl_Position.xy += position.xy * pixels * ${musicExtent} / viewport * gl_Position.w;
  if (depth <= .08) gl_Position = vec4(2., 2., 2., 1.);
  local = position.xy;
  hue = tint;
}`
export const bodyVertex = '#define EXTENT 1.20\n' + geometry
export const haloVertex = '#define EXTENT 2.65\n' + geometry

export const bodyFragment = `
uniform mat4 projectionMatrix;
varying vec3 origin;
varying vec3 plane;
varying vec3 hue;
varying float radius;
varying float level;
void main() {
  vec3 ray = normalize(plane);
  // The cross product avoids subtracting nearly equal squared distances for distant stars.
  float impact = length(cross(ray, origin)) / max(radius, .000001);
  float aa = max(.001, fwidth(impact));
  float cover = 1. - smoothstep(1. - .5 * aa, 1. + .5 * aa, impact);
  if (cover < .01) discard;
  vec3 surface = ray * (dot(ray, origin) - radius * sqrt(max(0., 1. - impact * impact)));
  vec3 normal = normalize(surface - origin);
  vec3 light = normalize(vec3(-.43, .46, .77));
  float facing = max(0., dot(normal, -ray));
  float lit = max(0., dot(normal, light));
  float hot = pow(lit, 7.);
  vec3 limb = hue * (.065 + .19 * facing);
  vec3 emission = limb + hue * (.76 * lit * lit) + hot * (.21 + .10 * hue);
  float gain = min(1.24, level) * min(1., level);
  gl_FragColor = vec4(1. - exp(-emission * gain * 2.), cover);
  vec4 clip = projectionMatrix * vec4(surface, 1.);
  gl_FragDepth = .5 + .5 * clip.z / clip.w;
  #include <colorspace_fragment>
}`

export const haloFragment = `
varying vec2 local;
varying vec3 hue;
varying float level;
void main() {
  float r2 = dot(local, local);
  if (r2 >= 1.) discard;
  float glow = exp2(-r2 * 7.) * (1. - smoothstep(.55, 1., r2));
  vec3 exposed = hue * glow * .08 * min(1.35, level) * min(1., level);
  gl_FragColor = vec4(exposed, 1.);
  #include <colorspace_fragment>
}`

// Continuous emission lobes share a world-space scale. Emission falls off
// in display space so the outer halo fades smoothly into the background.
export const musicFragment = `
varying vec2 local;
varying vec3 hue;
varying float level;
void main() {
  float r2 = dot(local, local);
  if (r2 >= 1.) discard;
  float d2 = r2 * ${musicExtent * musicExtent};
  float r = sqrt(d2);
  float edge = max(.055, fwidth(r));
  float core = 1. - smoothstep(.94 - edge, 1. + edge, r);
  vec3 color = pow(hue / max(.001, max(hue.r, max(hue.g, hue.b))), vec3(1.45));
  vec3 plasma = mix(vec3(1.), color, .14);
  vec3 bloom = color * (.93 * exp2(-1.55 * d2) + .38 * exp2(-.62 * d2));
  gl_FragColor = vec4(mix(bloom, plasma, core), 1.);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= min(1., level) * (1. - smoothstep(.48, 1., r2));
}`
