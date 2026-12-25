import type {
  ConsoleSession,
  Hospital,
  Invitation,
  PlatformUser,
  RoleCode,
  ServiceCode,
  StaffEvent,
  StaffTask,
} from "./types"

export class ConsoleApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "ConsoleApiError"
    this.status = status
  }
}

async function request<T>(baseUrl: string, path: string, options: RequestInit = {}, csrfToken?: string): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body !== undefined) headers.set("Content-Type", "application/json")
  if (options.method && options.method !== "GET" && csrfToken) {
    headers.set("X-Platform-CSRF", csrfToken)
  }
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
    credentials: "include",
  })
  if (response.status === 204) return null as T
  const data: unknown = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = typeof data === "object" && data !== null && "detail" in data
      ? String(data.detail)
      : `Request failed (${response.status}).`
    throw new ConsoleApiError(detail, response.status)
  }
  return data as T
}

const json = (value: unknown) => JSON.stringify(value)

export function createConsoleApi(baseUrl: string) {
  const base = baseUrl.replace(/\/+$/, "")
  return {
    getSession: () => request<ConsoleSession>(base, "/api/session"),
    getHospitals: () => request<Hospital[]>(base, "/api/admin/hospitals"),
    getUsers: () => request<PlatformUser[]>(base, "/api/admin/users"),
    getInvitations: () => request<Invitation[]>(base, "/api/admin/invitations"),
    getAllStaffTasks: () => request<StaffTask[]>(base, "/api/admin/staff-tasks"),
    createHospital: (input: { name: string; slug: string; enabled_services: ServiceCode[]; admin_email?: string; admin_display_name?: string }, csrf: string) =>
      request<Hospital>(base, "/api/admin/hospitals", { method: "POST", body: json(input) }, csrf),
    updateHospitalService: (hospitalId: string, serviceCode: ServiceCode, isEnabled: boolean, csrf: string) =>
      request<unknown>(base, `/api/admin/hospitals/${hospitalId}/services/${serviceCode}`, { method: "PUT", body: json({ is_enabled: isEnabled }) }, csrf),
    setHospitalActive: (hospitalId: string, isActive: boolean, csrf: string) =>
      request<unknown>(base, `/api/admin/hospitals/${hospitalId}/active`, { method: "PUT", body: json({ is_active: isActive }) }, csrf),
    inviteUser: (input: { email: string; display_name: string }, csrf: string) =>
      request<Invitation & { message?: string }>(base, "/api/admin/users", { method: "POST", body: json(input) }, csrf),
    grantService: (input: { hospital_id: string; user_id: string; service_code: ServiceCode; role_code: RoleCode }, csrf: string) =>
      request<unknown>(base, "/api/admin/service-grants", { method: "POST", body: json(input) }, csrf),
    revokeService: (grantId: string, csrf: string) =>
      request<null>(base, `/api/admin/service-grants/${grantId}`, { method: "DELETE" }, csrf),
    deactivateMembership: (hospitalId: string, userId: string, csrf: string) =>
      request<null>(base, `/api/admin/memberships/${hospitalId}/${userId}`, { method: "DELETE" }, csrf),
    createDevUser: (input: { email: string; display_name: string }) =>
      request<PlatformUser>(base, "/api/dev/users", { method: "POST", body: json(input) }),
    devSession: (userId?: string) =>
      request<{ active: boolean; mode: string }>(base, "/api/dev/local-session", {
        method: "POST",
        body: userId ? json({ user_id: userId }) : undefined,
      }),
    logout: (csrf: string, returnTo: string) =>
      request<{ logout_url: string }>(base, `/api/auth/logout?return_to=${encodeURIComponent(returnTo)}`, { method: "POST" }, csrf),
  }
}

export type ConsoleApi = ReturnType<typeof createConsoleApi>

interface HospitalContext {
  id: string
  name: string
  slug: string
  is_active: boolean
  services: { service_code: ServiceCode; is_enabled: boolean }[]
}

interface HospitalScopedUser {
  id: string
  email: string | null
  email_verified: boolean
  display_name: string
  global_role: string
  is_active: boolean
  membership: { is_admin: boolean; is_active: boolean }
  grants: { id: string; service_code: ServiceCode; role_code: RoleCode; is_enabled: boolean }[]
}

/**
 * Hospital-scoped variant of the console API: same method surface, but every
 * call is bound server-side to the caller's hospital (no hospital_id params).
 */
export function createHospitalConsoleApi(baseUrl: string) {
  const base = baseUrl.replace(/\/+$/, "")
  let hospitalCache: Promise<HospitalContext> | null = null
  const getContext = () => {
    hospitalCache ??= request<HospitalContext>(base, "/api/hospital/context")
    return hospitalCache
  }
  const toHospital = (context: HospitalContext): Hospital => ({
    id: context.id,
    name: context.name,
    slug: context.slug,
    is_active: context.is_active,
    services: context.services,
  })
  const unavailable = () => Promise.reject(new ConsoleApiError("Not available in the hospital console.", 400))
  return {
    getSession: () => request<ConsoleSession>(base, "/api/session"),
    getHospitals: async () => [toHospital(await getContext())],
    getUsers: async () => {
      const [context, users] = await Promise.all([
        getContext(),
        request<HospitalScopedUser[]>(base, "/api/hospital/users"),
      ])
      return users.map((user): PlatformUser => ({
        id: user.id,
        email: user.email,
        email_verified: user.email_verified,
        display_name: user.display_name,
        global_role: user.global_role,
        is_active: user.is_active,
        memberships: {
          [context.id]: {
            hospital_id: context.id,
            is_active: user.membership.is_active,
            is_admin: user.membership.is_admin,
            grants: user.grants,
          },
        },
      }))
    },
    getInvitations: () => request<Invitation[]>(base, "/api/hospital/invitations"),
    getStaffTasks: (statusFilter?: string) =>
      request<StaffTask[]>(base, `/api/hospital/staff-tasks${statusFilter ? `?status_filter=${statusFilter}` : ""}`),
    getEvents: () => request<StaffEvent[]>(base, "/api/hospital/events"),
    createEvent: (input: { title: string; notes?: string; starts_at: string; ends_at?: string }, csrf: string) =>
      request<StaffEvent>(base, "/api/hospital/events", { method: "POST", body: json(input) }, csrf),
    deleteEvent: (eventId: string, csrf: string) =>
      request<null>(base, `/api/hospital/events/${eventId}`, { method: "DELETE" }, csrf),
    createHospital: (_input: { name: string; slug: string; enabled_services: ServiceCode[]; admin_email?: string; admin_display_name?: string }, _csrf: string) =>
      unavailable() as Promise<Hospital>,
    updateHospitalService: (_hospitalId: string, serviceCode: ServiceCode, isEnabled: boolean, csrf: string) =>
      request<unknown>(base, `/api/hospital/services/${serviceCode}`, { method: "PUT", body: json({ is_enabled: isEnabled }) }, csrf),
    setHospitalActive: (_hospitalId: string, _isActive: boolean, _csrf: string) =>
      unavailable() as Promise<unknown>,
    inviteUser: (input: { email: string; display_name: string }, csrf: string) =>
      request<Invitation & { message?: string }>(base, "/api/hospital/invitations", { method: "POST", body: json(input) }, csrf),
    grantService: (input: { hospital_id: string; user_id: string; service_code: ServiceCode; role_code: RoleCode }, csrf: string) =>
      request<unknown>(base, "/api/hospital/service-grants", {
        method: "POST",
        body: json({ user_id: input.user_id, service_code: input.service_code, role_code: input.role_code }),
      }, csrf),
    revokeService: (grantId: string, csrf: string) =>
      request<null>(base, `/api/hospital/service-grants/${grantId}`, { method: "DELETE" }, csrf),
    deactivateMembership: (_hospitalId: string, userId: string, csrf: string) =>
      request<null>(base, `/api/hospital/memberships/${userId}`, { method: "DELETE" }, csrf),
    createDevUser: (input: { email: string; display_name: string; hospital_id?: string; is_admin?: boolean }) =>
      request<PlatformUser>(base, "/api/dev/users", { method: "POST", body: json(input) }),
    devSession: (userId?: string) =>
      request<{ active: boolean; mode: string }>(base, "/api/dev/local-session", {
        method: "POST",
        body: userId ? json({ user_id: userId }) : undefined,
      }),
    logout: (csrf: string, returnTo: string) =>
      request<{ logout_url: string }>(base, `/api/auth/logout?return_to=${encodeURIComponent(returnTo)}`, { method: "POST" }, csrf),
  }
}

export type HospitalConsoleApi = ReturnType<typeof createHospitalConsoleApi>
export type AnyConsoleApi = ConsoleApi | HospitalConsoleApi
