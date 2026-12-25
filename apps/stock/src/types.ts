export type ItemKind = "product" | "drug" | "equipment"
export type EquipmentStatus = "in_service" | "maintenance" | "retired"
export type MovementType = "receive" | "issue" | "adjust" | "write_off" | "return"

export interface StockItem {
  id: string
  hospital_id: string
  kind: ItemKind
  name: string
  sku: string | null
  category: string | null
  unit: string | null
  reorder_level: number | null
  notes: string | null
  is_active: boolean
  on_hand: number
  total_units: number
  created_at: string
  updated_at: string
}

export interface DrugBatch {
  id: string
  hospital_id: string
  item_id: string
  item_name?: string
  item_sku?: string | null
  item_unit?: string | null
  batch_number: string
  expiry_date: string | null
  quantity_on_hand: number
  unit_cost: number | null
  received_at: string
  created_at: string
}

export interface EquipmentAsset {
  id: string
  hospital_id: string
  item_id: string
  item_name?: string
  item_sku?: string | null
  serial_number: string | null
  status: EquipmentStatus
  location: string | null
  last_maintenance_at: string | null
  next_maintenance_due: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface StockMovement {
  id: string
  hospital_id: string
  item_id: string
  item_name?: string
  item_kind?: ItemKind
  item_unit?: string | null
  movement_type: MovementType
  quantity: number
  batch_id: string | null
  asset_id: string | null
  batch_number?: string | null
  serial_number?: string | null
  reason: string | null
  note: string | null
  actor_user_id: string
  actor_name: string | null
  created_at: string
}

export interface StockSummary {
  items: { total: number; products: number; drugs: number; equipment: number }
  low_stock_products: number
  expiring_batches_30d: number
  equipment: { in_service: number; maintenance: number; retired: number }
}

export interface ItemDetail {
  item: StockItem
  batches: DrugBatch[]
  assets: EquipmentAsset[]
  movements: StockMovement[]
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

export interface StockMessage {
  text: string
  tone: "success" | "error" | "info"
}
