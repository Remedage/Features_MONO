export type OrderStatus = "ordered" | "collected" | "resulted" | "cancelled"
export type OrderPriority = "routine" | "urgent" | "stat"
export type ItemStatus = "pending" | "resulted"

export interface LabPatient {
  id: string
  display_name: string
  ptmanage_patient_id: string | null
  created_at: string
  updated_at: string
}

export interface LabTest {
  id: string
  hospital_id: string
  code: string
  name: string
  category: string | null
  unit: string | null
  reference_low: number | null
  reference_high: number | null
  notes: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface LabOrder {
  id: string
  hospital_id: string
  patient_id: string
  patient_display_name: string
  status: OrderStatus
  priority: OrderPriority
  clinical_notes: string | null
  ordered_by_user_id: string
  ordered_by_name: string | null
  item_count: number
  resulted_count: number
  created_at: string
  updated_at: string
}

export interface LabOrderItem {
  id: string
  order_id: string
  test_id: string
  test_code: string
  test_name: string
  test_unit: string | null
  test_category: string | null
  reference_low: number | null
  reference_high: number | null
  result_value: string | null
  is_abnormal: boolean | null
  status: ItemStatus
  note: string | null
  resulted_at: string | null
  resulted_by_name: string | null
  created_at: string
}

export interface LabOrderDetail {
  order: LabOrder
  items: LabOrderItem[]
}

export interface LabSummary {
  total: number
  ordered: number
  collected: number
  resulted: number
  cancelled: number
  pending_priority: number
  tests: number
  patients: number
}

export interface PlatformSession {
  user: {
    id: string
    email: string | null
    display_name: string
    global_role: string
  }
  csrf_token: string
  active_hospital: { id: string; name: string; slug: string } | null
  hospitals: { id: string; name: string; services: { service_code: string; is_enabled: boolean; role_code?: string }[] }[]
  services: Record<string, string>
  portal_url?: string | null
}

export interface LabMessage {
  text: string
  tone: "success" | "error" | "info"
}
