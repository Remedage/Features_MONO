import type { PortalSession, StaffEvent, StaffTask } from "../types/platform"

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
  getTasks: (includeCompleted = false) =>
    request<StaffTask[]>(`/api/staff/tasks?include_completed=${includeCompleted}`),
  createTask: (input: { title: string; notes?: string; due_at?: string }, csrfToken: string) =>
    request<StaffTask>("/api/staff/tasks", { method: "POST", body: jsonBody(input) }, csrfToken),
  updateTask: (taskId: string, input: { title?: string; notes?: string; due_at?: string; status?: "open" | "completed" }, csrfToken: string) =>
    request<StaffTask>(`/api/staff/tasks/${taskId}`, { method: "PATCH", body: jsonBody(input) }, csrfToken),
  deleteTask: (taskId: string, csrfToken: string) =>
    request<null>(`/api/staff/tasks/${taskId}`, { method: "DELETE" }, csrfToken),
  getEvents: () => request<StaffEvent[]>("/api/staff/events"),
  setActiveHospital: (hospitalId: string, csrfToken: string) => request<{ id: string; name: string }>(
    "/api/session/active-hospital",
    { method: "POST", body: jsonBody({ hospital_id: hospitalId }) },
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
