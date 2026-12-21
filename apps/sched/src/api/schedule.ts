export type ZonedDateTime = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

export type WallTimeRecord = {
  localDate: string
  localTime: string
  timeZone: string
  fold?: number
}

export const TIME_ZONES = [
  { value: 'Africa/Lagos', label: 'Lagos (WAT)' },
  { value: 'Europe/London', label: 'London' },
  { value: 'America/New_York', label: 'New York' },
  { value: 'America/Los_Angeles', label: 'Los Angeles' },
  { value: 'Asia/Dubai', label: 'Dubai' },
]

export function dateKeyInTimeZone(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function currentDateKey(timeZone: string) {
  return dateKeyInTimeZone(new Date(), timeZone)
}

export function addDaysToDateKey(key: string, amount: number) {
  const [year, month, day] = key.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day, 12))
  date.setUTCDate(date.getUTCDate() + amount)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function addMonthsToDateKey(key: string, amount: number) {
  const [year, month, day] = key.split('-').map(Number)
  const targetMonth = new Date(Date.UTC(year, month - 1 + amount, 1, 12))
  const lastDay = new Date(Date.UTC(targetMonth.getUTCFullYear(), targetMonth.getUTCMonth() + 1, 0, 12)).getUTCDate()
  targetMonth.setUTCDate(Math.min(day, lastDay))
  return `${targetMonth.getUTCFullYear()}-${String(targetMonth.getUTCMonth() + 1).padStart(2, '0')}-${String(targetMonth.getUTCDate()).padStart(2, '0')}`
}

export function getWeekDateKeys(key: string) {
  const date = new Date(`${key}T12:00:00Z`)
  const daysFromMonday = (date.getUTCDay() + 6) % 7
  const monday = addDaysToDateKey(key, -daysFromMonday)
  return Array.from({ length: 7 }, (_, index) => addDaysToDateKey(monday, index))
}

export function getMonthDateKeys(key: string) {
  const [year, month] = key.split('-').map(Number)
  const firstOfMonth = `${year}-${String(month).padStart(2, '0')}-01`
  const lastDay = new Date(Date.UTC(year, month, 0, 12)).getUTCDate()
  const lastOfMonth = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  const firstGridDate = getWeekDateKeys(firstOfMonth)[0]
  const lastGridDate = getWeekDateKeys(lastOfMonth)[6]
  const dates = [firstGridDate]
  while (dates[dates.length - 1] < lastGridDate) {
    dates.push(addDaysToDateKey(dates[dates.length - 1], 1))
  }
  return dates
}

export function formatDateKey(key: string, options: Intl.DateTimeFormatOptions) {
  const [year, month, day] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day, 12)))
}

function zonedParts(instant: Date, timeZone: string): ZonedDateTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
  }
}

function sameWallTime(first: ZonedDateTime, second: ZonedDateTime) {
  return first.year === second.year
    && first.month === second.month
    && first.day === second.day
    && first.hour === second.hour
    && first.minute === second.minute
}

export function wallTimeCandidates(date: string, time: string, timeZone: string) {
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const expected = { year, month, day, hour, minute }
  const expectedAsUtc = Date.UTC(year, month - 1, day, hour, minute)
  let candidate = expectedAsUtc

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const shown = zonedParts(new Date(candidate), timeZone)
    const shownAsUtc = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute)
    const difference = expectedAsUtc - shownAsUtc
    if (difference === 0) break
    candidate += difference
  }

  if (!sameWallTime(zonedParts(new Date(candidate), timeZone), expected)) {
    throw new RangeError(`That local time does not exist in ${timeZone} because of a daylight-saving change.`)
  }

  const matches = new Set([candidate])
  for (const offset of [-120, -90, -60, -30, 30, 60, 90, 120]) {
    const alternative = candidate + offset * 60_000
    if (sameWallTime(zonedParts(new Date(alternative), timeZone), expected)) matches.add(alternative)
  }
  return [...matches].sort((first, second) => first - second).map((instant) => new Date(instant))
}

export function wallTimeToInstant(date: string, time: string, timeZone: string, fold = 0) {
  const candidates = wallTimeCandidates(date, time, timeZone)
  return candidates[Math.min(fold, candidates.length - 1)]
}

export function eventTimeInZone(event: WallTimeRecord, displayTimeZone: string): ZonedDateTime {
  return zonedParts(wallTimeToInstant(event.localDate, event.localTime, event.timeZone, event.fold ?? 0), displayTimeZone)
}

export function formatEventTime(event: WallTimeRecord, displayTimeZone: string) {
  const instant = wallTimeToInstant(event.localDate, event.localTime, event.timeZone, event.fold ?? 0)
  return new Intl.DateTimeFormat('en', {
    timeZone: displayTimeZone,
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(instant)
}

export function timeZoneLabel(timeZone: string) {
  return new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'short' })
    .formatToParts(new Date())
    .find((part) => part.type === 'timeZoneName')?.value ?? timeZone
}
