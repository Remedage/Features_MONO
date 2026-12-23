import type { Dispatch, SetStateAction } from 'react'
import { TIME_ZONES } from '../../api/schedule.ts'

type ScheduleHeaderProps = {
  search: string
  onSearchChange: Dispatch<SetStateAction<string>>
  timeZone: string
  onTimeZoneChange: Dispatch<SetStateAction<string>>
  hospitalName: string
}

export function ScheduleHeader({
  search,
  onSearchChange,
  timeZone,
  onTimeZoneChange,
  hospitalName,
}: ScheduleHeaderProps) {
  return (
    <header className="topbar">
      <div className="hospital-calendar-label"><span>Hospital schedule</span><strong>{hospitalName}</strong></div>
      <div className="topbar-actions">
        <label className="search-box">
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search schedule" placeholder="Patient or appointment" value={search} onChange={(event) => onSearchChange(event.target.value)} />
        </label>
        <div className="timezone-picker">
          <span aria-hidden="true">◷</span>
          <select aria-label="Display time zone" value={timeZone} onChange={(event) => onTimeZoneChange(event.target.value)}>
            {TIME_ZONES.map((zone) => <option value={zone.value} key={zone.value}>{zone.label}</option>)}
          </select>
        </div>
      </div>
    </header>
  )
}
