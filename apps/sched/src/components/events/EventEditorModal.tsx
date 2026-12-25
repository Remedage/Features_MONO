import { useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import type { EventInput, Patient, ScheduleCategory, ScheduleEvent, ScheduleKind, ScheduleTemplate } from '../../api/client.ts'
import { TIME_ZONES, wallTimeCandidates } from '../../api/schedule.ts'
import { useAlert } from '../../../../../packages/ui-kit/src/components/alert-toast'
import { DURATIONS, KINDS, formatDuration, minutesSinceMidnight } from '../../lib/schedule-ui.ts'

type EventEditorModalProps = {
  editingEvent: ScheduleEvent | null
  draft: EventInput
  setDraft: Dispatch<SetStateAction<EventInput>>
  patients: Patient[]
  categories: ScheduleCategory[]
  templates: ScheduleTemplate[]
  templateNotice: string
  showCategoryForm: boolean
  minimumDate?: string
  newCategoryName: string
  newCategoryColor: string
  onClose: () => void
  onSave: (event: FormEvent<HTMLFormElement>) => void
  onDelete: () => void
  onApplyTemplate: (templateId: string) => void
  onSaveAsTemplate: () => void
  onAddCategory: () => void
  onNewCategoryNameChange: (name: string) => void
  onNewCategoryColorChange: (color: string) => void
  onShowCategoryForm: (show: boolean) => void
}


function DstGapNotice() {
  const alert = useAlert()
  useEffect(() => {
    alert.error('That local time does not exist because clocks move forward. Choose another time.')
  }, [alert])
  return null
}

function initials(name: string) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
}

export function EventEditorModal({
  editingEvent,
  draft,
  setDraft,
  patients,
  categories,
  templates,
  templateNotice,
  showCategoryForm,
  minimumDate,
  newCategoryName,
  newCategoryColor,
  onClose,
  onSave,
  onDelete,
  onApplyTemplate,
  onSaveAsTemplate,
  onAddCategory,
  onNewCategoryNameChange,
  onNewCategoryColorChange,
  onShowCategoryForm,
}: EventEditorModalProps) {
  const [patientSearch, setPatientSearch] = useState('')
  const matchingPatients = useMemo(() => {
    const query = patientSearch.trim().toLocaleLowerCase()
    return patients
      .map((patient, index) => ({ patient, index }))
      .filter(({ patient }) => !query || patient.displayName.toLocaleLowerCase().includes(query))
  }, [patientSearch, patients])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="event-modal" role="dialog" aria-modal="true" aria-labelledby="event-modal-title">
        <header className="modal-header">
          <div><span className="modal-eyebrow">{editingEvent ? 'UPDATE SCHEDULE' : 'PLAN PATIENT CARE'}</span><h2 id="event-modal-title">{editingEvent ? 'Edit scheduled event' : 'Schedule an event'}</h2></div>
          <button className="modal-close" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form onSubmit={onSave}>
          <label className="form-field full-field">
            <span>Start from a template <small>Optional</small></span>
            <select value="" onChange={(event) => onApplyTemplate(event.target.value)}>
              <option value="">Choose a template…</option>
              {templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
            </select>
          </label>
          {templateNotice && <div className="template-notice">{templateNotice}</div>}
          <label className="form-field full-field"><span>Event name</span><input autoFocus required maxLength={120} placeholder="Name the appointment or reminder" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>

          <fieldset className="patient-assignment">
            <legend>Assign patient(s)</legend>
            {patients.length ? (
              <>
                <input
                  className="patient-assignment-search"
                  type="search"
                  aria-label="Search patients to assign"
                  placeholder="Search patients"
                  value={patientSearch}
                  onChange={(event) => setPatientSearch(event.target.value)}
                />
                {matchingPatients.length ? (
                  <div className="patient-choice-grid">
                    {matchingPatients.map(({ patient, index }) => {
                      return (
                        <label className={`patient-choice ${draft.patientIds.includes(patient.id) ? 'checked' : ''}`} key={patient.id}>
                          <input type="checkbox" checked={draft.patientIds.includes(patient.id)} onChange={(event) => setDraft({ ...draft, patientIds: event.target.checked ? [...draft.patientIds, patient.id] : draft.patientIds.filter((id) => id !== patient.id) })} />
                          <span className={`patient-avatar avatar-tone-${index % 4}`}>{initials(patient.displayName)}</span>
                          <span>{patient.displayName}</span>
                        </label>
                      )
                    })}
                  </div>
                ) : <p className="no-patients-note">No patients match “{patientSearch.trim()}”.</p>}
              </>
            ) : <p className="no-patients-note">Add a patient to your care list before scheduling an event.</p>}
          </fieldset>

          <div className="form-row">
            <label className="form-field"><span>Event type</span><select value={draft.kind ?? ''} onChange={(event) => setDraft({ ...draft, kind: (event.target.value || null) as ScheduleKind | null })}><option value="">No event type</option>{Object.entries(KINDS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
            <label className="form-field"><span>Category</span><select value={draft.categoryId ?? ''} onChange={(event) => setDraft({ ...draft, categoryId: event.target.value || null })}><option value="">No category</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label>
          </div>
          <div className="category-create-row">
            {showCategoryForm ? (
              <>
                <input aria-label="New category name" maxLength={48} placeholder="Category name" value={newCategoryName} onChange={(event) => onNewCategoryNameChange(event.target.value)} />
                <input aria-label="New category color" type="color" value={newCategoryColor} onChange={(event) => onNewCategoryColorChange(event.target.value)} />
                <button type="button" className="text-button" onClick={onAddCategory}>Save category</button>
                <button type="button" className="cancel-inline" onClick={() => onShowCategoryForm(false)}>Cancel</button>
              </>
            ) : <button className="text-button" type="button" onClick={() => onShowCategoryForm(true)}>＋ Add a category</button>}
          </div>
          <div className="form-row">
          <label className="form-field"><span>Date</span><input required type="date" min={minimumDate} value={draft.localDate} onChange={(event) => setDraft({ ...draft, localDate: event.target.value, fold: 0 })} /></label>
            <label className="form-field"><span>Local start time</span><input required type="time" value={draft.localTime} onChange={(event) => setDraft({ ...draft, localTime: event.target.value, fold: 0 })} /></label>
          </div>
          <div className="form-row">
            <label className="form-field"><span>Duration</span><select value={draft.durationMinutes} onChange={(event) => setDraft({ ...draft, durationMinutes: Number(event.target.value) })}>{DURATIONS.filter((duration) => !draft.localTime || duration <= 24 * 60 - minutesSinceMidnight(draft.localTime)).map((duration) => <option key={duration} value={duration}>{formatDuration(duration)}</option>)}</select></label>
            <label className="form-field"><span>Time zone</span><select value={draft.timeZone} onChange={(event) => setDraft({ ...draft, timeZone: event.target.value, fold: 0 })}>{TIME_ZONES.map((zone) => <option key={zone.value} value={zone.value}>{zone.label}</option>)}</select></label>
          </div>
          {draft.localDate && draft.localTime && (() => {
            try {
              const ambiguous = wallTimeCandidates(draft.localDate, draft.localTime, draft.timeZone).length > 1
              return ambiguous ? <label className="form-field"><span>Repeated daylight-saving time</span><select value={draft.fold} onChange={(event) => setDraft({ ...draft, fold: Number(event.target.value) })}><option value={0}>Earlier occurrence</option><option value={1}>Later occurrence</option></select></label> : null
            } catch {
              return <DstGapNotice />
            }
          })()}
          <label className="form-field full-field"><span>Care notes or medication instructions <small>Optional</small></span><textarea rows={2} maxLength={500} placeholder="Use the clinician-provided plan. Avoid unnecessary personal details." value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
          <div className="modal-actions">
            {editingEvent
              ? <button className="delete-button" type="button" onClick={onDelete}>Delete event</button>
              : <button className="save-template-button" type="button" onClick={onSaveAsTemplate}>Save as template</button>}
            <span className="action-spacer" />
            <button className="cancel-button" type="button" onClick={onClose}>Cancel</button>
            <button className="primary-button save-button" type="submit" disabled={!patients.length}>{editingEvent ? 'Save changes' : 'Add to schedule'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}
