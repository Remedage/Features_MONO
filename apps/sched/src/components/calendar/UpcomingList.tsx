import type { ScheduleCategory, ScheduleEvent } from '../../api/client.ts'
import { formatDateKey, formatEventTime } from '../../api/schedule.ts'
import type { EventPlacement } from '../../types/scheduler.ts'
import { KINDS, formatDuration } from '../../lib/schedule-ui.ts'

type UpcomingListProps = {
  events: EventPlacement[]
  todayKey: string
  timeZone: string
  categoryById: Map<string, ScheduleCategory>
  onEditEvent: (event: ScheduleEvent) => void
  onCreateEvent: () => void
}

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
}

export function UpcomingList({ events, todayKey, timeZone, categoryById, onEditEvent, onCreateEvent }: UpcomingListProps) {
  return (
    <div className="upcoming-view">
      {events.length ? events.map(({ event, date }) => {
        const category = event.categoryId ? categoryById.get(event.categoryId) ?? event.category : event.category
        const isPast = date < todayKey
        return (
          <button className={`upcoming-event ${isPast ? 'past-event' : ''}`} key={event.id} disabled={isPast} onClick={() => onEditEvent(event)}>
            <span className="event-color" style={{ backgroundColor: category?.color ?? '#8b9994' }} />
            <span className="upcoming-date"><strong>{formatDateKey(date, { weekday: 'short' })}</strong><span>{formatDateKey(date, { month: 'short', day: 'numeric' })}</span></span>
            <span className="upcoming-copy"><strong>{event.title}</strong><span>{formatEventTime(event, timeZone)} · {event.kind ? KINDS[event.kind] : 'Event'} · {formatDuration(event.durationMinutes)}</span></span>
            <span className="upcoming-patients">{event.patients.map((patient, index) => <i key={patient.id} className={`avatar-tone-${index % 4}`} title={patient.displayName}>{initials(patient.displayName)}</i>)}</span>
            <span className="upcoming-arrow" aria-hidden="true">↗</span>
          </button>
        )
      }) : (
        <div className="empty-state"><span className="empty-icon">✳</span><strong>No appointments found</strong><p>Adjust your search or patient filters, or add a scheduled event.</p><button className="text-button" onClick={onCreateEvent}>＋ Schedule an event</button></div>
      )}
    </div>
  )
}
