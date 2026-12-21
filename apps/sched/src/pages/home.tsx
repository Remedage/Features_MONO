import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import {
  api,
  ApiError,
  type EventInput,
  type Patient,
  type PatientImportSummary,
  type ScheduleCategory,
  type ScheduleEvent,
  type ScheduleTemplate,
  type User,
  type Workspace,
} from '../api/client.ts'
import {
  addDaysToDateKey,
  addMonthsToDateKey,
  currentDateKey,
  eventTimeInZone,
  formatDateKey,
  getMonthDateKeys,
  getWeekDateKeys,
  timeZoneLabel,
  wallTimeToInstant,
} from '../api/schedule.ts'
import { ScheduleSidebar } from '../components/layout/ScheduleSidebar.tsx'
import { ScheduleHeader } from '../components/layout/ScheduleHeader.tsx'
import { ScheduleOverview } from '../components/schedule/ScheduleOverview.tsx'
import { CalendarToolbar } from '../components/calendar/CalendarToolbar.tsx'
import { DayViewDialog } from '../components/calendar/DayViewDialog.tsx'
import { MonthCalendar } from '../components/calendar/MonthCalendar.tsx'
import { HourlyCalendar } from '../components/calendar/HourlyCalendar.tsx'
import { UpcomingList } from '../components/calendar/UpcomingList.tsx'
import { MessageDrafts } from '../components/messages/MessageDrafts.tsx'
import { MessageAutomationPanel } from '../components/messages/MessageAutomationPanel.tsx'
import { EventEditorModal } from '../components/events/EventEditorModal.tsx'
import { PatientImportDialog } from '../components/patients/PatientImportDialog.tsx'
import { WorkspaceDialog } from '../components/workspaces/WorkspaceDialog.tsx'
import { createBlankDraft, DEFAULT_TIME_ZONE, KINDS } from '../lib/schedule-ui.ts'
import type { CalendarTab, EventPlacement, View } from '../types/scheduler.ts'
import '../App.css'

function LoadingScreen({ message }: { message: string }) {
  return <main className="auth-state"><span className="brand-mark" aria-hidden="true"><span /></span><p>{message}</p></main>
}

function Home() {
  const navigate = useNavigate()
  const [user, setUser] = useState<User | null>(null)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [activeWorkspaceId, setActiveWorkspaceId] = useState('')
  const [isWorkspaceDialogOpen, setIsWorkspaceDialogOpen] = useState(false)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)
  const [sessionReady, setSessionReady] = useState(false)
  const [sessionError, setSessionError] = useState('')
  const [sessionAttempt, setSessionAttempt] = useState(0)
  const [timeZone, setTimeZone] = useState(DEFAULT_TIME_ZONE)
  const [selectedDate, setSelectedDate] = useState(() => currentDateKey(DEFAULT_TIME_ZONE))
  const [events, setEvents] = useState<ScheduleEvent[]>([])
  const [patients, setPatients] = useState<Patient[]>([])
  const [categories, setCategories] = useState<ScheduleCategory[]>([])
  const [templates, setTemplates] = useState<ScheduleTemplate[]>([])
  const [activePatientIds, setActivePatientIds] = useState<Set<string> | null>(null)
  const [view, setView] = useState<View>('month')
  const [calendarPopup, setCalendarPopup] = useState<'day' | null>(null)
  const [isWeekViewVisible, setIsWeekViewVisible] = useState(false)
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  const [dataError, setDataError] = useState('')
  const [editingEvent, setEditingEvent] = useState<ScheduleEvent | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [draft, setDraft] = useState<EventInput>(() => createBlankDraft(currentDateKey(DEFAULT_TIME_ZONE), DEFAULT_TIME_ZONE))
  const [formError, setFormError] = useState('')
  const [templateNotice, setTemplateNotice] = useState('')
  const [showCategoryForm, setShowCategoryForm] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryColor, setNewCategoryColor] = useState('#829b67')
  const [showPatientForm, setShowPatientForm] = useState(false)
  const [newPatientName, setNewPatientName] = useState('')
  const [patientError, setPatientError] = useState('')
  const [isPatientImportOpen, setIsPatientImportOpen] = useState(false)
  const [patientImportNotice, setPatientImportNotice] = useState('')

  const weekDays = useMemo(() => getWeekDateKeys(selectedDate), [selectedDate])
  const weekKeys = useMemo(() => new Set(weekDays), [weekDays])
  const monthDateKeys = useMemo(() => getMonthDateKeys(selectedDate), [selectedDate])
  const todayKey = currentDateKey(timeZone)
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])
  const visiblePatientIds = useMemo(
    () => activePatientIds ?? new Set(patients.map((patient) => patient.id)),
    [activePatientIds, patients],
  )

  useEffect(() => {
    let active = true
    api.session()
      .then(async (currentUser) => {
        if (!active) return
        setUser(currentUser)
        setActiveWorkspaceId(api.getActiveWorkspaceId())
        const nextWorkspaces = await api.listWorkspaces()
        if (active) setWorkspaces(nextWorkspaces)
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof ApiError && error.status === 401) setUser(null)
        else setSessionError(error instanceof Error ? error.message : 'Unable to connect to the scheduler.')
      })
      .finally(() => { if (active) setSessionReady(true) })
    return () => { active = false }
  }, [sessionAttempt])

  useEffect(() => {
    if (!user || !activeWorkspaceId) return
    let active = true
    const isWeekCalendar = view !== 'month' || isWeekViewVisible
    const rangeStart = isWeekCalendar ? weekDays[0] : monthDateKeys[0]
    const rangeEnd = isWeekCalendar ? weekDays[6] : monthDateKeys[monthDateKeys.length - 1]
    const forwardListView = view === 'upcoming' || view === 'messages'
    const listStartDate = view === 'messages' ? todayKey : selectedDate
    const startDate = addDaysToDateKey(forwardListView ? listStartDate : rangeStart, -1)
    const endDate = addDaysToDateKey(forwardListView ? addDaysToDateKey(listStartDate, 90) : rangeEnd, 1)

    Promise.all([
      api.listPatients(),
      api.listCategories(),
      api.listTemplates(),
      api.listEvents(startDate, endDate, timeZone),
    ]).then(([nextPatients, nextCategories, nextTemplates, nextEvents]) => {
      if (!active) return
      setPatients(nextPatients)
      setCategories(nextCategories)
      setTemplates(nextTemplates)
      setEvents(nextEvents)
      setDataError('')
      setActivePatientIds((current) => current !== null
        ? new Set([...current].filter((id) => nextPatients.some((patient) => patient.id === id)))
        : new Set(nextPatients.map((patient) => patient.id)))
    }).catch((error: unknown) => {
      if (!active) return
      if (error instanceof ApiError && error.status === 401) {
        setUser(null)
        return
      }
      setDataError(error instanceof Error ? error.message : 'Unable to load the patient schedule.')
    })

    return () => { active = false }
  }, [activeWorkspaceId, selectedDate, timeZone, todayKey, user, view, weekDays, monthDateKeys, isWeekViewVisible])

  const placements = useMemo<EventPlacement[]>(() => events.map((event) => {
    const display = eventTimeInZone(event, timeZone)
    const date = `${display.year}-${String(display.month).padStart(2, '0')}-${String(display.day).padStart(2, '0')}`
    const time = `${String(display.hour).padStart(2, '0')}:${String(display.minute).padStart(2, '0')}`
    return { event, date, time }
  }), [events, timeZone])

  const matchingEvents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return placements.filter(({ event }) => {
      const hasVisiblePatient = event.patientIds.some((patientId) => visiblePatientIds.has(patientId))
      if (visiblePatientIds.size > 0 && !hasVisiblePatient) return false
      if (!query) return true
      const patientNames = event.patients.map((patient) => patient.displayName).join(' ')
      const categoryName = event.categoryId ? categoryById.get(event.categoryId)?.name : undefined
      return `${event.title} ${event.notes} ${event.kind ? KINDS[event.kind] : 'event'} ${categoryName ?? event.category?.name ?? 'no category'} ${patientNames}`
        .toLocaleLowerCase()
        .includes(query)
    })
  }, [categoryById, placements, search, visiblePatientIds])

  const monthEventsByDate = useMemo(() => {
    const byDate = new Map<string, EventPlacement[]>()
    matchingEvents.forEach((item) => {
      const dayEvents = byDate.get(item.date) ?? []
      dayEvents.push(item)
      byDate.set(item.date, dayEvents)
    })
    return byDate
  }, [matchingEvents])

  const selectedDayEvents = matchingEvents
    .filter((item) => item.date === selectedDate)
    .sort((first, second) => first.time.localeCompare(second.time))
  const weekEvents = matchingEvents
    .filter((item) => weekKeys.has(item.date))
    .sort((first, second) => `${first.date} ${first.time}`.localeCompare(`${second.date} ${second.time}`))
  const upcomingEvents = matchingEvents
    .filter((item) => item.date >= selectedDate)
    .sort((first, second) => `${first.date} ${first.time}`.localeCompare(`${second.date} ${second.time}`))
  const messageEvents = matchingEvents
    .filter((item) => item.date >= todayKey)
    .sort((first, second) => `${first.date} ${first.time}`.localeCompare(`${second.date} ${second.time}`))
  const weekMinutes = weekEvents.reduce((total, item) => total + item.event.durationMinutes, 0)
  const weekPatients = new Set(weekEvents.flatMap((item) => item.event.patientIds)).size
  const weekProcedures = weekEvents.filter((item) => item.event.kind === 'procedure').length
  const monthPeriodLabel = formatDateKey(`${selectedDate.slice(0, 7)}-01`, { month: 'long', year: 'numeric' })
  const periodLabel = view === 'upcoming'
    ? `From ${formatDateKey(selectedDate, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : `${formatDateKey(weekDays[0], { month: 'short', day: 'numeric' })} - ${formatDateKey(weekDays[6], { month: 'short', day: 'numeric', year: 'numeric' })}`

  function togglePatient(patientId: string) {
    setActivePatientIds((current) => {
      const next = new Set(current ?? patients.map((patient) => patient.id))
      if (next.has(patientId)) next.delete(patientId)
      else next.add(patientId)
      return next
    })
  }

  function startCreate(date = selectedDate) {
    if (date < todayKey) return
    setEditingEvent(null)
    const defaultCategory = categories.find((category) => category.name.toLocaleLowerCase() === 'visit') ?? categories[0]
    setDraft({ ...createBlankDraft(date, timeZone), categoryId: defaultCategory?.id ?? null })
    setFormError('')
    setTemplateNotice('')
    setShowCategoryForm(false)
    setIsCreating(true)
  }

  function startEdit(event: ScheduleEvent) {
    const displayed = eventTimeInZone(event, timeZone)
    const displayedDate = `${displayed.year}-${String(displayed.month).padStart(2, '0')}-${String(displayed.day).padStart(2, '0')}`
    if (displayedDate < todayKey) return
    setIsCreating(false)
    setEditingEvent(event)
    setDraft({
      title: event.title,
      notes: event.notes,
      kind: event.kind,
      categoryId: event.categoryId,
      localDate: event.localDate,
      localTime: event.localTime,
      timeZone: event.timeZone,
      fold: event.fold,
      durationMinutes: event.durationMinutes,
      patientIds: [...event.patientIds],
    })
    setFormError('')
    setTemplateNotice('')
    setShowCategoryForm(false)
  }

  function closeEditor() {
    setIsCreating(false)
    setEditingEvent(null)
    setFormError('')
  }

  function applyTemplate(templateId: string) {
    const template = templates.find((item) => item.id === templateId)
    if (!template) return
    setDraft((current) => ({
      ...current,
      title: template.title,
      kind: template.kind,
      categoryId: template.categoryId,
      durationMinutes: template.durationMinutes,
    }))
    setTemplateNotice('Template details added. Assign the patient and confirm the instructions.')
  }

  async function saveAsTemplate() {
    const name = draft.title.trim()
    if (!name) {
      setFormError('Add an event name before saving a template.')
      return
    }
    if (!draft.kind || !draft.categoryId) {
      setFormError('Choose an event type and category before saving a template.')
      return
    }
    try {
      const template = await api.createTemplate({
        name,
        title: name,
        kind: draft.kind,
        categoryId: draft.categoryId,
        durationMinutes: draft.durationMinutes,
      })
      setTemplates((current) => [...current, template])
      setTemplateNotice('Template saved to your protected workspace.')
      setFormError('')
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Template could not be saved.')
    }
  }

  async function addCategory() {
    const name = newCategoryName.trim()
    if (!name) return
    try {
      const category = await api.createCategory({ name, color: newCategoryColor })
      setCategories((current) => [...current, category])
      setDraft((current) => ({ ...current, categoryId: category.id }))
      setNewCategoryName('')
      setShowCategoryForm(false)
      setFormError('')
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Category could not be saved.')
    }
  }

  async function saveEvent(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    setFormError('')
    const title = draft.title.trim()
    if (!title) {
      setFormError('Enter an event name.')
      return
    }
    if (!draft.patientIds.length) {
      setFormError('Assign at least one patient to this event.')
      return
    }
    if (isCreating && draft.localDate < todayKey) {
      setFormError('Past dates are read-only. Choose today or a future date.')
      return
    }
    try {
      wallTimeToInstant(draft.localDate, draft.localTime, draft.timeZone, draft.fold)
      const input = { ...draft, title, notes: draft.notes.trim() }
      const saved = editingEvent
        ? await api.updateEvent(editingEvent.id, input)
        : await api.createEvent(input)
      setEvents((current) => editingEvent
        ? current.map((event) => event.id === editingEvent.id ? saved : event)
        : [...current, saved])
      const displayed = eventTimeInZone(saved, timeZone)
      setSelectedDate(`${displayed.year}-${String(displayed.month).padStart(2, '0')}-${String(displayed.day).padStart(2, '0')}`)
      closeEditor()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Event could not be saved.')
    }
  }

  async function deleteEvent() {
    if (!editingEvent) return
    try {
      await api.deleteEvent(editingEvent.id)
      setEvents((current) => current.filter((event) => event.id !== editingEvent.id))
      closeEditor()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Event could not be deleted.')
    }
  }

  async function addPatient(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    setPatientError('')
    try {
      const patient = await api.createPatient(newPatientName)
      setPatients((current) => [...current, patient].sort((first, second) => first.displayName.localeCompare(second.displayName)))
      setActivePatientIds((current) => new Set([...(current ?? patients.map((item) => item.id)), patient.id]))
      setNewPatientName('')
      setShowPatientForm(false)
    } catch (error) {
      setPatientError(error instanceof Error ? error.message : 'Patient could not be added.')
    }
  }

  function handlePatientImport(summary: PatientImportSummary) {
    setPatients((current) => {
      const byId = new Map(current.map((patient) => [patient.id, patient]))
      summary.patients.forEach((patient) => byId.set(patient.id, patient))
      return [...byId.values()].sort((first, second) => first.displayName.localeCompare(second.displayName))
    })
    setActivePatientIds((current) => current === null
      ? null
      : new Set([...current, ...summary.patients.map((patient) => patient.id)]))
    setPatientImportNotice(`${summary.created} created · ${summary.updated} updated · ${summary.unchanged} unchanged`)
    setIsPatientImportOpen(false)
  }

  async function updatePatientContact(patientId: string, email: string, emailConsent: boolean) {
    const updatedPatient = await api.updatePatientContact(patientId, email, emailConsent)
    setPatients((current) => current.map((patient) => patient.id === patientId ? updatedPatient : patient))
    setEvents((current) => current.map((event) => ({
      ...event,
      patients: event.patients.map((patient) => patient.id === patientId ? updatedPatient : patient),
    })))
  }

  async function signOut() {
    try {
      await api.logout()
    } catch {
      // Clear the local session state even if the API is temporarily unavailable.
    } finally {
      setUser(null)
      navigate('/login', { replace: true })
    }
  }

  async function changeWorkspace(workspaceId: string) {
    if (!workspaceId || workspaceId === activeWorkspaceId) return
    try {
      await api.switchWorkspace(workspaceId)
      setActiveWorkspaceId(workspaceId)
      setCalendarPopup(null)
      setIsWeekViewVisible(false)
      setDataError('')
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Workspace could not be opened.')
    }
  }

  function movePeriod(amount: number) {
    setSelectedDate((current) => view === 'month' && !isWeekViewVisible
      ? addMonthsToDateKey(`${current.slice(0, 7)}-01`, amount)
      : addDaysToDateKey(current, amount * 7))
  }

  function goToView(nextView: View) {
    setView(nextView)
    setCalendarPopup(null)
    setIsWeekViewVisible(false)
    if (nextView === 'upcoming' || nextView === 'messages') setSelectedDate(currentDateKey(timeZone))
  }

  function openToday() {
    setView('month')
    setSelectedDate(currentDateKey(timeZone))
    setIsWeekViewVisible(false)
    setCalendarPopup('day')
  }

  function openWeek() {
    setView('month')
    setSelectedDate(currentDateKey(timeZone))
    setCalendarPopup(null)
    setIsWeekViewVisible(true)
  }

  function changeCalendarTab(nextTab: CalendarTab) {
    if (nextTab === 'week') {
      setView('month')
      setCalendarPopup(null)
      setIsWeekViewVisible(true)
      return
    }
    setCalendarPopup(null)
    setIsWeekViewVisible(false)
    setView(nextTab)
    if (nextTab === 'upcoming') setSelectedDate(currentDateKey(timeZone))
  }

  function retrySession() {
    setSessionReady(false)
    setSessionError('')
    setSessionAttempt((attempt) => attempt + 1)
  }

  if (!sessionReady) return <LoadingScreen message="Checking your protected session…" />
  if (sessionError) {
    return (
      <main className="auth-state">
        <span className="brand-mark" aria-hidden="true"><span /></span>
        <h1>Scheduler API unavailable</h1>
        <p>{sessionError}</p>
        <button className="primary-button" onClick={retrySession}>Try again</button>
      </main>
    )
  }
  if (!user) return <Navigate to="/login" replace />

  return (
    <div className={`app-shell ${isSidebarCollapsed ? 'sidebar-collapsed' : ''} ${view === 'month' && !calendarPopup && !isWeekViewVisible ? 'month-fit-view' : ''}`}>
      <ScheduleSidebar
        user={user}
        view={view}
        isCollapsed={isSidebarCollapsed}
        isDayViewOpen={calendarPopup === 'day'}
        isWeekViewOpen={isWeekViewVisible}
        selectedDayCount={selectedDayEvents.length}
        patients={patients}
        categories={categories}
        visiblePatientIds={visiblePatientIds}
        showPatientForm={showPatientForm}
        newPatientName={newPatientName}
        patientError={patientError}
        onViewChange={goToView}
        onToggleSidebar={() => setIsSidebarCollapsed((current) => !current)}
        onOpenToday={openToday}
        onOpenWeek={openWeek}
        onTogglePatient={togglePatient}
        onPatientSubmit={addPatient}
        onPatientNameChange={setNewPatientName}
        onBeginPatient={() => { setPatientError(''); setShowPatientForm(true) }}
        onCancelPatient={() => { setShowPatientForm(false); setPatientError('') }}
        onImportPatients={() => { setShowPatientForm(false); setIsPatientImportOpen(true) }}
        onSignOut={signOut}
      />

      <main className="main-content">
        <ScheduleHeader
          search={search}
          onSearchChange={setSearch}
          timeZone={timeZone}
          onTimeZoneChange={setTimeZone}
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          onWorkspaceChange={changeWorkspace}
          onManageWorkspace={() => setIsWorkspaceDialogOpen(true)}
        />
        <section className="page-heading">
          <div>
            <div className="eyebrow"><span className="live-dot" />PATIENT CARE, COORDINATED</div>
            <h1>{view === 'messages' ? 'Message drafts' : view === 'upcoming' ? 'Upcoming appointments' : 'Patient schedule'}</h1>
            <p>{view === 'messages' ? 'Prepare and review appointment reminders before copying them.' : 'Procedures, medication reminders, and visits in one clear view.'}</p>
          </div>
          <button className="primary-button" disabled={selectedDate < todayKey} title={selectedDate < todayKey ? 'Past dates are read-only' : undefined} onClick={() => startCreate()}><span aria-hidden="true">＋</span> Schedule event</button>
        </section>

        <div className="privacy-banner" role="note"><span className="privacy-icon" aria-hidden="true">⌑</span><span>Protected workspace · only its members can access these records.</span></div>
        {patientImportNotice && (
          <div className="patient-import-notice" role="status">
            <span>Patient import complete: {patientImportNotice}</span>
            <button type="button" aria-label="Dismiss import summary" onClick={() => setPatientImportNotice('')}>Dismiss</button>
          </div>
        )}
        {view !== 'messages' && (
          <ScheduleOverview eventCount={weekEvents.length} scheduledMinutes={weekMinutes} patientCount={weekPatients} procedureCount={weekProcedures} />
        )}

        {view === 'messages' ? (
          <section className="message-feature-panel">
            <header className="message-feature-header">
              <div>
                <span className="day-view-eyebrow">DRAFT & REVIEW</span>
                <h2>Upcoming appointment reminders</h2>
                <p>Choose an appointment, prepare a patient-specific reminder, then review and copy it.</p>
              </div>
              <span className="message-feature-count">{messageEvents.length} upcoming</span>
            </header>
            {dataError ? (
              <div className="empty-state"><strong>Appointments could not be loaded</strong><p>{dataError}</p><button className="text-button" onClick={() => setSessionAttempt((attempt) => attempt + 1)}>Reconnect</button></div>
            ) : (
              <MessageDrafts
                events={messageEvents}
                timeZone={timeZone}
                drafts={messageDrafts}
                onDraftChange={(key, message) => setMessageDrafts((current) => ({ ...current, [key]: message }))}
                onUpdatePatientContact={updatePatientContact}
              />
            )}
            {!dataError && <MessageAutomationPanel />}
          </section>
        ) : (
          <section className={`calendar-panel ${isWeekViewVisible ? 'week-inline-panel' : ''}`}>
            <CalendarToolbar
              view={isWeekViewVisible ? 'week' : view}
              monthLabel={monthPeriodLabel}
              periodLabel={periodLabel}
              onMove={movePeriod}
              onToday={openToday}
              onViewChange={changeCalendarTab}
            />
            {dataError ? (
              <div className="empty-state"><strong>Schedule could not be loaded</strong><p>{dataError}</p><button className="text-button" onClick={() => setSessionAttempt((attempt) => attempt + 1)}>Reconnect</button></div>
            ) : isWeekViewVisible ? (
              <HourlyCalendar
                dates={weekDays}
                isDayView={false}
                isExpandedView
                selectedDate={selectedDate}
                focusHour={weekEvents.length ? Number(weekEvents[0].time.slice(0, 2)) : 8}
                todayKey={todayKey}
                timeZone={timeZone}
                events={matchingEvents}
                categoryById={categoryById}
                search={search}
                visiblePatientIds={visiblePatientIds}
                patients={patients}
                onSelectDate={(date) => { setSelectedDate(date); setCalendarPopup('day') }}
                onEditEvent={startEdit}
                onCreateEvent={startCreate}
              />
            ) : view === 'upcoming' ? (
              <UpcomingList events={upcomingEvents} todayKey={todayKey} timeZone={timeZone} categoryById={categoryById} onEditEvent={startEdit} onCreateEvent={() => startCreate()} />
            ) : (
              <MonthCalendar
                dates={monthDateKeys}
                selectedDate={selectedDate}
                todayKey={todayKey}
                eventsByDate={monthEventsByDate}
                categoryById={categoryById}
                onSelectDate={(date) => { setSelectedDate(date); setCalendarPopup('day') }}
              />
            )}
            <footer className="calendar-footer">
              <div className="legend"><span><i className="legend-dot procedure" />Procedure</span><span><i className="legend-dot medication" />Medication</span><span><i className="legend-dot appointment" />Visit</span><span className="zone-note">Displayed in {timeZoneLabel(timeZone)}</span></div>
              <span className="footer-hint">{isWeekViewVisible ? 'Select a day to open its schedule' : 'Select a date to view its hours'}</span>
            </footer>
          </section>
        )}

        <footer className="page-footer"><span>Coordinated care, thoughtfully planned.</span><span>Each event retains its IANA time zone</span></footer>
      </main>

      {calendarPopup === 'day' && (
        <DayViewDialog date={selectedDate} closeOnEscape={!isCreating && !editingEvent} onClose={() => setCalendarPopup(null)}>
          <HourlyCalendar
            dates={[selectedDate]}
            isDayView
            selectedDate={selectedDate}
            focusHour={selectedDayEvents.length ? Number(selectedDayEvents[0].time.slice(0, 2)) : 8}
            todayKey={todayKey}
            timeZone={timeZone}
            events={matchingEvents}
            categoryById={categoryById}
            search={search}
            visiblePatientIds={visiblePatientIds}
            patients={patients}
            onSelectDate={setSelectedDate}
            onEditEvent={startEdit}
            onCreateEvent={startCreate}
          />
        </DayViewDialog>
      )}

      {(isCreating || editingEvent) && (
        <EventEditorModal
          editingEvent={editingEvent}
          draft={draft}
          setDraft={setDraft}
          patients={patients}
          categories={categories}
          templates={templates}
          formError={formError}
          templateNotice={templateNotice}
          showCategoryForm={showCategoryForm}
          minimumDate={isCreating ? todayKey : undefined}
          newCategoryName={newCategoryName}
          newCategoryColor={newCategoryColor}
          onClose={closeEditor}
          onSave={saveEvent}
          onDelete={deleteEvent}
          onApplyTemplate={applyTemplate}
          onSaveAsTemplate={saveAsTemplate}
          onAddCategory={addCategory}
          onNewCategoryNameChange={setNewCategoryName}
          onNewCategoryColorChange={setNewCategoryColor}
          onShowCategoryForm={setShowCategoryForm}
        />
      )}

      {isPatientImportOpen && (
        <PatientImportDialog
          onClose={() => setIsPatientImportOpen(false)}
          onImported={handlePatientImport}
        />
      )}
      {isWorkspaceDialogOpen && workspaces.some((workspace) => workspace.id === activeWorkspaceId) && (
        <WorkspaceDialog
          workspace={workspaces.find((workspace) => workspace.id === activeWorkspaceId)!}
          onClose={() => setIsWorkspaceDialogOpen(false)}
          onWorkspaceRenamed={(updated) => setWorkspaces((current) => current.map((workspace) => workspace.id === updated.id ? updated : workspace))}
        />
      )}
    </div>
  )
}

export default Home
