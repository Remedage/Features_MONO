type ScheduleOverviewProps = {
  eventCount: number
  scheduledMinutes: number
  patientCount: number
  procedureCount: number
}

export function ScheduleOverview({ eventCount, scheduledMinutes, patientCount, procedureCount }: ScheduleOverviewProps) {
  const scheduledHours = scheduledMinutes / 60
  const hoursLabel = Number.isInteger(scheduledHours) ? scheduledHours : scheduledHours.toFixed(1)

  return (
    <section className="stats-row" aria-label="Schedule overview">
      <div className="stat-card">
        <span className="stat-icon calendar-stat" aria-hidden="true">▦</span>
        <div><span className="stat-label">THIS WEEK</span><strong>{eventCount}<small> events</small></strong></div>
      </div>
      <div className="stat-card">
        <span className="stat-icon clock-stat" aria-hidden="true">◷</span>
        <div><span className="stat-label">TIME SCHEDULED</span><strong>{hoursLabel}<small> hrs</small></strong></div>
      </div>
      <div className="stat-card">
        <span className="stat-icon days-stat" aria-hidden="true">✓</span>
        <div><span className="stat-label">PATIENTS</span><strong>{patientCount}<small> this week</small></strong></div>
      </div>
      <div className="week-note"><span aria-hidden="true">✧</span><span>{procedureCount} procedure{procedureCount === 1 ? '' : 's'} scheduled this week</span></div>
    </section>
  )
}
