import { ChevronDown, ChevronUp } from 'lucide-react'
import { useRef, type PointerEvent } from 'react'

export type SheetState = 'collapsed' | 'half' | 'expanded'
const stops: SheetState[] = ['collapsed', 'half', 'expanded']

export function InspectorSheetControls({ state, onChange, bodyId, context }: {
  state: SheetState
  onChange: (state: SheetState) => void
  bodyId: string
  context: string
}) {
  const handle = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ id: number; y: number; height: number; sheet: HTMLElement } | null>(null)
  const suppressClick = useRef(false)
  const step = (direction: number) => onChange(stops[Math.max(0, Math.min(2, stops.indexOf(state) + direction))])

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return
    const sheet = event.currentTarget.closest('aside')!
    drag.current = { id: event.pointerId, y: event.clientY, height: sheet.offsetHeight, sheet }
    suppressClick.current = false
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current
    if (active?.id !== event.pointerId) return
    const dy = active.y - event.clientY
    if (Math.abs(dy) < 6 && !suppressClick.current) return
    suppressClick.current = true
    active.sheet.dataset.dragging = ''
    active.sheet.style.setProperty('--drag-height', active.height + dy + 'px')
  }
  function finish(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const active = drag.current
    if (active?.id !== event.pointerId) return
    drag.current = null
    delete active.sheet.dataset.dragging
    active.sheet.style.removeProperty('--drag-height')
    const dy = active.y - event.clientY
    if (commit && Math.abs(dy) >= 28) {
      suppressClick.current = true
      step(Math.sign(dy))
    }
  }
  const down = state === 'expanded'
  return <div className="sheet-controls">
    <button ref={handle} className="sheet-handle" aria-controls={bodyId}
      aria-describedby={bodyId + '-context'} aria-expanded={state !== 'collapsed'}
      aria-label={down ? 'Collapse to half sheet' : state === 'half' ? 'Show full details' : 'Expand details'}
      onPointerDown={start} onPointerMove={move} onPointerUp={e => finish(e, true)}
      onLostPointerCapture={e => finish(e, false)} onPointerCancel={e => finish(e, false)}
      onClick={e => {
        if (!e.detail || !suppressClick.current) step(down ? -1 : 1)
        suppressClick.current = false
      }}>
      <span id={bodyId + '-context'} className="eyeline"><i />{context}</span>
      {down ? <ChevronDown /> : <ChevronUp />}
    </button>
    {state === 'half' && <button className="sheet-fold" aria-controls={bodyId} aria-label="Collapse details"
      onClick={() => { onChange('collapsed'); handle.current?.focus({ preventScroll: true }) }}><ChevronDown /></button>}
  </div>
}
