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

// Lift the faint end toward the old median. The taper keeps the diameter
// strictly increasing and approaches a 2.5% increase for giants.
export function mediaDiameter(diameter: number, cinema: boolean, luminous: boolean) {
  const floor = cinema ? 1.924 : luminous ? 1.48 : stellarSize.min
  const median = cinema ? 3.84 : luminous ? 2.73 : 1.18
  return diameter * 1.025 + (median - floor * 1.025) * Math.exp((floor - diameter) / median)
}

// Interpolate the photosphere through the faint, typical and bright populations.
// The final knot rejoins the intrinsic diameter at slope one.
const musicCores = [[2.73, 5.1], [3.57, 6.25], [5.2, 7.05], [6.95, 7.85], [9.45, 9.45]]
const cinemaCores = [[3.84, 8.1], [5.13, 10.3], [7.8, 12.1], [12.74, 14.5], [27, 27.8], [44, 44]]

export function coreDiameter(diameter: number, cinema: boolean, luminous: boolean) {
  if (!luminous) {
    const taper = Math.max(0, (2.8 - diameter) / (2.8 - 1.18))
    return diameter + .55 * 1.18 * taper * taper
  }
  const knots = cinema ? cinemaCores : musicCores
  for (let i = 1; i < knots.length; i++) {
    const [end, high] = knots[i]
    if (diameter <= end) {
      const [start, low] = knots[i-1]
      return low + (high - low) * (diameter - start) / (end - start)
    }
  }
  return diameter
}

// CSS pixels. Below resolution, widen the photosphere gradually. A larger
// resolved disc receives progressively less lift and keeps its perspective.
export const coreResponse = {
  music: { lift: 1.5, nearGain: .68 },
  cinema: { lift: 4, nearGain: .88 },
  standard: { lift: 0, nearGain: 1 },
}
export function viewportCoreLift(lift: number, width: number, height: number) {
  // Keep a narrow cinema field from filling with overlapping optical discs.
  const scale = lift === coreResponse.cinema.lift ? Math.min(1, Math.max(.58, Math.min(width, height) / 600)) : 1
  return lift * scale
}
export const resolutionFalloff = 6
export function resolvedDiameter(pixels: number, lift: number) {
  // A strong user-selected lift must still preserve diameter ordering at a distance.
  return pixels + lift * Math.exp(-pixels / Math.max(resolutionFalloff, lift))
}
