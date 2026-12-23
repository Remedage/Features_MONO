import type { RoleCode, ServiceCode } from "../../types/platform"

export const serviceNames: Record<ServiceCode, string> = {
  meddocs: "MedDocs",
  ptmanage: "PtManage",
  scheduler: "Scheduler",
}

export const roleOptions: Array<{ value: RoleCode; label: string }> = [
  { value: "doctor_nurse", label: "Doctor / Nurse · View and edit" },
  { value: "admin", label: "Admin · View only" },
]
