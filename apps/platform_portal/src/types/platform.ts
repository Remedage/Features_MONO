export type ServiceCode = "meddocs" | "ptmanage" | "scheduler"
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

export interface PortalMessage {
  text: string
  tone: "success" | "error" | "info"
}
