import type { CalendarTab } from '../../types/scheduler.ts'

type CalendarToolbarProps = {
  view: CalendarTab
  monthLabel: string
  periodLabel: string
  onMove: (amount: number) => void
  onToday: () => void
  onViewChange: (view: CalendarTab) => void
}

export function CalendarToolbar({ view, monthLabel, periodLabel, onMove, onToday, onViewChange }: CalendarToolbarProps) {
  const heading = view === 'month' ? monthLabel : periodLabel

  return (
    <div className="calendar-toolbar">
      <div className="period-controls">

        <button className="icon-button" aria-label="Previous period" onClick={() => onMove(-1)}>‹</button>
        <button className="icon-button" aria-label="Next period" onClick={() => onMove(1)}>›</button>
        <button className="today-button" onClick={onToday}>Today</button>
        <h2>{heading}</h2>
      </div>
      <div className="view-switch" role="group" aria-label="Choose calendar view">
        <button className={view === 'month' ? 'selected' : ''} aria-pressed={view === 'month'} onClick={() => onViewChange('month')}>Month</button>
        <button className={view === 'week' ? 'selected' : ''} aria-pressed={view === 'week'} onClick={() => onViewChange('week')}>Week</button>
        <button className={view === 'upcoming' ? 'selected' : ''} aria-pressed={view === 'upcoming'} onClick={() => onViewChange('upcoming')}>List</button>
      </div>
    </div>
  )
}
