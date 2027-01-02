import type {
  LabDocument,
  LabOrder,
  LabOrderDetail,
  LabPatient,
  LabSummary,
  LabTest,
  OrderPriority,
  OrderStatus,
  PlatformSession,
  ReportContent,
  ReportTemplatesResponse,
} from "../types"

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "")
export const PLATFORM_API = (import.meta.env.VITE_PLATFORM_API_URL ?? "").replace(/\/+$/, "")

let platformCsrfToken = ""

export class LabApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "LabApiError"
    this.status = status
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body !== undefined) headers.set("Content-Type", "application/json")
  if (options.method && options.method !== "GET" && platformCsrfToken) {
    headers.set("X-Platform-CSRF", platformCsrfToken)
  }
  const response = await fetch(`${API_BASE}${path}`, {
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
    throw new LabApiError(detail, response.status)
  }
  return data as T
}

function json(value: unknown): string {
  return JSON.stringify(value)
}

export const labApi = {
  /** Loads the platform session and shares its CSRF token with lab requests. */
  session: async (): Promise<PlatformSession | null> => {
    const response = await fetch(`${PLATFORM_API}/api/session`, { credentials: "include" })
    if (!response.ok) return null
    const session = (await response.json()) as PlatformSession
    platformCsrfToken = session.csrf_token
    return session
  },
  loginUrl: () => `${PLATFORM_API}/auth/login?return_to=${encodeURIComponent(window.location.origin)}`,
  portalUrl: () => `${PLATFORM_API}`,

  summary: () => request<LabSummary>("/api/lab/summary"),
  patients: (q?: string) => request<LabPatient[]>(`/api/lab/patients${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  syncPatients: () => request<{ created: number; updated: number; unchanged: number }>("/api/connectors/patients/sync", { method: "POST" }),
  tests: (params?: { q?: string; include_inactive?: boolean }) => {
    const search = new URLSearchParams()
    if (params?.q) search.set("q", params.q)
    if (params?.include_inactive) search.set("include_inactive", "true")
    const suffix = search.size ? `?${search.toString()}` : ""
    return request<LabTest[]>(`/api/lab/tests${suffix}`)
  },
  createTest: (input: {
    code: string
    name: string
    category?: string | null
    unit?: string | null
    reference_low?: number | null
    reference_high?: number | null
    notes?: string | null
  }) => request<LabTest>("/api/lab/tests", { method: "POST", body: json(input) }),
  updateTest: (id: string, input: Partial<{
    code: string
    name: string
    category: string | null
    unit: string | null
    reference_low: number | null
    reference_high: number | null
    notes: string | null
    is_active: boolean
  }>) => request<LabTest>(`/api/lab/tests/${id}`, { method: "PATCH", body: json(input) }),
  orders: (params?: { status?: OrderStatus; patient_id?: string }) => {
    const search = new URLSearchParams()
    if (params?.status) search.set("status", params.status)
    if (params?.patient_id) search.set("patient_id", params.patient_id)
    const suffix = search.size ? `?${search.toString()}` : ""
    return request<LabOrder[]>(`/api/lab/orders${suffix}`)
  },
  orderDetail: (id: string) => request<LabOrderDetail>(`/api/lab/orders/${id}`),
  createOrder: (input: {
    patient_id: string
    priority?: OrderPriority
    clinical_notes?: string
    items: string[]
  }) => request<LabOrderDetail>("/api/lab/orders", { method: "POST", body: json(input) }),
  updateOrder: (id: string, input: Partial<{
    status: OrderStatus
    priority: OrderPriority
    clinical_notes: string | null
  }>) => request<LabOrderDetail>(`/api/lab/orders/${id}`, { method: "PATCH", body: json(input) }),
  recordResult: (orderId: string, itemId: string, input: {
    result_value: string
    is_abnormal?: boolean
    note?: string
  }) => request<LabOrderDetail>(`/api/lab/orders/${orderId}/items/${itemId}/result`, { method: "POST", body: json(input) }),

  reportTemplates: () => request<ReportTemplatesResponse>("/api/lab/report-templates"),
  documents: (orderId?: string) =>
    request<LabDocument[]>(`/api/lab/documents${orderId ? `?order_id=${encodeURIComponent(orderId)}` : ""}`),
  createDocument: (orderId: string, input: {
    template_source: "system" | "custom"
    template_id: string
    template_slug?: string | null
    template_title: string
    template_version?: number | null
    title: string
    content: ReportContent
  }) => request<LabDocument>(`/api/lab/orders/${orderId}/documents`, { method: "POST", body: json(input) }),
  updateDocument: (id: string, input: { title?: string; content?: ReportContent }) =>
    request<LabDocument>(`/api/lab/documents/${id}`, { method: "PATCH", body: json(input) }),
  finalizeDocument: (id: string) =>
    request<LabDocument>(`/api/lab/documents/${id}/finalize`, { method: "POST" }),
}
