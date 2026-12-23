export type ServiceCode = "meddocs" | "ptmanage" | "scheduler"
export type RoleCode = "doctor_nurse" | "admin"

export interface ServiceGrant {
  id?: string
  service_code: ServiceCode
  role_code: RoleCode | "platform_superadmin"
  is_enabled: boolean
}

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

export interface PlatformUser {
  id: string
  email: string | null
  email_verified: boolean
  display_name: string
  global_role: string
  is_active: boolean
  memberships: Record<string, {
    hospital_id: string
    is_active: boolean
    grants: ServiceGrant[]
  }>
}

export interface Invitation {
  id: string
  display_name: string
  email: string
  expires_at: string
  message?: string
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
  session_expires_at: string
}

export interface PortalState {
  session: PortalSession
  hospitals: Hospital[]
  users: PlatformUser[]
  invitations: Invitation[]
}

export interface PortalMessage {
  text: string
  tone: "success" | "error" | "info"
}
