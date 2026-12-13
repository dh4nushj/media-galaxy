import { validateUniverse, type Universe } from './landmarkConfig'
import type { Medium } from '../graph/schema'

export const bands = ['smallPercent', 'mediumPercent', 'largePercent'] as const
export type Band = typeof bands[number]
export type Population = Record<Band, number>

export const ranges = {
  minimum: [.3, 22], small: [.4, 28], medium: [.5, 36], large: [1, 60],
  curve: [.3, 3], core: [.4, 2], distantLift: [0, 2],
  haloRadius: [.35, 2.4], haloIntensity: [0, 2.5], falloff: [.4, 2.5],
  spacing: [.65, 1.7], separation: [.65, 1.7], density: [.65, 1.6], depth: [.55, 1.8],
  framing: [.6, 1.6], milkyWay: [0, 2], gas: [0, 2], diffraction: [0, 2], blackHole: [.55, 1.5],
  strength: [0, 1],
} as const
export type Knob = keyof typeof ranges
export type VisualConfig = Record<Knob, number> & Partial<Population> & { mode: 'fixed' | 'randomized'; seed: number; randomView: boolean; palette?: string[]; families?: { count: number; overrides: number[] } }
export type PublicVisuals = { landmarks?: Universe; version: 1; music: VisualConfig; movies: VisualConfig }

const common = {
  curve: 1, core: 1, distantLift: 1, haloRadius: 1, haloIntensity: 1, falloff: 1,
  spacing: 1, separation: 1, density: 1, depth: 1, framing: 1,
  milkyWay: 1, gas: 1, diffraction: 1, blackHole: 1,
  mode: 'fixed' as const, seed: 0, strength: .4, randomView: false,
}
export const factoryVisuals: PublicVisuals = {
  version: 1,
  music: { ...common, minimum: 5.1, small: 5.62, medium: 6.25, large: 7.85 },
  movies: { ...common, minimum: 8.1, small: 8.95, medium: 10.3, large: 14.5 },
}

export function exactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k))
}
export function sameVisual(a: VisualConfig, b: VisualConfig) {
  return (Object.keys({...a,...b}) as (keyof VisualConfig)[]).every(key =>
    key === 'families' ? a.families?.count === b.families?.count && a.families?.overrides.join() === b.families?.overrides.join() :
    key === 'palette' ? a.palette?.join() === b.palette?.join() : a[key] === b[key])
}

export function validateVisual(value: unknown): VisualConfig {
  const legacyKeys = [...Object.keys(ranges),'mode','seed','randomView']
  if (value && typeof value === 'object' && 'palette' in value) {
    const colors = value.palette
    if (!Array.isArray(colors) || !colors.length || colors.length > 512 ||
      !colors.every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)))
      throw Error('Invalid stellar palette.')
    legacyKeys.push('palette')
    if ('families' in value) {
      const f = value.families
      if (!exactKeys(f,['count','overrides']) || typeof f.count !== 'number' || ![5,7,9].includes(f.count)
          || !Array.isArray(f.overrides) || f.overrides.length > colors.length ||
          !f.overrides.every(i => Number.isInteger(i) && i >= 0 && i < colors.length)
          || new Set(f.overrides).size !== f.overrides.length) throw Error('Invalid color families.')
      legacyKeys.push('families')
    }
  }
  if (exactKeys(value,[...legacyKeys,...bands])) {
    const numbers = bands.map(key => value[key])
    if (!numbers.every((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100)
      || numbers.reduce((sum,n)=>sum+n,0) !== 100) throw Error('Population percentages must total 100.')
  } else if (!exactKeys(value,legacyKeys)) throw Error('Unexpected visual settings fields.')
  for (const [key,[min,max]] of Object.entries(ranges)) {
    const n = value[key]
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw Error('Invalid setting: ' + key)
  }
  if ((value.mode !== 'fixed' && value.mode !== 'randomized') || typeof value.randomView !== 'boolean'
    || typeof value.seed !== 'number' || !Number.isInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff)
    throw Error('Invalid layout mode or seed.')
  const cfg = value as VisualConfig
  if (cfg.minimum > cfg.small || cfg.small > cfg.medium || cfg.medium > cfg.large) throw Error('Sizes must increase from minimum to large.')
  return cfg
}
export function validateDefaults(value: unknown): PublicVisuals {
  const extra = value && typeof value==='object' && 'landmarks' in value ? {landmarks:validateUniverse(value.landmarks)} : {}
  if (!exactKeys(value,['version','music','movies',...Object.keys(extra)]) || value.version !== 1) throw Error('Unsupported visual defaults.')
  return { ...extra, version: 1, music: validateVisual(value.music), movies: validateVisual(value.movies) }
}
export function freshSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0] || 1
}

// Retain the existing intrinsic rank, including the bright tail beyond the large knot.
export function tunedDiameter(base: number, medium: Medium, v: VisualConfig) {
  const ref = factoryVisuals[medium]
  if (v.curve === 1 && v.minimum === ref.minimum && v.small === ref.small && v.medium === ref.medium && v.large === ref.large) return base * v.core
  const span = ref.large-ref.minimum
  if (base >= ref.large) return base * v.large/ref.large * v.core
  const fraction = Math.max(0, (base-ref.minimum)/span)
  const x = ref.minimum + span * fraction ** v.curve
  const keys = ['minimum','small','medium','large'] as const
  for (let i=1; i<keys.length; i++) {
    const lo=keys[i-1], hi=keys[i]
    if (x<=ref[hi]) return (v[lo]+(v[hi]-v[lo])*(x-ref[lo])/(ref[hi]-ref[lo]))*v.core
  }
  return v.large*v.core
}
