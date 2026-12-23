import type { FormEvent } from 'react'
import type { Patient, ScheduleCategory, User } from '../../api/client.ts'
import type { View } from '../../types/scheduler.ts'

type ScheduleSidebarProps = {
  user: User
  view: View
  isCollapsed: boolean
  isDayViewOpen: boolean
  isWeekViewOpen: boolean
  selectedDayCount: number
  patients: Patient[]
  categories: ScheduleCategory[]
  visiblePatientIds: Set<string>
  showPatientForm: boolean
  newPatientName: string
  patientError: string
  onViewChange: (view: View) => void
  onToggleSidebar: () => void
  onOpenToday: () => void
  onOpenWeek: () => void
  onTogglePatient: (patientId: string) => void
  onPatientSubmit: (event: FormEvent<HTMLFormElement>) => void
  onPatientNameChange: (name: string) => void
  onBeginPatient: () => void
  onCancelPatient: () => void
  onImportPatients: () => void
  onSignOut: () => void
}

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
}

export function ScheduleSidebar({
  user,
  view,
  isCollapsed,
  isDayViewOpen,
  isWeekViewOpen,
  selectedDayCount,
  patients,
  categories,
  visiblePatientIds,
  showPatientForm,
  newPatientName,
  patientError,
  onViewChange,
  onToggleSidebar,
  onOpenToday,
  onOpenWeek,
  onTogglePatient,
  onPatientSubmit,
  onPatientNameChange,
  onBeginPatient,
  onCancelPatient,
  onImportPatients,
  onSignOut,
}: ScheduleSidebarProps) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand-row">
        <a className="brand" href="/" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark" aria-hidden="true"><span /></span>
          <span className="brand-name">remedage<span>care schedule</span></span>
        </a>
        <button type="button" className="sidebar-collapse-button" aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={onToggleSidebar}>
          <span aria-hidden="true">{isCollapsed ? '»' : '«'}</span>
        </button>
      </div>

      <div className="sidebar-section-label">SCHEDULE</div>
      <nav className="main-nav" aria-label="Schedule views">
        <button type="button" aria-label="Month calendar" title="Month calendar" className={view === 'month' && !isDayViewOpen && !isWeekViewOpen ? 'nav-item active' : 'nav-item'} onClick={() => onViewChange('month')}>
          <span className="nav-symbol grid-symbol" aria-hidden="true">▦</span><span className="nav-label">Month calendar</span>
        </button>
        <button type="button" aria-label="Today" title="Today" className={isDayViewOpen ? 'nav-item active' : 'nav-item'} onClick={onOpenToday}>
          <span className="nav-symbol" aria-hidden="true">◷</span>
          <span className="nav-label">Today</span>
          <span className="nav-count">{selectedDayCount}</span>
        </button>
        <button type="button" aria-label="This week" title="This week" className={isWeekViewOpen ? 'nav-item active' : 'nav-item'} onClick={onOpenWeek}>
          <span className="nav-symbol grid-symbol" aria-hidden="true">▦</span><span className="nav-label">This week</span>
        </button>
        <button type="button" aria-label="Upcoming" title="Upcoming" className={view === 'upcoming' ? 'nav-item active' : 'nav-item'} onClick={() => onViewChange('upcoming')}>
          <span className="nav-symbol" aria-hidden="true">◷</span><span className="nav-label">Upcoming</span>
        </button>
        <button type="button" aria-label="Messages" title="Messages" className={view === 'messages' ? 'nav-item messages-nav-item active' : 'nav-item messages-nav-item'} onClick={() => onViewChange('messages')}>
          <span className="nav-symbol" aria-hidden="true">✉</span><span className="nav-label">Messages</span>
        </button>
      </nav>

      <div className="sidebar-section-heading"><span>PATIENTS</span><span>{patients.length}</span></div>
      <div className="patient-filters" role="group" aria-label="Filter schedule by patient">
        {patients.map((patient, index) => (
          <label className="patient-filter" key={patient.id}>
            <input type="checkbox" checked={visiblePatientIds.has(patient.id)} onChange={() => onTogglePatient(patient.id)} />
            <span className={`patient-avatar avatar-tone-${index % 4}`}>{initials(patient.displayName)}</span>
            <span className="patient-name">{patient.displayName}</span>
          </label>
        ))}
        {showPatientForm ? (
          <form className="patient-create-form" onSubmit={onPatientSubmit}>
            <input required autoFocus maxLength={120} aria-label="Patient display name" placeholder="Patient name" value={newPatientName} onChange={(event) => onPatientNameChange(event.target.value)} />
            {patientError && <span className="form-error" role="alert">{patientError}</span>}
            <div><button type="submit" className="text-button">Add</button><button type="button" className="cancel-inline" onClick={onCancelPatient}>Cancel</button></div>
          </form>
        ) : (
          <>
            <button className="sidebar-add-button" onClick={onBeginPatient}>＋ Add patient</button>
            <button className="sidebar-add-button patient-import-trigger" onClick={onImportPatients}>↥ Sync patients</button>
          </>
        )}
      </div>

      <div className="sidebar-section-heading category-heading"><span>CATEGORIES</span><span>{categories.length}</span></div>
      <div className="sidebar-categories">
        {categories.map((category) => (
          <div className="sidebar-category" key={category.id}>
            <span className="category-dot" style={{ backgroundColor: category.color }} />
            <span>{category.name}</span>
          </div>
        ))}
      </div>

      <div className="sidebar-spacer" />
      <div className="sidebar-tip">
        <span className="tip-spark" aria-hidden="true">✳</span>
        <p>Appointment times retain their source time zone and daylight-saving choice.</p>
      </div>
      <div className="profile-card">
        <div className="avatar profile-avatar" aria-hidden="true">{user.email.slice(0, 1).toUpperCase()}</div>
        <div className="profile-copy"><strong>{user.email}</strong><span>{user.isAdmin ? 'Administrator' : 'Care team'}</span></div>
        <button className="signout-button" onClick={onSignOut}>Sign out</button>
      </div>
    </aside>
  )
}
