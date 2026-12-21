const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8001"

// Shared client/server types for patient intake, care workflow, treatment, and sign-in.
export type Stage = "reception" | "assessment" | "treatment" | "follow_up" | "completed"
export type Patient = {
  id: string; first_name: string; last_name: string; date_of_birth: string | null
  phone: string | null; email: string | null; address: string | null; emergency_contact: string | null
  reason_for_visit: string | null; medical_history: string | null; allergies: string | null
  workflow_stage: Stage; reception_notes: string | null; assessment_notes: string | null
  treatment_plan: string | null; follow_up_notes: string | null; completion_notes: string | null
  created_at: string; updated_at: string
}
export type Treatment = {
  id: string; patient_id: string; treatment_date: string; diagnosis: string; procedures: string | null
  treatment_plan: string | null; medications: string | null; response: string | null; notes: string | null
  created_at: string
}
export type PatientInput = Pick<Patient, "first_name" | "last_name"> & Partial<Omit<Patient, "id" | "first_name" | "last_name" | "workflow_stage" | "created_at" | "updated_at" | "reception_notes" | "assessment_notes" | "treatment_plan" | "follow_up_notes" | "completion_notes">>
export type PatientScanFields = Partial<Pick<Patient, "first_name" | "last_name" | "date_of_birth" | "phone" | "email" | "address" | "emergency_contact" | "reason_for_visit" | "medical_history" | "allergies">>
export type WorkflowInput = { stage?: Stage; reception_notes?: string; assessment_notes?: string; treatment_plan?: string; follow_up_notes?: string; completion_notes?: string }
export type TreatmentInput = { treatment_date: string; diagnosis: string; procedures?: string; treatment_plan?: string; medications?: string; response?: string; notes?: string }
export type AuthUser = { id: string; display_name: string; email: string; created_at: string }
export type AuthStatus = { setup_required: boolean; authenticated: boolean; user: AuthUser | null }
export type AuthCredentials = { email: string; password: string }
export type AuthSetupInput = AuthCredentials & { display_name: string }

/** Sends JSON requests to the local API and raises errors for failed responses. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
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
  /** Checks first-admin setup and current browser-session status for AuthContext. */
  authStatus: () => request<AuthStatus>("/api/auth/status"),
  /** Redirects the browser into the API's Google sign-in flow from AuthPage. */
  startGoogleSignIn: () => window.location.assign(`${API_BASE}/api/auth/google`),
  /** Creates the workspace's first administrator from the AuthPage setup form. */
  setupAccount: (data: AuthSetupInput) => request<AuthUser>("/api/auth/setup", { method: "POST", body: JSON.stringify(data) }),
  /** Signs in a staff member from the AuthPage credentials form. */
  login: (data: AuthCredentials) => request<AuthUser>("/api/auth/login", { method: "POST", body: JSON.stringify(data) }),
  /** Ends the current browser session from the shared navigation. */
  logout: () => request<{ message: string }>("/api/auth/logout", { method: "POST" }),
  /** Loads the signed-in staff profile for protected pages. */
  currentUser: () => request<AuthUser>("/api/auth/me"),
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
  summary: (id: string) => request<{ patient: Patient; treatments: Treatment[]; generated_at: string }>(`/api/patients/${id}/summary`),
}
