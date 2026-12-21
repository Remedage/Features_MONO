import type { WallTimeRecord } from './schedule.ts'

export type ScheduleKind = 'appointment' | 'procedure' | 'medication'

export type User = {
  id: string
  email: string
  isAdmin: boolean
}

export type Workspace = {
  id: string
  name: string
  role: 'owner' | 'member'
  ownerEmail: string
}

export type WorkspaceMember = {
  id: string
  email: string
  role: 'owner' | 'member'
}

export type WorkspaceInvitation = {
  email: string
  token: string
  expiresAt: string
}

export type Patient = {
  id: string
  displayName: string
  email: string | null
  emailConsent: boolean
  emailConsentAt: string | null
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

export type PatientImportEntry = {
  externalId: string
  displayName: string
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
let csrfToken = ''
let activeWorkspaceId = ''

export function googleAuthLoginUrl(redirectTo = '/') {
  const query = new URLSearchParams({ redirect_to: redirectTo })
  return `${API_BASE_URL}/api/auth/google/login?${query.toString()}`
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) headers.set('X-CSRF-Token', csrfToken)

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

type UserWire = { id: string; email: string; is_admin: boolean }
type SessionWire = { user: UserWire; csrf_token: string; workspace_id: string }
type WorkspaceWire = { id: string; name: string; role: Workspace['role']; owner_email: string }
type WorkspaceMemberWire = { id: string; email: string; role: WorkspaceMember['role'] }
type WorkspaceInvitationWire = { email: string; token: string; expires_at: string }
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

function parseUser(wire: UserWire): User {
  return { id: wire.id, email: wire.email, isAdmin: wire.is_admin }
}

function parseWorkspace(wire: WorkspaceWire): Workspace {
  return { id: wire.id, name: wire.name, role: wire.role, ownerEmail: wire.owner_email }
}

function parseWorkspaceMember(wire: WorkspaceMemberWire): WorkspaceMember {
  return { id: wire.id, email: wire.email, role: wire.role }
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
  async googleAuthConfig() {
    const config = await request<{ client_id: string | null }>('/api/auth/google/config')
    return { clientId: config.client_id }
  },

  async login(email: string, password: string) {
    const session = await request<SessionWire>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    csrfToken = session.csrf_token
    activeWorkspaceId = session.workspace_id
    return parseUser(session.user)
  },

  async session() {
    const session = await request<SessionWire>('/api/auth/session')
    csrfToken = session.csrf_token
    activeWorkspaceId = session.workspace_id
    return parseUser(session.user)
  },

  getActiveWorkspaceId() {
    return activeWorkspaceId
  },

  async switchWorkspace(workspaceId: string) {
    const session = await request<SessionWire>('/api/auth/workspace', {
      method: 'PUT',
      body: JSON.stringify({ workspace_id: workspaceId }),
    })
    csrfToken = session.csrf_token
    activeWorkspaceId = session.workspace_id
    return parseUser(session.user)
  },

  async listWorkspaces() {
    return (await request<WorkspaceWire[]>('/api/workspaces')).map(parseWorkspace)
  },

  async renameWorkspace(name: string) {
    return parseWorkspace(await request<WorkspaceWire>('/api/workspaces/current', {
      method: 'PUT',
      body: JSON.stringify({ name }),
    }))
  },

  async listWorkspaceMembers() {
    return (await request<WorkspaceMemberWire[]>('/api/workspaces/current/members')).map(parseWorkspaceMember)
  },

  removeWorkspaceMember(memberId: string) {
    return request<void>(`/api/workspaces/current/members/${encodeURIComponent(memberId)}`, { method: 'DELETE' })
  },

  async createWorkspaceInvitation(email: string) {
    const invite = await request<WorkspaceInvitationWire>('/api/workspaces/current/invitations', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
    return { email: invite.email, token: invite.token, expiresAt: invite.expires_at } satisfies WorkspaceInvitation
  },

  async acceptWorkspaceInvitation(token: string, password: string) {
    const session = await request<SessionWire>('/api/workspace-invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    })
    csrfToken = session.csrf_token
    activeWorkspaceId = session.workspace_id
    return parseUser(session.user)
  },

  acceptExistingWorkspaceInvitation(token: string) {
    return request<WorkspaceWire>('/api/workspace-invitations/accept-existing', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }).then(parseWorkspace)
  },

  async logout() {
    try {
      await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
    } finally {
      csrfToken = ''
      activeWorkspaceId = ''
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

  async importPatients(sourceId: string, patients: PatientImportEntry[]) {
    const result = await request<PatientImportWire>('/api/connectors/patients/import', {
      method: 'POST',
      body: JSON.stringify({
        source_id: sourceId,
        patients: patients.map((patient) => ({
          external_id: patient.externalId,
          display_name: patient.displayName,
        })),
      }),
    })
    return parsePatientImport(result)
  },

  async importFhirPatients(sourceId: string, bundle: Record<string, unknown>) {
    const result = await request<PatientImportWire>('/api/connectors/patients/fhir', {
      method: 'POST',
      body: JSON.stringify({ source_id: sourceId, bundle }),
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
