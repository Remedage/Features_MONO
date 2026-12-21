import { useEffect, type ReactNode } from 'react'
import { formatDateKey } from '../../api/schedule.ts'

type DayViewDialogProps = {
  date: string
  children: ReactNode
  closeOnEscape?: boolean
  onClose: () => void
}

export function DayViewDialog({ date, children, closeOnEscape = true, onClose }: DayViewDialogProps) {
  useEffect(() => {
    if (!closeOnEscape) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeOnEscape, onClose])

  return (
    <div className="day-view-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="day-view-dialog" role="dialog" aria-modal="true" aria-labelledby="day-view-title">
        <header className="day-view-header">
          <div>
            <span className="day-view-eyebrow">DAILY SCHEDULE</span>
            <h2 id="day-view-title">{formatDateKey(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h2>
          </div>
          <button className="modal-close" aria-label="Close day view" onClick={onClose}>×</button>
        </header>
        {children}
      </section>
    </div>
  )
}
