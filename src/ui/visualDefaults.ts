import { factoryVisuals, freshSeed, validateDefaults, type PublicVisuals, type VisualConfig } from '../render/visualConfig'
import type { Medium } from '../graph/schema'

// Module lifetime is one document, including catalog switches and worker retries.
// Never write a generated seed back to a preset, review or approval.
const layoutSeeds = { music: freshSeed(), movies: freshSeed() }

export function pageLayout(medium: Medium, config: VisualConfig, seed = layoutSeeds[medium]): VisualConfig {
  if (config.mode === 'fixed') return config
  // A legacy zero-strength preset would otherwise disable all spatial variation.
  return { ...config, seed, strength: config.strength || factoryVisuals[medium].strength }
}

const viewSeed = freshSeed()
let pending: Promise<PublicVisuals> | undefined
export async function openingVisuals(medium: Medium) {
  pending ??= fetch(import.meta.env.BASE_URL + 'visual-defaults.json', {cache:'no-store'})
    .then(async r => r.ok ? validateDefaults(await r.json()) : factoryVisuals)
    .catch(() => factoryVisuals)
  const defaults = await pending
  const config = defaults[medium]
  return { config: pageLayout(medium, config), viewSeed, landmarks: defaults.landmarks }
}
