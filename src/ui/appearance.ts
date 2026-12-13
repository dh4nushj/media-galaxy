export const originalGlass = {
  navOpacity: 40, navBlur: 3, navTint: '#061025', navIntensity: 50,
  refraction: 16, highlights: 50, reflections: 50, navShadow: 50, navRadius: 32,
  panelOpacity: 82, panelBlur: 15, panelTint: '#102035', panelIntensity: 50,
  border: 50, panelRadius: 30, panelShadow: 50,
}
// Optional fields keep legacy presets and approval receipts byte-compatible.
export const lensDefaults = {
  bevel: 50, ior: 150, dispersion: 10, internal: 45,
  lensOpacity: 4.5, lensTint: '#ffffff', spring: 50, stretch: 50,
}
export type Appearance = typeof originalGlass & Partial<typeof lensDefaults> & { optical?: boolean }
export type Setting = keyof typeof originalGlass | keyof typeof lensDefaults
export type NumericSetting = Exclude<Setting, 'navTint' | 'panelTint' | 'lensTint'>
export const limits: Record<NumericSetting, number> = {
  navOpacity: 100, navBlur: 24, navIntensity: 100, refraction: 32,
  highlights: 100, reflections: 100, navShadow: 100, navRadius: 40,
  panelOpacity: 100, panelBlur: 32, panelIntensity: 100, border: 100,
  panelRadius: 48, panelShadow: 100,
  bevel: 100, ior: 200, dispersion: 25, internal: 100, lensOpacity: 100, spring: 100, stretch: 100,
}

export function minimum(key: NumericSetting) {
  return key === 'ior' ? 100 : key === 'bevel' ? 5 : 0
}
export function validateAppearance(value: unknown): Appearance {
  const bad = Error('Invalid interface appearance.')
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !Object.hasOwn(originalGlass,key) && !Object.hasOwn(lensDefaults,key) && key !== 'optical')) throw bad
  const config: Appearance = {...originalGlass}
  if ('optical' in value) {
    if (typeof value.optical !== 'boolean') throw bad
    config.optical = value.optical
  }
  for (const key of Object.keys({...originalGlass,...lensDefaults}) as Setting[]) {
    if (Object.hasOwn(lensDefaults,key) && !Object.hasOwn(value,key)) continue
    const v = (value as Record<string, unknown>)[key]
    if (key === 'navTint' || key === 'panelTint' || key === 'lensTint') {
      if (typeof v !== 'string' || !/^#[\da-f]{6}$/i.test(v)) throw bad
      config[key] = v.toLowerCase()
    } else {
      if (typeof v !== 'number' || !Number.isInteger(key === 'lensOpacity' ? 2*v : v) || v < minimum(key) || v > limits[key]) throw bad
      config[key] = v
    }
  }
  return config
}

export function readAppearance(value: unknown) {
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 ||
      !('config' in value) || Object.keys(value).length !== 2) throw Error('Invalid interface document.')
  return validateAppearance(value.config)
}

export function sameAppearance(a: Appearance, b: Appearance) {
  return !!a.optical === !!b.optical && (Object.keys({...originalGlass,...lensDefaults}) as Setting[]).every(key => a[key] === b[key])
}
