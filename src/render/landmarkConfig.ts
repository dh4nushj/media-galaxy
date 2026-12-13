const common = { visible: true, scale: 1, orientation: 0, brightness: 1, glow: 1, speed: 1, detail: true }
export const diskSettings = { cinematic: true, accretion: 1, turbulence: 1, photonRing: 1, deflection: 1 }
export const showcase = {
  visible: true,
  hole: {
    ...diskSettings,
    visible: true,
    scale: 1,
    distance: 1,
    azimuth: 0,
    elevation: 0,
    orientation: 0,
    speed: 1,
    detail: true,
  },
  planets: {
    ...common,
    distance: 7300,
    azimuth: -58,
    elevation: 14,
    count: 6,
    spacing: 1,
    orbit: 1,
    planetScale: 1,
    rings: true,
    atmosphere: 1,
  },
  pulsar: {
    ...common,
    distance: 9200,
    azimuth: -153,
    elevation: 54,
    orientation: 24,
    length: 1,
    width: 1,
    beam: 1,
    tilt: 32,
    rotation: 1,
  },
  binary: {
    ...common,
    distance: 8500,
    azimuth: 34,
    elevation: -29,
    warm: '#ffad62',
    cool: '#badaff',
    ratio: 1,
    separation: 1,
    orbit: 1,
  },
  remnant: {
    ...common,
    distance: 10700,
    azimuth: 13,
    elevation: -52,
    front: '#70d6ef',
    dust: '#ef8967',
    density: 1,
    opacity: 1,
  },
}
export type Universe = typeof showcase
export type Destination = Exclude<keyof Universe, 'visible'>
export const destinations = ['hole', 'planets', 'pulsar', 'binary', 'remnant'] as const
export const originalSky: Universe = {
  ...showcase,
  hole: { ...showcase.hole, cinematic: false },
  ...Object.fromEntries(destinations.slice(1).map((k) => [k, { ...showcase[k], visible: false }])),
}
const limits: Record<string, number[]> = {
  accretion: [0.2, 2],
  turbulence: [0, 2],
  photonRing: [0, 2],
  deflection: [0, 1.8],
  scale: [0.45, 1.8],
  distance: [5500, 15000, 50],
  azimuth: [-180, 180, 1],
  elevation: [-88, 88, 1],
  orientation: [-180, 180, 1],
  brightness: [0.2, 1.8],
  glow: [0, 2],
  speed: [0, 3],
  count: [5, 7, 1],
  spacing: [0.9, 1.6],
  orbit: [0, 4],
  planetScale: [0.6, 1.25],
  atmosphere: [0, 2],
  length: [0.5, 1.6],
  width: [0.45, 2],
  beam: [0.1, 2],
  tilt: [0, 75, 1],
  rotation: [0.1, 2],
  ratio: [0.6, 1.6],
  separation: [0.65, 1.7],
  density: [0.2, 2],
  opacity: [0, 2],
}
export function bounds(id: Destination, key: string) {
  return id === 'hole' && key === 'distance' ? [0.6, 1.6] : limits[key]
}
export function validateUniverse(input: unknown): Universe {
  function check(value: unknown, template: object, id?: Destination) {
    if (!value || typeof value !== 'object' || Object.keys(value).length !== Object.keys(template).length)
      throw Error('Invalid landmark settings.')
    for (const [key, ref] of Object.entries(template)) {
      const n = (value as Record<string, unknown>)[key]
      if (typeof ref === 'object') check(n, ref, key as Destination)
      else if (typeof ref === 'number' && id) {
        const [min, max, step] = bounds(id, key)
        if (
          typeof n !== 'number' ||
          !Number.isFinite(n) ||
          n < min ||
          n > max ||
          (step === 1 && !Number.isInteger(n))
        )
          throw Error('Invalid landmark setting ' + key)
      } else if (
        typeof ref === 'boolean' ? typeof n !== 'boolean' : typeof n !== 'string' || !/^#[0-9a-f]{6}$/i.test(n)
      )
        throw Error('Invalid landmark field ' + key)
    }
  }
  // Pre-upgrade presets retain the old disk. Reject partially specified upgrades.
  if (input && typeof input === 'object' && 'hole' in input && input.hole && typeof input.hole === 'object') {
    const hole = input.hole
    if (Object.keys(diskSettings).every((key) => !Object.hasOwn(hole, key)))
      input = { ...input, hole: { ...diskSettings, cinematic: false, ...hole } }
  }
  check(input, showcase)
  return input as Universe
}
