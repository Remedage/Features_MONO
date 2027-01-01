export type ServiceCode = "meddocs" | "ptmanage" | "scheduler" | "stock" | "lab_report"
export type RoleCode = "doctor_nurse" | "admin"

export interface HospitalService {
  service_code: ServiceCode
  is_enabled: boolean
  role_code?: RoleCode | "platform_superadmin"
}

export interface Hospital {
  id: string
  name: string
  slug: string
  is_active: boolean
  services: HospitalService[]
}

export interface PortalSession {
  user: {
    id: string
    email: string | null
    email_verified: boolean
    display_name: string
    global_role: string
  }
  csrf_token: string
  active_hospital: { id: string; name: string; slug: string } | null
  hospitals: Hospital[]
  services: Record<ServiceCode, string>
  portal_url?: string | null
  session_expires_at: string
}

export interface StaffTask {
  id: string
  hospital_id: string
  user_id: string
  title: string
  notes: string | null
  status: "open" | "completed"
  due_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface StaffEvent {
  id: string
  hospital_id: string
  created_by_user_id: string
  title: string
  notes: string | null
  starts_at: string
  ends_at: string | null
  created_at: string
}

export interface PortalMessage {
  text: string
  tone: "success" | "error" | "info"
}
