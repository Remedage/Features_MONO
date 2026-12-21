import type { ScheduleCategory } from '../../api/client.ts'
import { formatDateKey } from '../../api/schedule.ts'
import type { EventPlacement } from '../../types/scheduler.ts'
import { WEEKDAY_LABELS } from '../../lib/schedule-ui.ts'

type MonthCalendarProps = {
  dates: string[]
  selectedDate: string
  todayKey: string
  eventsByDate: Map<string, EventPlacement[]>
  categoryById: Map<string, ScheduleCategory>
  onSelectDate: (date: string) => void
}

export function MonthCalendar({ dates, selectedDate, todayKey, eventsByDate, categoryById, onSelectDate }: MonthCalendarProps) {
  return (
    <div className="month-calendar">
      <div className="month-weekdays" aria-hidden="true">
        {WEEKDAY_LABELS.map((day) => <span className="month-weekday" key={day}>{day}</span>)}
      </div>
      <div className={`month-grid ${dates.length > 35 ? 'six-week-month' : 'five-week-month'}`}>
        {dates.map((date) => {
          const dayEvents = [...(eventsByDate.get(date) ?? [])].sort((first, second) => first.time.localeCompare(second.time))
          const isCurrentMonth = date.slice(0, 7) === selectedDate.slice(0, 7)
          const isToday = date === todayKey
          const isPast = date < todayKey
          const classes = ['month-day-cell', !isCurrentMonth && 'outside-month', isToday && 'today', date === selectedDate && 'selected-date', isPast && 'past-day'].filter(Boolean).join(' ')
          return (
            <button
              className={classes}
              key={date}
              type="button"
              onClick={() => onSelectDate(date)}
              aria-label={`${isPast ? 'View past day, read only: ' : 'Open '}${formatDateKey(date, { weekday: 'long', month: 'long', day: 'numeric' })} hour view${dayEvents.length ? ` with ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}` : ''}`}
              aria-pressed={date === selectedDate}
            >
              <span className="month-day-top">
                <strong className="month-day-number">{formatDateKey(date, { day: 'numeric' })}</strong>
                {isToday && <span className="month-today-tag">Today</span>}
              </span>
              <span className="month-day-events">
                {dayEvents.slice(0, 2).map(({ event, time }) => {
                  const category = event.categoryId ? categoryById.get(event.categoryId) ?? event.category : event.category
                  const categoryColor = category?.color ?? '#87938a'
                  const kindLabel = event.kind === 'appointment'
                    ? 'Visit'
                    : event.kind === 'procedure'
                      ? 'Proc.'
                      : event.kind === 'medication'
                        ? 'Med.'
                        : 'Event'
                  const fullKindLabel = event.kind === 'appointment'
                    ? 'Patient visit'
                    : event.kind === 'procedure'
                      ? 'Procedure'
                      : event.kind === 'medication'
                        ? 'Medication'
                        : 'One-off event'
                  return (
                    <span
                      className={`month-event-preview month-event-tile ${event.kind ?? 'uncategorized'}`}
                      key={event.id}
                      title={`${event.title} · ${time} · ${fullKindLabel} · ${category?.name ?? 'No category'}`}
                      style={{ borderLeftColor: categoryColor, backgroundColor: `${categoryColor}18` }}
                    >
                      <i style={{ backgroundColor: categoryColor }} />
                      <span className="month-event-time">{time}</span>
                      <strong className="month-event-title">{event.title}</strong>
                      <small className="month-event-kind">{kindLabel}</small>
                    </span>
                  )
                })}
                {dayEvents.length > 2 && <span className="month-more">+{dayEvents.length - 2} more</span>}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
