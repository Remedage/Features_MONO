import { useState, type FormEvent } from 'react'
import type { Patient, ScheduleEvent } from '../../api/client.ts'
import { formatDateKey, formatEventTime, timeZoneLabel } from '../../api/schedule.ts'
import type { EventPlacement } from '../../types/scheduler.ts'

type MessageDraftsProps = {
  events: EventPlacement[]
  timeZone: string
  drafts: Record<string, string>
  onDraftChange: (key: string, message: string) => void
  onUpdatePatientContact: (patientId: string, email: string, emailConsent: boolean) => Promise<void>
}

type PatientContactFormProps = {
  patient: Patient
  onSave: (patientId: string, email: string, emailConsent: boolean) => Promise<void>
}

function PatientContactForm({ patient, onSave }: PatientContactFormProps) {
  const [email, setEmail] = useState(patient.email ?? '')
  const [emailConsent, setEmailConsent] = useState(patient.emailConsent)
  const [isSaving, setIsSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSaving(true)
    setStatus('')
    setError('')
    try {
      await onSave(patient.id, email.trim(), emailConsent)
      setStatus('Contact and consent saved.')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Patient contact could not be saved.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form className="patient-contact-form" onSubmit={saveContact}>
      <h4>Patient email and consent</h4>
      <label className="form-field"><span>Email address</span><input type="email" maxLength={320} required={emailConsent} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="patient@example.com" /></label>
      <label className="patient-email-consent">
        <input type="checkbox" checked={emailConsent} onChange={(event) => setEmailConsent(event.target.checked)} />
        <span>The patient has agreed to email appointment reminders.</span>
      </label>
      <div className="patient-contact-actions">
        <span role={error ? 'alert' : 'status'}>{error || status || (patient.emailConsent && patient.emailConsentAt ? 'Consent is recorded for this address.' : 'Email reminders require the patient’s consent.')}</span>
        <button className="secondary-button" type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Save contact'}</button>
      </div>
    </form>
  )
}

function createReminder(event: ScheduleEvent, date: string, patientName: string, timeZone: string) {
  return `Hello ${patientName}, this is a reminder of your upcoming appointment on ${formatDateKey(date, { weekday: 'long', month: 'long', day: 'numeric' })} at ${formatEventTime(event, timeZone)} (${timeZoneLabel(timeZone)}). Please contact the care team if you need to make changes. Thank you.`
}

export function MessageDrafts({ events, timeZone, drafts, onDraftChange, onUpdatePatientContact }: MessageDraftsProps) {
  const [selectedEventId, setSelectedEventId] = useState('')
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const selectedPlacement = events.find(({ event }) => event.id === selectedEventId) ?? events[0]
  const selectedPatient = selectedPlacement?.event.patients.find((patient) => patient.id === selectedPatientId)
    ?? selectedPlacement?.event.patients[0]
  const draftKey = selectedPlacement && selectedPatient ? `${selectedPlacement.event.id}:${selectedPatient.id}` : ''
  const defaultMessage = selectedPlacement && selectedPatient
    ? createReminder(selectedPlacement.event, selectedPlacement.date, selectedPatient.displayName, timeZone)
    : ''
  const message = draftKey ? drafts[draftKey] ?? defaultMessage : ''

  function selectEvent(placement: EventPlacement) {
    const recipient = placement.event.patients[0]
    setSelectedEventId(placement.event.id)
    setSelectedPatientId(recipient?.id ?? '')
    setCopyStatus('')
  }

  function selectPatient(patientId: string) {
    setSelectedPatientId(patientId)
    setCopyStatus('')
  }

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message)
      setCopyStatus('Draft copied to clipboard.')
    } catch {
      setCopyStatus('Clipboard access is unavailable. Select the draft text to copy it.')
    }
  }

  return (
    <div className="message-drafts-layout">
      <section className="message-appointment-list" aria-label="Upcoming appointments">
        <div className="message-section-heading">
          <h3>Upcoming appointments</h3>
          <span>{events.length}</span>
        </div>
        {events.length ? events.map((placement) => (
          <button
            className={`message-appointment-option ${placement.event.id === selectedPlacement?.event.id ? 'selected' : ''}`}
            key={placement.event.id}
            type="button"
            onClick={() => selectEvent(placement)}
            aria-pressed={placement.event.id === selectedPlacement?.event.id}
          >
            <strong>{placement.event.title}</strong>
            <span>{formatDateKey(placement.date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatEventTime(placement.event, timeZone)}</span>
            <small>{placement.event.patients.map((patient) => patient.displayName).join(', ')}</small>
          </button>
        )) : (
          <p className="message-empty-list">No upcoming appointments match the current patient filters.</p>
        )}
      </section>

      <section className="message-compose-panel" aria-labelledby="message-compose-heading">
        <div className="message-compose-heading">
          <div><span className="day-view-eyebrow">APPOINTMENT REMINDER</span><h3 id="message-compose-heading">Draft a message</h3></div>
          <span className="draft-only-badge">Draft only</span>
        </div>
        {selectedPlacement ? (
          <>
            <label className="form-field message-recipient-field">
              <span>Send to</span>
              <select value={selectedPatientId} onChange={(event) => selectPatient(event.target.value)}>
                {selectedPlacement.event.patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.displayName}</option>)}
              </select>
            </label>
            <div className="message-event-summary">
              <strong>{selectedPlacement.event.title}</strong>
              <span>{formatDateKey(selectedPlacement.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · {formatEventTime(selectedPlacement.event, timeZone)}</span>
            </div>
            <PatientContactForm key={selectedPatient.id} patient={selectedPatient} onSave={onUpdatePatientContact} />
            <label className="form-field message-text-field" htmlFor="appointment-message-draft">
              <span>Message</span>
              <textarea id="appointment-message-draft" rows={7} maxLength={1000} value={message} onChange={(event) => { onDraftChange(draftKey, event.target.value); setCopyStatus('') }} />
            </label>
            <div className="message-compose-actions">
              <span className="message-copy-status" role="status">{copyStatus || 'Review the details before copying this reminder.'}</span>
              <button className="primary-button" type="button" disabled={!selectedPatient || !message.trim()} onClick={copyMessage}>Copy draft</button>
            </div>
          </>
        ) : (
          <div className="message-empty-compose"><strong>Select an appointment</strong><p>Choose an upcoming appointment to prepare a reminder for its patient.</p></div>
        )}
        <p className="message-privacy-note">Nothing is sent from this screen. The draft stays in this browser session.</p>
      </section>
    </div>
  )
}
