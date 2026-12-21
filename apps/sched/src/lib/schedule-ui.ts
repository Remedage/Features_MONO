import type { EventInput, ScheduleKind } from '../api/client.ts'

export const DEFAULT_TIME_ZONE = 'Africa/Lagos'
export const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const DURATIONS = [15, 30, 45, 60, 90, 120, 180]
export const KINDS: Record<ScheduleKind, string> = {
  appointment: 'Patient visit',
  procedure: 'Procedure',
  medication: 'Medication',
}

export function minutesSinceMidnight(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${rest} min`
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`
}

export function timeLabel(hour: number) {
  if (hour === 0) return '12 AM'
  if (hour === 12) return '12 PM'
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`
}

export function createBlankDraft(date: string, timeZone: string): EventInput {
  return {
    title: '',
    notes: '',
    kind: 'appointment',
    categoryId: null,
    localDate: date,
    localTime: '09:00',
    timeZone,
    fold: 0,
    durationMinutes: 30,
    patientIds: [],
  }
}
