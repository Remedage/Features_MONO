import type {
  Hospital,
  Invitation,
  PlatformUser,
  PortalSession,
  RoleCode,
  ServiceCode,
} from "../types/platform"

const apiBaseUrl = (import.meta.env.VITE_PLATFORM_API_URL ?? "").replace(/\/$/, "")

export class PlatformApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "PlatformApiError"
    this.status = status
  }
}

async function request<T>(path: string, options: RequestInit = {}, csrfToken?: string): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body !== undefined) headers.set("Content-Type", "application/json")
  if (options.method && options.method !== "GET" && csrfToken) {
    headers.set("X-Platform-CSRF", csrfToken)
  }
  const response = await fetch(`${apiBaseUrl}${path}`, {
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
    throw new PlatformApiError(detail, response.status)
  }
  return data as T
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value)
}

export const platformApi = {
  getSession: () => request<PortalSession>("/api/session"),
  getHospitals: () => request<Hospital[]>("/api/admin/hospitals"),
  getUsers: () => request<PlatformUser[]>("/api/admin/users"),
  getInvitations: () => request<Invitation[]>("/api/admin/invitations"),
  createLocalDevSession: () => request<{ active: boolean; mode: string }>("/api/dev/local-session", { method: "POST" }),
  setActiveHospital: (hospitalId: string, csrfToken: string) => request<{ id: string; name: string }>(
    "/api/session/active-hospital",
    { method: "POST", body: jsonBody({ hospital_id: hospitalId }) },
    csrfToken,
  ),
  createHospital: (input: { name: string; slug: string; enabled_services: ServiceCode[] }, csrfToken: string) => request<Hospital>(
    "/api/admin/hospitals",
    { method: "POST", body: jsonBody(input) },
    csrfToken,
  ),
  updateHospitalService: (hospitalId: string, serviceCode: ServiceCode, isEnabled: boolean, csrfToken: string) => request<unknown>(
    `/api/admin/hospitals/${hospitalId}/services/${serviceCode}`,
    { method: "PUT", body: jsonBody({ is_enabled: isEnabled }) },
    csrfToken,
  ),
  inviteUser: (input: { email: string; display_name: string }, csrfToken: string) => request<Invitation & { message: string }>(
    "/api/admin/users",
    { method: "POST", body: jsonBody(input) },
    csrfToken,
  ),
  grantService: (input: { hospital_id: string; user_id: string; service_code: ServiceCode; role_code: RoleCode }, csrfToken: string) => request<unknown>(
    "/api/admin/service-grants",
    { method: "POST", body: jsonBody(input) },
    csrfToken,
  ),
  revokeService: (grantId: string, csrfToken: string) => request<null>(
    `/api/admin/service-grants/${grantId}`,
    { method: "DELETE" },
    csrfToken,
  ),
  logout: (csrfToken: string) => request<{ logout_url: string }>(
    `/api/auth/logout?return_to=${encodeURIComponent(window.location.origin)}`,
    { method: "POST" },
    csrfToken,
  ),
  loginUrl: () => {
    const returnTo = encodeURIComponent(window.location.origin)
    return `${apiBaseUrl}/auth/login?return_to=${returnTo}`
  },
}
