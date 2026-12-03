import { useRef, useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog className="catalog-sheet" aria-label={title} ref={ref} onCancel={onClose}>
      <header className="catalog-heading">
        <h2>{title}</h2>
        <button autoFocus type="button" className="sheet-close" aria-label="Close" onClick={onClose}><X /></button>
      </header>
      {children}
    </dialog>
  )
}
