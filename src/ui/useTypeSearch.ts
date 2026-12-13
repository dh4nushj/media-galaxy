import { useEffect, useRef, useState } from 'react'
import type { SearchIndex } from '../graph/search'

const NAVIGATE_MS = 180
const DISPLAY_MS = 950
const BUFFER_MS = 5000

export function useTypeSearch(
  index: SearchIndex,
  context: string | null,
  onMatch: (id: string) => void,
  onFinish: (id: string | null, text: string, confirmedChoice: boolean) => boolean,
  onEscape: () => void,
) {
  const [display, setDisplay] = useState({ text: '', visible: false })
  const [choice, setChoice] = useState<{ id: string; position: number; count: number } | null>(null)
  const cycle = useRef<(delta: number) => void>(() => {})
  const confirm = useRef<() => void>(() => {})
  const inputRef = useRef<HTMLInputElement>(null)
  const callbacks = useRef({ onMatch, onFinish, onEscape })
  useEffect(() => {
    callbacks.current = { onMatch, onFinish, onEscape }
  }, [onMatch, onFinish, onEscape])
  useEffect(() => {
    const input = inputRef.current
    let buffer = '', last: string | null = null, composing = false
    let matches: string[] = [], position = 0, matchedText: string | null = null
    let faded = false, restartAt = 0
    let navigation = 0, visibility = 0, expiration = 0
    const stopTimers = () => {
      clearTimeout(navigation)
      clearTimeout(visibility)
      clearTimeout(expiration)
    }
    const hide = () => {
      faded = true
      setDisplay(d => ({ ...d, visible: false }))
    }
    const clear = () => {
      stopTimers()
      matchedText = null
      matches = []
      setChoice(null)
      buffer = ''
      last = null
      restartAt = 0
      if (input) input.value = ''
      hide()
    }
    clear()
    if (context === null) return
    const nativeActive = () => !!input && document.activeElement === input
    const editable = (target: EventTarget | null) => target instanceof HTMLElement &&
      (target.isContentEditable || !!target.closest('input,textarea,select,[role="textbox"]'))
    const navigate = () => {
      if (matchedText !== buffer) {
        matches = index.candidates(buffer)
        if (!matches.length && restartAt) {
          const fresh = buffer.slice(restartAt)
          matches = index.candidates(fresh)
          if (matches.length) {
            buffer = fresh
            restartAt = 0
            setDisplay({ text: buffer, visible: true })
          }
        }
        matchedText = buffer
        position = 0
      }
      const id = matches[position] ?? null
      setChoice(matches.length > 1 ? { id, position, count: matches.length } : null)
      if (id && id !== last) callbacks.current.onMatch(id)
      last = id
      return id
    }
    const settle = (explicit = false) => {
      if (matches.length > 1 && !explicit) {
        visibility = window.setTimeout(hide, 2600)
        return
      }
      const handled = callbacks.current.onFinish(last, buffer, explicit && matches.length > 1)
      if (handled || last) hide()
      else {
        setDisplay({ text: 'No match', visible: true })
        visibility = window.setTimeout(hide, 550)
      }
    }
    const update = (value: string) => {
      stopTimers()
      if (!nativeActive() && faded && buffer && value.startsWith(buffer) && /^\S/.test(value.slice(buffer.length))) {
        restartAt = buffer.length
      }
      if (value.length <= restartAt) restartAt = 0
      faded = false
      buffer = value.slice(0, 80)
      setChoice(null)
      if (!buffer) return clear()
      setDisplay({ text: buffer, visible: true })
      navigation = window.setTimeout(navigate, NAVIGATE_MS)
      visibility = window.setTimeout(settle, DISPLAY_MS)
      if (!nativeActive()) expiration = window.setTimeout(clear, BUFFER_MS)
    }
    cycle.current = delta => {
      if (!buffer) return
      navigate()
      if (matches.length < 2) return
      stopTimers()
      position = (position + delta + matches.length) % matches.length
      navigate()
      faded = false
      setDisplay({ text: buffer, visible: true })
      visibility = window.setTimeout(hide, 3000)
      if (!nativeActive()) expiration = window.setTimeout(clear, BUFFER_MS)
    }
    confirm.current = () => {
      navigate()
      settle(true)
      clear()
      input?.blur()
    }
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || composing) return
      if (e.target !== input && editable(e.target)) return
      if (e.key === 'Escape' && document.getElementById('secondary-tools')?.matches(':popover-open')) return
      if (buffer && matches.length > 1 && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault()
        cycle.current(e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1)
        return
      }
      if ((buffer || nativeActive()) && e.key === 'Enter') {
        e.preventDefault()
        confirm.current()
        return
      }
      if (e.key === 'Escape') {
        if ((!buffer || faded) && !nativeActive()) {
          clear()
          callbacks.current.onEscape()
          return
        }
        e.preventDefault()
        if (buffer) navigate()
        clear()
        input?.blur()
        return
      }
      if (nativeActive()) return // The input event includes paste, deletion and soft-keyboard edits.
      if (e.key === 'Backspace' && buffer) {
        e.preventDefault()
        update(Array.from(buffer).slice(0, -1).join(''))
      } else if (Array.from(e.key).length === 1 && (buffer || e.key !== ' ')) {
        e.preventDefault()
        update(buffer + e.key)
      }
    }
    const start = (e: CompositionEvent) => {
      if (e.target === input || !editable(e.target)) {
        composing = true
        stopTimers()
      }
    }
    const end = (e: CompositionEvent) => {
      if (!composing) return
      composing = false
      update(input && e.target === input ? input.value : buffer + e.data)
    }
    const edit = () => { if (input && !composing) update(input.value) }
    const pointer = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.search-choices')) return
      if (e.target === input) return
      if (nativeActive()) input?.blur()
      else if (buffer) clear()
    }
    const blur = () => { composing = false; clear() }
    input?.addEventListener('input', edit)
    input?.addEventListener('blur', blur)
    window.addEventListener('pointerdown', pointer, true)
    window.addEventListener('keydown', key)
    window.addEventListener('compositionstart', start)
    window.addEventListener('compositionend', end)
    return () => {
      stopTimers()
      input?.removeEventListener('input', edit)
      input?.removeEventListener('blur', blur)
      window.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('compositionstart', start)
      window.removeEventListener('compositionend', end)
    }
  }, [context, index])
  return { ...display, inputRef, choice, cycle, confirm }
}
