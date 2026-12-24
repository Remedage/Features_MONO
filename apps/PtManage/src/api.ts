const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8001"
export const PLATFORM_API = (import.meta.env.VITE_PLATFORM_API_URL ?? "http://127.0.0.1:8003").replace(/\/+$/, "")
let platformCsrfToken = ""

// Shared client/server types for patient intake, care workflow, treatment, and sign-in.
export type Stage = "reception" | "assessment" | "treatment" | "follow_up" | "completed"
export type Patient = {
  id: string; hospital_id: string; first_name: string; last_name: string; date_of_birth: string | null
  phone: string | null; email: string | null; address: string | null; emergency_contact: string | null
  reason_for_visit: string | null; medical_history: string | null; allergies: string | null
  workflow_stage: Stage; reception_notes: string | null; assessment_notes: string | null
  treatment_plan: string | null; follow_up_notes: string | null; completion_notes: string | null
  created_at: string; updated_at: string
}
export type Treatment = {
  id: string; hospital_id: string; patient_id: string; treatment_date: string; diagnosis: string; procedures: string | null
  treatment_plan: string | null; medications: string | null; response: string | null; notes: string | null
  created_at: string
}
export type MedDocsWorkflow = { id: string; title: string; description: string; version: number }
export type MedDocsTemplate = {
  id: string; title: string; category: string; description: string
  sections: { key: string; title: string; fields: { key: string; title: string; type: string; columns?: string[]; row_labels?: string[] }[] }[]
}
export type ExpandedMedDocsWorkflow = {
  workflow: MedDocsWorkflow & { steps: { template_type: "system" | "private"; template_id: string }[] }
  templates: MedDocsTemplate[]
}
export type PatientDocument = {
  id: string; hospital_id: string; patient_id: string; meddocs_flow_id: string; meddocs_flow_version: number
  content_snapshot: Record<string, unknown>; status: "draft" | "final" | "archived"; version: number
  created_by_user_id: string; updated_by_user_id: string; supersedes_id: string | null
  archived_at: string | null; created_at: string; updated_at: string
}
export type PatientInput = Pick<Patient, "first_name" | "last_name"> & Partial<Omit<Patient, "id" | "first_name" | "last_name" | "workflow_stage" | "created_at" | "updated_at" | "reception_notes" | "assessment_notes" | "treatment_plan" | "follow_up_notes" | "completion_notes">>
export type PatientScanFields = Partial<Pick<Patient, "first_name" | "last_name" | "date_of_birth" | "phone" | "email" | "address" | "emergency_contact" | "reason_for_visit" | "medical_history" | "allergies">>
export type WorkflowInput = { stage?: Stage; reception_notes?: string; assessment_notes?: string; treatment_plan?: string; follow_up_notes?: string; completion_notes?: string }
export type TreatmentInput = { treatment_date: string; diagnosis: string; procedures?: string; treatment_plan?: string; medications?: string; response?: string; notes?: string }
export type AuthUser = { id: string; display_name: string; email: string; created_at: string; can_write: boolean }
export type AuthStatus = { setup_required: boolean; authenticated: boolean; user: AuthUser | null }

/** Sends JSON requests to the local API and raises errors for failed responses. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.method && !["GET", "HEAD", "OPTIONS"].includes(init.method.toUpperCase()) && platformCsrfToken) {
    headers.set("X-Platform-CSRF", platformCsrfToken)
  }
  if (!(init?.body instanceof Blob) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json")
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers,
  })
  if (!response.ok) {
    if (response.status === 401 && (path.startsWith("/api/patients") || path === "/api/auth/me")) {
      window.dispatchEvent(new Event("ptmanage:unauthorized"))
    }
    const body = await response.json().catch(() => null)
    throw new Error(body?.detail ?? `Request failed (${response.status})`)
  }
  return response.json() as Promise<T>
}

/** API calls used by the sign-in page, dashboard, patient list, and patient record. */
export const api = {
  /** Loads the platform session and shares its CSRF token with feature requests. */
  authStatus: async (): Promise<AuthStatus> => {
    const response = await fetch(`${PLATFORM_API}/api/session`, { credentials: "include" })
    if (!response.ok) return { setup_required: false, authenticated: false, user: null }
    const session = await response.json() as {
      csrf_token: string
      user: { id: string; display_name: string; email: string; global_role: string }
      active_hospital: { services: { service_code: string; role_code: string; is_enabled: boolean }[] } | null
    }
    platformCsrfToken = session.csrf_token
    const service = session.active_hospital?.services.find((grant) => grant.service_code === "ptmanage" && grant.is_enabled)
    const canWrite = session.user.global_role === "platform_superadmin" || service?.role_code === "doctor_nurse"
    return {
      setup_required: false,
      authenticated: true,
      user: { id: session.user.id, display_name: session.user.display_name, email: session.user.email, created_at: "", can_write: canWrite },
    }
  },
  /** Ends the current browser session through the project portal. */
  logout: async () => {
    const response = await fetch(`${PLATFORM_API}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: { "X-Platform-CSRF": platformCsrfToken },
    })
    if (!response.ok) throw new Error("Could not sign out through the project portal.")
    platformCsrfToken = ""
    return response.json() as Promise<{ message: string }>
  },
  /** Lists or searches records for the dashboard totals and Patients page. */
  patients: (q = "") => request<Patient[]>(`/api/patients${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  /** Loads a single record for the PatientRecord page. */
  patient: (id: string) => request<Patient>(`/api/patients/${id}`),
  /** Saves the new-patient intake form on the Patients page. */
  createPatient: (data: PatientInput) => request<Patient>("/api/patients", { method: "POST", body: JSON.stringify(data) }),
  /** Reads a scanned image and returns suggested reception fields for review. */
  scanIntakeDocument: (file: File) => request<{ fields: PatientScanFields }>("/api/patients/intake-scan", { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file }),
  /** Saves stage notes and current stage from the PatientRecord workflow panel. */
  updateWorkflow: (id: string, data: WorkflowInput) => request<Patient>(`/api/patients/${id}/workflow`, { method: "PATCH", body: JSON.stringify(data) }),
  /** Loads treatment history for the PatientRecord page and print summary. */
  treatments: (id: string) => request<Treatment[]>(`/api/patients/${id}/treatments`),
  /** Adds a treatment from the PatientRecord treatment-history form. */
  addTreatment: (id: string, data: TreatmentInput) => request<Treatment>(`/api/patients/${id}/treatments`, { method: "POST", body: JSON.stringify(data) }),
  /** Fetches the structured data used by the PatientRecord print summary. */
  summary: (id: string) => request<{ patient: Patient; treatments: Treatment[]; documents: PatientDocument[]; generated_at: string }>(`/api/patients/${id}/summary`),
  medDocsWorkflows: () => request<MedDocsWorkflow[]>("/api/meddocs/workflows"),
  medDocsWorkflow: (id: string) => request<ExpandedMedDocsWorkflow>(`/api/meddocs/workflows/${encodeURIComponent(id)}`),
  patientDocuments: (id: string) => request<PatientDocument[]>(`/api/patients/${encodeURIComponent(id)}/documents`),
  createPatientDocument: (id: string, flowId: string, content: Record<string, unknown>) => request<PatientDocument>(`/api/patients/${encodeURIComponent(id)}/documents`, { method: "POST", body: JSON.stringify({ flow_id: flowId, content_snapshot: content }) }),
  updatePatientDocument: (patientId: string, documentId: string, content: Record<string, unknown>) => request<PatientDocument>(`/api/patients/${encodeURIComponent(patientId)}/documents/${encodeURIComponent(documentId)}`, { method: "PATCH", body: JSON.stringify({ content_snapshot: content }) }),
  finalizePatientDocument: (patientId: string, documentId: string) => request<PatientDocument>(`/api/patients/${encodeURIComponent(patientId)}/documents/${encodeURIComponent(documentId)}/finalize`, { method: "POST", body: "{}" }),
  correctPatientDocument: (patientId: string, documentId: string, content: Record<string, unknown>) => request<PatientDocument>(`/api/patients/${encodeURIComponent(patientId)}/documents/${encodeURIComponent(documentId)}/corrections`, { method: "POST", body: JSON.stringify({ content_snapshot: content }) }),
  archivePatientDocument: (patientId: string, documentId: string) => request<PatientDocument>(`/api/patients/${encodeURIComponent(patientId)}/documents/${encodeURIComponent(documentId)}/archive`, { method: "POST", body: "{}" }),
}
