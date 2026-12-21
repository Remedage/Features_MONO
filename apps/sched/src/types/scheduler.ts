import type { ScheduleEvent } from '../api/client.ts'

export type View = 'month' | 'upcoming' | 'messages'
export type CalendarTab = 'month' | 'week' | 'upcoming'

export type EventPlacement = {
  event: ScheduleEvent
  date: string
  time: string
}
