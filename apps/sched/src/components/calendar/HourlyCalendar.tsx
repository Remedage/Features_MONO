import { useEffect, useRef } from 'react'
import type { Patient, ScheduleCategory, ScheduleEvent } from '../../api/client.ts'
import { formatDateKey, formatEventTime, timeZoneLabel } from '../../api/schedule.ts'
import type { EventPlacement } from '../../types/scheduler.ts'
import { HOURS, minutesSinceMidnight, timeLabel } from '../../lib/schedule-ui.ts'

type HourlyCalendarProps = {
  dates: string[]
  isDayView: boolean
  isExpandedView?: boolean
  selectedDate: string
  focusHour?: number
  todayKey: string
  timeZone: string
  events: EventPlacement[]
  categoryById: Map<string, ScheduleCategory>
  search: string
  visiblePatientIds: Set<string>
  patients: Patient[]
  onSelectDate: (date: string) => void
  onEditEvent: (event: ScheduleEvent) => void
  onCreateEvent: (date: string) => void
}

function staggerEvents(events: EventPlacement[]) {
  return events.map((placement, index) => {
    const currentStart = minutesSinceMidnight(placement.time)
    const overlappingEarlierEvents = events.slice(0, index).filter((earlier) => {
      const earlierStart = minutesSinceMidnight(earlier.time)
      return earlierStart < currentStart + placement.event.durationMinutes
        && currentStart < earlierStart + earlier.event.durationMinutes
    }).length
    return { ...placement, visualOffsetMinutes: overlappingEarlierEvents * 15 }
  })
}

export function HourlyCalendar({
  dates,
  isDayView,
  isExpandedView = false,
  selectedDate,
  focusHour,
  todayKey,
  timeZone,
  events,
  categoryById,
  search,
  visiblePatientIds,
  patients,
  onSelectDate,
  onEditEvent,
  onCreateEvent,
}: HourlyCalendarProps) {
  const calendarScrollRef = useRef<HTMLDivElement>(null)
  const dateSignature = dates.join('|')
  const usesExpandedScale = isDayView || isExpandedView
  const hourHeight = isExpandedView ? 240 : isDayView ? 72 : 48
  const dayHeight = HOURS.length * hourHeight

  useEffect(() => {
    if (focusHour === undefined) return
    if (calendarScrollRef.current) calendarScrollRef.current.scrollTop = focusHour * hourHeight
  }, [dateSignature, focusHour, hourHeight])

  return (
    <div className="calendar-scroll" ref={calendarScrollRef}>
      <div className={`calendar-days ${isDayView ? 'single-day' : ''}`}>
        <div className="calendar-heading-row">
          <div className="timezone-label">{timeZoneLabel(timeZone)}</div>
          {dates.map((date) => {
            const isToday = date === todayKey
            const isPast = date < todayKey
            return (
              <button
                className={`day-heading ${isToday ? 'is-today' : ''} ${date === selectedDate ? 'is-selected' : ''} ${isPast ? 'past-day' : ''}`}
                key={date}
                onClick={() => onSelectDate(date)}
                aria-pressed={isDayView && date === selectedDate}
                aria-label={`${isPast ? 'View past day, read only: ' : 'Show '}${formatDateKey(date, { weekday: 'long', month: 'long', day: 'numeric' })}`}
              >
                <span>{formatDateKey(date, { weekday: 'short' })}</span>
                <strong>{formatDateKey(date, { day: 'numeric' })}</strong>
                {isToday && <i>Today</i>}
              </button>
            )
          })}
        </div>

        <div className="calendar-body">
          <div className="time-axis" aria-hidden="true">
            {HOURS.map((hour) => <div className="time-label" key={hour}>{timeLabel(hour)}</div>)}
          </div>
          {dates.map((date) => {
            const isPast = date < todayKey
            const dayEvents = events.filter((item) => item.date === date).sort((first, second) => first.time.localeCompare(second.time))
            const staggeredEvents = staggerEvents(dayEvents)
            return (
              <div className={`day-track ${date === todayKey ? 'today-track' : ''} ${isPast ? 'past-day-track' : ''}`} key={date}>
                {HOURS.map((hour) => <div className="hour-slot" key={hour} />)}
                {staggeredEvents.map(({ event, time, visualOffsetMinutes }) => {
                  const category = event.categoryId ? categoryById.get(event.categoryId) ?? event.category : event.category
                  const categoryColor = category?.color ?? '#8b9994'
                  const top = minutesSinceMidnight(time) / 60 * hourHeight
                  const staggerOffset = visualOffsetMinutes / 60 * hourHeight
                  const boundedTop = Math.min(Math.max(top + staggerOffset, 0), dayHeight - 26)
                  const minimumHeight = isDayView ? 36 : 25
                  const height = isExpandedView
                    ? Math.min(60, dayHeight - boundedTop)
                    : Math.min(Math.max(event.durationMinutes / 60 * hourHeight - 4, minimumHeight), dayHeight - boundedTop)
                  return (
                    <button
                      className={`calendar-event ${event.kind ?? 'uncategorized'}`}
                      key={event.id}
                      disabled={isPast}
                      style={{ top: `${boundedTop}px`, height: `${height}px`, borderLeftColor: categoryColor, backgroundColor: `${categoryColor}20` }}
                      onClick={() => onEditEvent(event)}
                      aria-label={`${event.title}, ${formatEventTime(event, timeZone)}, ${event.patients.map((patient) => patient.displayName).join(', ')}`}
                    >
                      <strong>{event.title}</strong>
                      {!isExpandedView && <span>{formatEventTime(event, timeZone)}</span>}
                      {(isExpandedView || height > (usesExpandedScale ? 54 : 48)) && <small>{event.patients.map((patient) => patient.displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()).join(' · ')}</small>}
                    </button>
                  )
                })}
                {dayEvents.length === 0 && (
                  isPast
                    ? <div className="empty-day-action past-day-notice">Past day · read only</div>
                    : search.trim() || (visiblePatientIds.size > 0 && visiblePatientIds.size < patients.length)
                    ? <div className="empty-day-action search-empty-day">No matching events</div>
                    : <button className="empty-day-action" onClick={() => onCreateEvent(date)}><span>＋</span> Add to this day</button>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
