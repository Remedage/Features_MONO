import type { WallTimeRecord } from './schedule.ts'

export type ScheduleKind = 'appointment' | 'procedure' | 'medication'

export type User = {
  id: string
  email: string
  isAdmin: boolean
  hospitalName: string
}

export type Patient = {
  id: string
  displayName: string
  email: string | null
  emailConsent: boolean
  emailConsentAt: string | null
}

export type PatientImportEntry = {
  externalId: string
  displayName: string
}

export type ReminderSettings = {
  automationEnabled: boolean
  leadHours: number
  deliveryReady: boolean
  resourcesNeeded: string[]
}

export type MessageDelivery = {
  id: string
  patientId: string
  patientDisplayName: string
  channel: string
  status: 'queued' | 'sent' | 'failed' | 'cancelled'
  scheduledAt: string
  sentAt: string | null
  attempts: number
  timeZone: string | null
}

export type PatientImportSummary = {
  created: number
  updated: number
  unchanged: number
  patients: Patient[]
}

export type ScheduleCategory = {
  id: string
  name: string
  color: string
}

export type ScheduleTemplate = {
  id: string
  name: string
  title: string
  kind: ScheduleKind
  categoryId: string
  durationMinutes: number
}

export type ScheduleEvent = WallTimeRecord & {
  id: string
  title: string
  notes: string
  kind: ScheduleKind | null
  categoryId: string | null
  fold: number
  durationMinutes: number
  patientIds: string[]
  patients: Patient[]
  startsAt: string
  endsAt: string
  category: ScheduleCategory | null
}

export type EventInput = {
  title: string
  notes: string
  kind: ScheduleKind | null
  categoryId: string | null
  localDate: string
  localTime: string
  timeZone: string
  fold: number
  durationMinutes: number
  patientIds: string[]
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'ApiError'
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8002').replace(/\/$/, '')
export const PLATFORM_API_URL = (import.meta.env.VITE_PLATFORM_API_URL || 'http://127.0.0.1:8003').replace(/\/$/, '')
let csrfToken = ''

export function portalLoginUrl(returnTo = `${window.location.origin}/`) {
  const query = new URLSearchParams({ return_to: returnTo })
  return `${PLATFORM_API_URL}/auth/login?${query.toString()}`
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) headers.set('X-Platform-CSRF', csrfToken)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, credentials: 'include' })
  } catch {
    throw new ApiError(0, 'The scheduler API is unavailable. Start the backend and try again.')
  }

  if (response.status === 204) return undefined as T
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = typeof payload === 'object' && payload !== null && 'detail' in payload
      ? (payload as { detail?: unknown }).detail
      : undefined
    const message = typeof detail === 'string' ? detail : `The request failed (${response.status}).`
    throw new ApiError(response.status, message)
  }
  return payload as T
}

type UserWire = { id: string; email: string; global_role: string }
type PortalSessionWire = {
  csrf_token: string
  user: UserWire
  active_hospital: {
    name: string
    services: { service_code: string; role_code: string; is_enabled: boolean }[]
  } | null
}
type PatientWire = {
  id: string
  display_name: string
  email: string | null
  email_consent: boolean
  email_consent_at: string | null
}
type ReminderSettingsWire = {
  automation_enabled: boolean
  lead_hours: number
  delivery_ready: boolean
  resources_needed: string[]
}
type MessageDeliveryWire = {
  id: string
  patient_id: string
  patient_display_name: string
  channel: string
  status: MessageDelivery['status']
  scheduled_at: string
  sent_at: string | null
  attempts: number
  time_zone: string | null
}
type PatientImportWire = {
  created: number
  updated: number
  unchanged: number
  patients: PatientWire[]
}
type CategoryWire = { id: string; name: string; color: string }
type TemplateWire = { id: string; name: string; title: string; kind: ScheduleKind; category_id: string; duration_minutes: number }
type EventWire = {
  id: string
  title: string
  notes: string
  kind: ScheduleKind | null
  category_id: string | null
  local_date: string
  local_time: string
  time_zone: string
  fold: number
  starts_at: string
  ends_at: string
  duration_minutes: number
  patient_ids: string[]
  patients: PatientWire[]
  category: CategoryWire | null
}

function parseUser(wire: UserWire, hospitalName: string, serviceRole?: string): User {
  return {
    id: wire.id,
    email: wire.email,
    isAdmin: wire.global_role === 'platform_superadmin' || serviceRole === 'admin',
    hospitalName,
  }
}

function parsePatient(wire: PatientWire): Patient {
  return {
    id: wire.id,
    displayName: wire.display_name,
    email: wire.email,
    emailConsent: wire.email_consent,
    emailConsentAt: wire.email_consent_at,
  }
}

function parseReminderSettings(wire: ReminderSettingsWire): ReminderSettings {
  return {
    automationEnabled: wire.automation_enabled,
    leadHours: wire.lead_hours,
    deliveryReady: wire.delivery_ready,
    resourcesNeeded: wire.resources_needed,
  }
}

function parseMessageDelivery(wire: MessageDeliveryWire): MessageDelivery {
  return {
    id: wire.id,
    patientId: wire.patient_id,
    patientDisplayName: wire.patient_display_name,
    channel: wire.channel,
    status: wire.status,
    scheduledAt: wire.scheduled_at,
    sentAt: wire.sent_at,
    attempts: wire.attempts,
    timeZone: wire.time_zone,
  }
}

function parsePatientImport(wire: PatientImportWire): PatientImportSummary {
  return {
    created: wire.created,
    updated: wire.updated,
    unchanged: wire.unchanged,
    patients: wire.patients.map(parsePatient),
  }
}

function parseCategory(wire: CategoryWire): ScheduleCategory {
  return { id: wire.id, name: wire.name, color: wire.color }
}

function parseTemplate(wire: TemplateWire): ScheduleTemplate {
  return {
    id: wire.id,
    name: wire.name,
    title: wire.title,
    kind: wire.kind,
    categoryId: wire.category_id,
    durationMinutes: wire.duration_minutes,
  }
}

function parseEvent(wire: EventWire): ScheduleEvent {
  return {
    id: wire.id,
    title: wire.title,
    notes: wire.notes,
    kind: wire.kind,
    categoryId: wire.category_id,
    localDate: wire.local_date,
    localTime: wire.local_time.slice(0, 5),
    timeZone: wire.time_zone,
    fold: wire.fold,
    startsAt: wire.starts_at,
    endsAt: wire.ends_at,
    durationMinutes: wire.duration_minutes,
    patientIds: wire.patient_ids,
    patients: wire.patients.map(parsePatient),
    category: wire.category ? parseCategory(wire.category) : null,
  }
}

function eventPayload(event: EventInput) {
  return {
    title: event.title,
    notes: event.notes,
    kind: event.kind,
    category_id: event.categoryId,
    local_date: event.localDate,
    local_time: event.localTime,
    time_zone: event.timeZone,
    fold: event.fold,
    duration_minutes: event.durationMinutes,
    patient_ids: event.patientIds,
  }
}

export const api = {
  async portalSession() {
    const response = await fetch(`${PLATFORM_API_URL}/api/session`, { credentials: 'include' })
    if (response.status === 401) throw new ApiError(401, 'Sign in through the project portal.')
    if (!response.ok) throw new ApiError(response.status, 'The project portal is unavailable.')
    const session = await response.json() as PortalSessionWire
    csrfToken = session.csrf_token
    if (!session.active_hospital) throw new ApiError(403, 'Choose an authorized hospital in the project portal.')
    const grant = session.active_hospital.services.find((item) => item.service_code === 'scheduler' && item.is_enabled)
    if (session.user.global_role !== 'platform_superadmin' && !grant) {
      throw new ApiError(403, 'Scheduler access is not assigned to this hospital account.')
    }
    return parseUser(session.user, session.active_hospital.name, grant?.role_code)
  },

  session() {
    return this.portalSession()
  },

  async logout() {
    try {
      const response = await fetch(`${PLATFORM_API_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Platform-CSRF': csrfToken },
      })
      if (!response.ok) throw new ApiError(response.status, 'Could not sign out through the project portal.')
      const result = await response.json() as { logout_url: string }
      return result.logout_url
    } finally {
      csrfToken = ''
    }
  },

  async listPatients() {
    return (await request<PatientWire[]>('/api/patients')).map(parsePatient)
  },

  async createPatient(displayName: string) {
    const patient = await request<PatientWire>('/api/patients', {
      method: 'POST',
      body: JSON.stringify({ display_name: displayName }),
    })
    return parsePatient(patient)
  },

  async updatePatientContact(patientId: string, email: string, emailConsent: boolean) {
    const patient = await request<PatientWire>(`/api/patients/${encodeURIComponent(patientId)}/contact`, {
      method: 'PUT',
      body: JSON.stringify({ email: email || null, email_consent: emailConsent }),
    })
    return parsePatient(patient)
  },

  async syncPtManagePatients() {
    const result = await request<PatientImportWire>('/api/connectors/patients/sync', {
      method: 'POST',
    })
    return parsePatientImport(result)
  },

  async getReminderSettings() {
    return parseReminderSettings(await request<ReminderSettingsWire>('/api/messaging/settings'))
  },

  async updateReminderSettings(settings: Pick<ReminderSettings, 'automationEnabled' | 'leadHours'>) {
    const updated = await request<ReminderSettingsWire>('/api/messaging/settings', {
      method: 'PUT',
      body: JSON.stringify({
        automation_enabled: settings.automationEnabled,
        lead_hours: settings.leadHours,
      }),
    })
    return parseReminderSettings(updated)
  },

  async listMessageDeliveries() {
    return (await request<MessageDeliveryWire[]>('/api/messaging/deliveries')).map(parseMessageDelivery)
  },

  async listCategories() {
    return (await request<CategoryWire[]>('/api/categories')).map(parseCategory)
  },

  async createCategory(category: Omit<ScheduleCategory, 'id'>) {
    const created = await request<CategoryWire>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(category),
    })
    return parseCategory(created)
  },

  async listTemplates() {
    return (await request<TemplateWire[]>('/api/templates')).map(parseTemplate)
  },

  async createTemplate(template: Omit<ScheduleTemplate, 'id'>) {
    const created = await request<TemplateWire>('/api/templates', {
      method: 'POST',
      body: JSON.stringify({
        name: template.name,
        title: template.title,
        kind: template.kind,
        category_id: template.categoryId,
        duration_minutes: template.durationMinutes,
      }),
    })
    return parseTemplate(created)
  },

  async listEvents(startDate: string, endDate: string, timeZone: string) {
    const query = new URLSearchParams({ start_date: startDate, end_date: endDate, time_zone: timeZone })
    return (await request<EventWire[]>(`/api/events?${query.toString()}`)).map(parseEvent)
  },

  async createEvent(event: EventInput) {
    const created = await request<EventWire>('/api/events', {
      method: 'POST',
      body: JSON.stringify(eventPayload(event)),
    })
    return parseEvent(created)
  },

  async updateEvent(id: string, event: EventInput) {
    const updated = await request<EventWire>(`/api/events/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(eventPayload(event)),
    })
    return parseEvent(updated)
  },

  deleteEvent(id: string) {
    return request<void>(`/api/events/${encodeURIComponent(id)}`, { method: 'DELETE' })
  },
}
