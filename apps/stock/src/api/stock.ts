import type {
  DrugBatch,
  EquipmentAsset,
  EquipmentStatus,
  ItemDetail,
  ItemKind,
  PlatformSession,
  StockItem,
  StockMovement,
  StockSummary,
} from "../types"

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "")
export const PLATFORM_API = (import.meta.env.VITE_PLATFORM_API_URL ?? "").replace(/\/+$/, "")

let platformCsrfToken = ""

export class StockApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "StockApiError"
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
    throw new StockApiError(detail, response.status)
  }
  return data as T
}

function json(value: unknown): string {
  return JSON.stringify(value)
}

export const stockApi = {
  /** Loads the platform session and shares its CSRF token with stock requests. */
  session: async (): Promise<PlatformSession | null> => {
    const response = await fetch(`${PLATFORM_API}/api/session`, { credentials: "include" })
    if (!response.ok) return null
    const session = (await response.json()) as PlatformSession
    platformCsrfToken = session.csrf_token
    return session
  },
  loginUrl: () => `${PLATFORM_API}/auth/login?return_to=${encodeURIComponent(window.location.origin)}`,
  portalUrl: () => `${PLATFORM_API}`,

  summary: () => request<StockSummary>("/api/stock/summary"),
  items: (params?: { kind?: ItemKind; q?: string; include_inactive?: boolean }) => {
    const search = new URLSearchParams()
    if (params?.kind) search.set("kind", params.kind)
    if (params?.q) search.set("q", params.q)
    if (params?.include_inactive) search.set("include_inactive", "true")
    const suffix = search.size ? `?${search.toString()}` : ""
    return request<StockItem[]>(`/api/stock/items${suffix}`)
  },
  itemDetail: (id: string) => request<ItemDetail>(`/api/stock/items/${id}`),
  createItem: (input: {
    kind: ItemKind
    name: string
    sku?: string
    category?: string
    unit?: string
    reorder_level?: number
    notes?: string
  }) => request<StockItem>("/api/stock/items", { method: "POST", body: json(input) }),
  updateItem: (id: string, input: Partial<{
    name: string
    sku: string | null
    category: string | null
    unit: string | null
    reorder_level: number | null
    notes: string | null
    is_active: boolean
  }>) => request<StockItem>(`/api/stock/items/${id}`, { method: "PATCH", body: json(input) }),
  receive: (id: string, input: {
    quantity: number
    batch_number?: string
    expiry_date?: string
    unit_cost?: number
    note?: string
  }) => request<{ movement: StockMovement; batch_id: string | null }>(`/api/stock/items/${id}/receive`, { method: "POST", body: json(input) }),
  issue: (id: string, input: { quantity: number; batch_id?: string; note?: string }) =>
    request<StockMovement[]>(`/api/stock/items/${id}/issue`, { method: "POST", body: json(input) }),
  adjust: (id: string, input: { quantity: number; reason: string; batch_id?: string; note?: string }) =>
    request<StockMovement>(`/api/stock/items/${id}/adjust`, { method: "POST", body: json(input) }),
  movements: (itemId?: string, limit = 200) =>
    request<StockMovement[]>(`/api/stock/movements?limit=${limit}${itemId ? `&item_id=${itemId}` : ""}`),
  batches: (expiringWithinDays?: number) =>
    request<DrugBatch[]>(`/api/stock/batches${expiringWithinDays !== undefined ? `?expiring_within_days=${expiringWithinDays}` : ""}`),
  equipment: (status?: EquipmentStatus, itemId?: string) => {
    const search = new URLSearchParams()
    if (status) search.set("status", status)
    if (itemId) search.set("item_id", itemId)
    const suffix = search.size ? `?${search.toString()}` : ""
    return request<EquipmentAsset[]>(`/api/stock/equipment${suffix}`)
  },
  registerAsset: (input: {
    item_id: string
    serial_number?: string
    status?: EquipmentStatus
    location?: string
    notes?: string
  }) => request<EquipmentAsset>("/api/stock/equipment", { method: "POST", body: json(input) }),
  updateAsset: (id: string, input: Partial<{
    status: EquipmentStatus
    location: string | null
    last_maintenance_at: string | null
    next_maintenance_due: string | null
    notes: string | null
  }>) => request<EquipmentAsset>(`/api/stock/equipment/${id}`, { method: "PATCH", body: json(input) }),
}
