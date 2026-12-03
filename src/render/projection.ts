export const orbitLimits = { near: 0.08, far: 1800, min: 2.5, max: 800 }
// Diameters are in graph space. Limit the screen footprint during very close fly-bys.
export const stellarSize = { min: 0.70, max: 2.80, maxPixels: 84, selectedPixels: 132 }

export function stellarDiameter(id: string, popularity: number | null, music = false) {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++)
    hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  // Avalanche sequential IDs before converting to a continuous unit interval.
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  const u = popularity ?? (((hash ^ (hash >>> 16)) >>> 0) / 0xffffffff)
  if (music) return 1.48 + 7.7 * (.30 * u + .70 * u ** 6)
  return stellarSize.min + (stellarSize.max - stellarSize.min) * (0.42 * u + 0.58 * u ** 5)
}

export function zoomRadius(radius: number, factor: number, max: number) {
  return Math.min(max, Math.max(orbitLimits.min, radius * factor))
}

// Use a multiplicative step so the same gesture covers less world distance
// near the orbit target. Bound a single large wheel event on coarse devices.
export function wheelFactor(
  delta: number,
  mode: number,
  height: number,
  pinch: boolean,
) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? height : 1)
  const step = pixels * (pinch ? 0.006 : 0.0016)
  return Math.exp(Math.max(-0.48, Math.min(0.48, step)))
}

// At the overview distance, reserve space between thousands of cores.
export const musicOptics = { maxPixels: 132, selectedPixels: 146, nearDepth: 36, farDepth: 150, overviewScale: 0.28 }
