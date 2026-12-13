import { createContext, useEffect, useState, type CSSProperties } from 'react'
import { type Appearance, originalGlass, readAppearance } from './appearance'

export const CurrentGlass = createContext<Appearance>(originalGlass)
export function useGlass() {
  const [approved, setApproved] = useState<Appearance>(originalGlass)
  useEffect(() => {
    const controller = new AbortController()
    fetch(import.meta.env.BASE_URL + 'interface-defaults.json', {signal: controller.signal, cache: 'no-store'})
      .then(r => r.ok ? r.json() : null)
      .then(data => setApproved(readAppearance(data)))
      .catch(() => { /* Legacy builds retain the original glass. */ })
    return () => controller.abort()
  }, [])
  return approved
}

// Keep the original gradients at the midpoint. Only the material receives alpha.
function tint(base: string, color: string, original: string, intensity: number) {
  const rgb = (hex: string, i: number) => parseInt(hex.slice(i,i+2),16)
  return [1,3,5].map(i => {
    const neutral = rgb(base,3)
    const mid = rgb(base,i) + rgb(color,i) - rgb(original,i)
    const end = rgb(color,i)
    const value = intensity <= 50 ? neutral + (mid-neutral)*intensity/50 : mid + (end-mid)*(intensity-50)/50
    return Math.max(0,Math.min(255,Math.round(value)))
  }).join(' ')
}

export function glassStyle(c: Appearance) {
  const nav = (base: string) => tint(base,c.navTint,originalGlass.navTint,c.navIntensity)
  const panel = (base: string) => tint(base,c.panelTint,originalGlass.panelTint,c.panelIntensity)
  const shadow = (alpha: number) => 'rgb(0 0 0 / '+alpha*c.navShadow/50+')'
  const edge = (alpha: number) => 'rgb(255 255 255 / '+alpha*c.highlights/50+')'
  const surface = (base: string, alpha: number) =>
    'rgb('+panel(base)+' / '+Math.min(1,alpha*c.panelOpacity/82)+')'
  // The CSS fallback widens the reflected band as the bevel gets stronger.
  const bevel = 12 + c.refraction * .75
  const glow = c.reflections/50
  const opacity = c.navOpacity/100
  const panelAlpha = c.panelOpacity/100
  const customNav = c.navIntensity !== 50 || c.navTint !== originalGlass.navTint ||
    c.navOpacity !== 40 || c.reflections !== 50 || c.refraction !== 16
  const customPanel = c.panelOpacity !== 82 || c.panelTint !== originalGlass.panelTint || c.panelIntensity !== 50
  return {
    '--selected-lens': `rgb(${tint('#ffffff',c.lensTint ?? '#ffffff','#ffffff',100)} / ${(c.lensOpacity ?? 4.5)/100})`,
    '--optical-tint': `rgb(${nav('#061025')} / ${opacity})`,
    '--optical-shadow': `0 2px 5px ${shadow(.28)}, 0 9px 24px ${shadow(.34)}`,
    '--optical-edge': edge(.19),
    '--nav-blur': c.navBlur+'px', '--panel-blur': c.panelBlur+'px',
    '--control-radius': c.navRadius+'px',
    '--reading-radius': c.panelRadius === 30 ? undefined : c.panelRadius+'px',
    '--nav-border': c.highlights === 50 ? undefined : edge(.35),
    '--nav-rim': c.highlights === 50 && c.navShadow === 50 ? undefined :
      `inset 0 1px 1px ${edge(.46)}, inset 1px 0 1px ${edge(.19)}, inset 0 -1px 1px ${edge(.29)},
      inset 0 0 6px ${edge(.13)}, 0 2px 5px ${shadow(.27)}, 0 9px 26px ${shadow(.27)}`,
    '--query-surface': customNav ? `rgb(${nav('#061025')} / ${opacity})` : undefined,
    '--nav-material': customNav ?
      `radial-gradient(85% ${bevel}px at 20% -4px, rgb(255 255 255 / ${.5*glow}), transparent 82%),
       radial-gradient(85% ${bevel+1}px at 80% calc(100% + 7px), rgb(210 230 255 / ${.4*glow}), transparent 85%),
       linear-gradient(145deg, rgb(${nav('#94b4d7')} / ${.725*opacity}), rgb(${nav('#0b1425')} / ${.196*opacity}) 55%,
       rgb(${nav('#8ab1e1')} / ${.422*opacity})), rgb(${nav('#061025')} / ${opacity})` : undefined,
    '--panel-material': customPanel ?
      `radial-gradient(115% 260px at 6% -32px, rgb(${panel('#9ecbff')} / ${.17*panelAlpha}), transparent 88%),
       linear-gradient(145deg, ${surface('#1c2b43',.808)}, ${surface('#08101e',.831)} 65%, ${surface('#102035',.73)})` : undefined,
    '--panel-border': 'rgb(223 237 255 / '+c.border*.00518+')',
    '--panel-rim': c.border === 50 && c.panelShadow === 50 ? undefined :
      `inset 0 1px 1px rgb(255 255 255 / ${c.border*.0052}), inset 0 -1px 1px rgb(189 225 255 / ${c.border*.003}),
      0 5px 10px rgb(0 0 0 / ${c.panelShadow*.00267}), 0 22px 58px rgb(0 0 0 / ${c.panelShadow*.008})`,
  } as CSSProperties
}
