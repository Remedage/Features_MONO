import type { RoleCode, ServiceCode } from "./types"

export const serviceNames: Record<ServiceCode, string> = {
  meddocs: "MedDocs",
  ptmanage: "PtManage",
  scheduler: "Scheduler",
  stock: "StockManager",
  lab_report: "LabReport",
}

export const serviceDescriptions: Record<ServiceCode, string> = {
  meddocs: "Reusable documentation flows",
  ptmanage: "Patient records and documents",
  scheduler: "Appointments and schedules",
  stock: "Inventory, drugs, and equipment tracking",
  lab_report: "Lab test catalog, orders, and results",
}

export const roleOptions: Array<{ value: RoleCode; label: string }> = [
  { value: "doctor_nurse", label: "Doctor / Nurse · View and edit" },
  { value: "admin", label: "Admin · View only" },
]

export const allServiceCodes = Object.keys(serviceNames) as ServiceCode[]

export function createUrlSlug(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "")
}
