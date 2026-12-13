import { useLayoutEffect, useRef } from 'react'
import type { AtlasScene } from '../render/AtlasScene'
import type { Box } from '../render/labelPlacement'
import type { Lens } from '../render/OpticalGlass'
import type { Appearance } from './appearance'

// Gentpan lg-segmented spring. Keep the DOM lens alive across lazy graph
// changes and give each new WebGL scene the same position and deformation.
export function useSelectionLens(movies: boolean, {optical, spring: response = 50, stretch: amount = 50}: Appearance) {
  const ref = useRef<HTMLElement>(null)
  const spring = useRef({x:Number(movies),v:0})
  useLayoutEffect(() => {
    const nav = ref.current
    if (!nav) return
    if (!optical) { spring.current = {x:Number(movies),v:0}; return }
    const style = nav.style
    const emit = () => nav.dispatchEvent(new Event('lensmove'))
    const state = spring.current
    const target = Number(movies)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) { state.x = target; state.v = 0 }
    let last = performance.now(), frame = 0
    function step(now: number) {
      // Closed-form damped spring. Preserve velocity when the target
      // reverses and advance by elapsed time even after a dropped frame.
      const dt = Math.max(0, now-last)/1000 * (.5+response/100)
      last = Math.max(now,last)
      const x = state.x-target
      const omega = Math.sqrt(380-14*14)
      const decay = Math.exp(-14*dt)
      const c = Math.cos(omega*dt), s = Math.sin(omega*dt)/omega
      state.x = target + decay*(x*c + (state.v+14*x)*s)
      state.v = decay*(state.v*c - (14*state.v+380*x)*s)
      if (Math.abs(state.x-target)<.001 && Math.abs(state.v)<.01) {
        state.x = target
        state.v = 0
      } else frame = requestAnimationFrame(step)
      const stretch = Math.min(.11,Math.abs(state.v)*.02)*amount/50
      style.setProperty('--slide',state.x*100+'%')
      style.setProperty('--stretch',String(1+stretch))
      style.setProperty('--squish',String(1-.6*stretch))
      emit()
    }
    step(last + (state.x === target ? 0 : 10))
    return () => cancelAnimationFrame(frame)
  },[movies,optical,response,amount])
  return ref
}

// Cache geometry at layout changes, never during orbit or spring animation.
export function watchOverlays(host: HTMLElement, scene: AtlasScene, glass: Appearance) {
  const root = host.closest('.universe')!
  const nav = root.querySelector<HTMLElement>('.modes')!
  const reduced = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)')
  const controls = '.modes,.trail-launch,.discovery-tools,.zoom-tools,.map-tools,.query[aria-hidden="false"]'
  const panels = '.brand,.inspector,.exploration-guide,.route,.secondary-tools:popover-open'
  let frame = 0
  let boxes: Box[] = [], lenses: Lens[] = []
  let segment: Box | undefined
  function sync(event?: Event) {
    root.toggleAttribute('data-lenses',!!glass.optical && !reduced.matches)
    const lens = lenses.find(l => l.segmented)
    if (lens && segment) {
      const {x,y,r,b} = segment
      const slide = parseFloat(nav.style.getPropertyValue('--slide'))/100 || 0
      const dx = (r-x)*(Number(nav.style.getPropertyValue('--stretch'))-1)/2
      const dy = (b-y)*(Number(nav.style.getPropertyValue('--squish'))-1)/2
      lens.inner = {x:x+slide*(r-x)-dx,r:r+slide*(r-x)+dx,y:y-dy,b:b+dy}
    }
    if (event && lens && !reduced.matches) return scene.moveLens(lens)
    scene.setOverlays(boxes,lenses,glass.optical && !reduced.matches ? glass : undefined)
  }
  function measure() {
    frame = 0
    const {left,top} = host.getBoundingClientRect()
    function bounds(el: Element) {
      const rect = el.getBoundingClientRect()
      return {x:rect.left-left, y:rect.top-top, r:rect.right-left, b:rect.bottom-top}
    }
    lenses = []
    boxes = []
    for (const el of root.querySelectorAll(controls+','+panels)) {
      const box = bounds(el)
      if (box.r <= box.x || box.b <= box.y) continue
      boxes.push(box)
      if (glass.optical && el === nav) {
        segment = bounds(nav.querySelector('button')!)
        lenses.push({...box,segmented:true})
      } else if (glass.optical && el.matches('.discovery-tools')) {
        lenses.push({...box,inner:bounds(el.querySelector('.discover-control')!)})
      } else if (glass.optical && el.matches(controls)) {
        lenses.push(box)
      }
    }
    sync()
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(measure) }
  const sizes = new ResizeObserver(schedule)
  function refresh() {
    sizes.disconnect()
    sizes.observe(host)
    root.querySelectorAll(controls+','+panels+',.query').forEach(el => sizes.observe(el))
    schedule()
  }
  const tree = new MutationObserver(refresh)
  tree.observe(root,{childList:true})
  const content = root.querySelector('.atlas-content')
  if (content) tree.observe(content,{childList:true})
  // Search keeps its text between keystrokes. Hiding it can leave its size unchanged.
  const query = root.querySelector('.query')
  if (query) tree.observe(query, { attributeFilter: ['aria-hidden'] })
  nav.addEventListener('lensmove',sync)
  reduced.addEventListener('change',schedule)
  root.addEventListener('toggle',refresh,true)
  root.addEventListener('transitionend',schedule,true)
  refresh()
  return () => {
    root.removeAttribute('data-lenses')
    sizes.disconnect()
    tree.disconnect()
    nav.removeEventListener('lensmove',sync)
    reduced.removeEventListener('change',schedule)
    root.removeEventListener('toggle',refresh,true)
    root.removeEventListener('transitionend',schedule,true)
    cancelAnimationFrame(frame)
  }
}
