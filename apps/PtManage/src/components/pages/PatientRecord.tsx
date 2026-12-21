import { useEffect, useState, type FormEvent } from "react"
import { Link, useParams } from "react-router"
import { api, type Patient, type Stage, type Treatment } from "@/api"

const stages: { id: Stage; label: string; field: keyof Patient }[] = [
  { id: "reception", label: "Reception", field: "reception_notes" },
  { id: "assessment", label: "Assessment", field: "assessment_notes" },
  { id: "treatment", label: "Treatment plan", field: "treatment_plan" },
  { id: "follow_up", label: "Follow-up", field: "follow_up_notes" },
  { id: "completed", label: "Completion", field: "completion_notes" },
]
const fieldClass = "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"

/** Displays one patient's details, workflow stages, treatments, and print summary. */
export function PatientRecord() {
  const { patientId = "" } = useParams()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [treatments, setTreatments] = useState<Treatment[]>([])
  const [stage, setStage] = useState<Stage>("reception")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const [summary, setSummary] = useState(false)

  /** Refreshes record and treatment data after a treatment is added. */
  async function refresh() {
    try { const [person, records] = await Promise.all([api.patient(patientId), api.treatments(patientId)]); setPatient(person); setTreatments(records); setStage(person.workflow_stage) }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load patient") }
  }
  useEffect(() => {
    let active = true
    Promise.all([api.patient(patientId), api.treatments(patientId)]).then(([person, records]) => {
      if (active) { setPatient(person); setTreatments(records); setStage(person.workflow_stage); setNote(String(person.reception_notes ?? "")) }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load patient") })
    return () => { active = false }
  }, [patientId])

  /** Saves the selected workflow stage and its notes to the patient record. */
  async function saveWorkflow(e: FormEvent) {
    e.preventDefault(); const field = stages.find(s => s.id === stage)?.field
    if (!field) return
    try { const updated = await api.updateWorkflow(patientId, { stage, [field]: note }); setPatient(updated); setSaved(true); setTimeout(() => setSaved(false), 2500) }
    catch (err) { setError(err instanceof Error ? err.message : "Could not save workflow") }
  }
  /** Adds a treatment entry and refreshes the treatment history panel. */
  async function addTreatment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget).entries())
    try { await api.addTreatment(patientId, { treatment_date: String(data.treatment_date), diagnosis: String(data.diagnosis), procedures: String(data.procedures || ""), treatment_plan: String(data.treatment_plan || ""), medications: String(data.medications || ""), response: String(data.response || "") }); e.currentTarget.reset(); await refresh() }
    catch (err) { setError(err instanceof Error ? err.message : "Could not add treatment") }
  }
  /** Loads the structured summary and opens the browser print dialog. */
  async function printSummary() {
    try { await api.summary(patientId); setSummary(true); setTimeout(() => window.print(), 100) }
    catch (err) { setError(err instanceof Error ? err.message : "Could not prepare summary") }
  }
  if (!patient) return <div className="space-y-4"><Link className="text-primary underline" to="/patients">← Patients</Link><p>{error || "Loading patient record…"}</p></div>

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4 print:hidden"><div><Link to="/patients" className="text-sm text-primary underline">← All patients</Link><h1 className="mt-3 text-3xl font-semibold">{patient.first_name} {patient.last_name}</h1><p className="mt-1 text-sm text-muted-foreground">{patient.phone || patient.email || "No contact details"} · Patient since {new Date(patient.created_at).toLocaleDateString()}</p></div><button onClick={() => void printSummary()} className="rounded-xl border px-4 py-2.5 font-medium">Print treatment summary</button></div>
    {error && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">{error}</p>}
    {summary && <section className="rounded-2xl border bg-card p-6 print:border-0 print:p-0"><div className="mb-6 border-b pb-4"><p className="text-sm uppercase tracking-widest text-muted-foreground">Patient treatment summary</p><h2 className="mt-1 text-2xl font-semibold">{patient.first_name} {patient.last_name}</h2><p>{patient.date_of_birth || "Date of birth not recorded"} · {patient.phone || patient.email || "No contact details"}</p><p className="mt-2 text-sm">Reason for visit: {patient.reason_for_visit || "Not recorded"}</p></div><h3 className="mb-3 text-lg font-semibold">Treatments</h3>{treatments.length === 0 ? <p>No treatments recorded.</p> : treatments.map(t => <article key={t.id} className="mb-4 border-b pb-4"><p className="font-semibold">{new Date(t.treatment_date).toLocaleDateString()} · {t.diagnosis}</p>{t.procedures && <p>Procedures: {t.procedures}</p>}{t.treatment_plan && <p>Plan: {t.treatment_plan}</p>}{t.medications && <p>Medications: {t.medications}</p>}{t.response && <p>Response: {t.response}</p>}{t.notes && <p>Notes: {t.notes}</p>}</article>)}<button onClick={() => setSummary(false)} className="mt-4 rounded-xl border px-3 py-2 print:hidden">Close summary</button></section>}
    <section className="rounded-2xl border bg-card p-5 print:hidden"><h2 className="mb-4 text-lg font-semibold">Patient details</h2><div className="grid gap-3 text-sm sm:grid-cols-2"><p><span className="text-muted-foreground">DOB</span><br />{patient.date_of_birth || "—"}</p><p><span className="text-muted-foreground">Emergency contact</span><br />{patient.emergency_contact || "—"}</p><p><span className="text-muted-foreground">Medical history</span><br />{patient.medical_history || "—"}</p><p><span className="text-muted-foreground">Allergies</span><br />{patient.allergies || "—"}</p></div></section>
    <section className="rounded-2xl border bg-card p-5 print:hidden"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Care workflow</h2><span className="rounded-full bg-secondary px-3 py-1 text-xs capitalize">Current: {patient.workflow_stage.replace("_", " ")}</span></div><div role="tablist" aria-label="Patient workflow" className="mb-5 flex flex-wrap gap-2">{stages.map(s => <button key={s.id} role="tab" aria-selected={stage === s.id} onClick={() => { setStage(s.id); setNote(String(patient[s.field] ?? "")) }} className={`rounded-xl px-3 py-2 text-sm ${stage === s.id ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{s.label}</button>)}</div><form onSubmit={saveWorkflow} className="space-y-3"><label className="block text-sm font-medium">{stages.find(s => s.id === stage)?.label} notes<textarea className={`${fieldClass} mt-2`} rows={4} value={note} onChange={e => setNote(e.target.value)} /></label><button className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground">Save stage</button>{saved && <span role="status" className="ml-3 text-sm text-muted-foreground">Saved</span>}</form></section>
    <section className="space-y-4 rounded-2xl border bg-card p-5 print:hidden"><h2 className="text-lg font-semibold">Treatment history</h2><form onSubmit={addTreatment} className="grid gap-3 rounded-xl bg-muted/40 p-4 sm:grid-cols-2"><h3 className="font-medium sm:col-span-2">Add treatment for this patient</h3><label className="space-y-1 text-sm">Date<input className={fieldClass} name="treatment_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></label><label className="space-y-1 text-sm">Diagnosis *<input className={fieldClass} name="diagnosis" required /></label><label className="space-y-1 text-sm sm:col-span-2">Procedures<textarea className={fieldClass} name="procedures" rows={2} /></label><label className="space-y-1 text-sm">Treatment plan<textarea className={fieldClass} name="treatment_plan" rows={2} /></label><label className="space-y-1 text-sm">Medications<textarea className={fieldClass} name="medications" rows={2} /></label><label className="space-y-1 text-sm sm:col-span-2">Response / notes<textarea className={fieldClass} name="response" rows={2} /></label><button className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground sm:col-span-2">Add treatment record</button></form>{treatments.length === 0 ? <p className="text-sm text-muted-foreground">No treatment records yet.</p> : treatments.map(t => <article key={t.id} className="border-t py-3"><p className="font-medium">{new Date(t.treatment_date).toLocaleDateString()} · {t.diagnosis}</p><p className="whitespace-pre-wrap text-sm text-muted-foreground">{t.procedures || t.treatment_plan || t.response || "No additional details"}</p></article>)}</section>
  </div>
}
