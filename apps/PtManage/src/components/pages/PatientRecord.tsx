import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useParams } from "react-router"
import { api, type ExpandedMedDocsWorkflow, type Patient, type PatientDocument, type Stage, type Treatment } from "@/api"
import { useAuth } from "@/components/AuthContext"
import { PatientDocumentPreview } from "@/components/PatientDocumentPreview"
import { useAlert } from "../../../../../packages/ui-kit/src/components/alert-toast"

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
  const { user } = useAuth()
  const canWrite = user?.can_write ?? false
  const alert = useAlert()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [treatments, setTreatments] = useState<Treatment[]>([])
  const [stage, setStage] = useState<Stage>("reception")
  const [note, setNote] = useState("")
  const [saved, setSaved] = useState(false)
  const [summary, setSummary] = useState(false)
  const [exportingWord, setExportingWord] = useState(false)
  const [documents, setDocuments] = useState<PatientDocument[]>([])
  const [availableFlows, setAvailableFlows] = useState<{ id: string; title: string; version: number }[]>([])
  const [selectedFlowId, setSelectedFlowId] = useState("")
  const [documentFlow, setDocumentFlow] = useState<ExpandedMedDocsWorkflow | null>(null)
  const [documentValues, setDocumentValues] = useState<Record<string, unknown>>({})
  const [previewDocument, setPreviewDocument] = useState<PatientDocument | null>(null)
  const imageFiles = useRef(new Map<string, File>())
  const [editingDocumentId, setEditingDocumentId] = useState<string | null>(null)
  const [correctingDocumentId, setCorrectingDocumentId] = useState<string | null>(null)
  const [documentBusy, setDocumentBusy] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  /** Refreshes record and treatment data after a treatment is added. */
  async function refresh() {
    try { const [person, records] = await Promise.all([api.patient(patientId), api.treatments(patientId)]); setPatient(person); setTreatments(records); setStage(person.workflow_stage); setLoadFailed(false) }
    catch (e) { alert.error(e instanceof Error ? e.message : "Could not load patient"); setLoadFailed(true) }
  }
  useEffect(() => {
    let active = true
    Promise.all([api.patient(patientId), api.treatments(patientId)]).then(([person, records]) => {
      if (active) { setPatient(person); setTreatments(records); setStage(person.workflow_stage); setNote(String(person.reception_notes ?? "")); setLoadFailed(false) }
    }).catch(e => { if (active) { alert.error(e instanceof Error ? e.message : "Could not load patient"); setLoadFailed(true) } })
    return () => { active = false }
  }, [alert, patientId])

  useEffect(() => {
    let active = true
    Promise.allSettled([api.patientDocuments(patientId), api.medDocsWorkflows()])
      .then(([savedDocumentsResult, flowsResult]) => {
        if (!active) return
        if (savedDocumentsResult.status === "fulfilled") setDocuments(savedDocumentsResult.value)
        else alert.error(savedDocumentsResult.reason instanceof Error ? savedDocumentsResult.reason.message : "Could not load patient documents.")
        if (flowsResult.status === "fulfilled") {
          setAvailableFlows(flowsResult.value)
          setSelectedFlowId((current) => current || flowsResult.value[0]?.id || "")
        }
      })
    return () => { active = false }
  }, [alert, patientId])

  function flowValueKey(templateIndex: number, sectionKey: string, fieldKey: string) {
    return `${templateIndex}:${sectionKey}:${fieldKey}`
  }

  function tableColumns(field: { columns?: string[] }) {
    return field.columns?.length ? field.columns : ["Column 1", "Column 2"]
  }

  function emptyTableValue(field: { columns?: string[]; row_labels?: string[] }) {
    const columns = tableColumns(field)
    const labels = field.row_labels?.length ? field.row_labels : [""]
    return { rowLabels: [...labels], rows: labels.map(() => columns.map(() => "")) }
  }

  function tableValue(field: { columns?: string[]; row_labels?: string[] }, raw: unknown) {
    const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as { rowLabels?: unknown; rows?: unknown } : null
    const rows = Array.isArray(record?.rows) ? record.rows as unknown[][] : null
    if (!rows) return emptyTableValue(field)
    const columns = tableColumns(field)
    const labels = Array.isArray(record?.rowLabels) ? record.rowLabels : []
    return {
      rowLabels: rows.map((_, index) => typeof labels[index] === "string" ? labels[index] as string : ""),
      rows: rows.map((row) => Array.isArray(row) ? columns.map((_, columnIndex) => typeof row[columnIndex] === "string" ? row[columnIndex] as string : "") : columns.map(() => "")),
    }
  }

  function updateTableCell(valueKey: string, field: { columns?: string[]; row_labels?: string[] }, rowIndex: number, columnIndex: number, cell: string) {
    setDocumentValues(current => {
      const value = tableValue(field, current[valueKey])
      const rows = value.rows.map((row, index) => index === rowIndex ? row.map((existing, cellIndex) => cellIndex === columnIndex ? cell : existing) : row)
      return { ...current, [valueKey]: { ...value, rows } }
    })
  }

  function updateTableRowLabel(valueKey: string, field: { columns?: string[]; row_labels?: string[] }, rowIndex: number, label: string) {
    setDocumentValues(current => {
      const value = tableValue(field, current[valueKey])
      return { ...current, [valueKey]: { ...value, rowLabels: value.rowLabels.map((existing, index) => index === rowIndex ? label : existing) } }
    })
  }

  function addTableRow(valueKey: string, field: { columns?: string[]; row_labels?: string[] }) {
    setDocumentValues(current => {
      const value = tableValue(field, current[valueKey])
      return { ...current, [valueKey]: { ...value, rowLabels: [...value.rowLabels, ""], rows: [...value.rows, tableColumns(field).map(() => "")] } }
    })
  }

  function removeTableRow(valueKey: string, field: { columns?: string[]; row_labels?: string[] }, rowIndex: number) {
    setDocumentValues(current => {
      const value = tableValue(field, current[valueKey])
      if (value.rows.length <= 1) return current
      return { ...current, [valueKey]: { ...value, rowLabels: value.rowLabels.filter((_, index) => index !== rowIndex), rows: value.rows.filter((_, index) => index !== rowIndex) } }
    })
  }

  function selectDocumentImage(valueKey: string, file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith("image/")) {
      alert.error("Choose an image file for this field.")
      return
    }
    if (file.size > 400 * 1024) {
      setDocumentValues(current => ({ ...current, [valueKey]: { name: file.name, note: "Image is over 400 KB and cannot be embedded in the saved document." } }))
      imageFiles.current.delete(valueKey)
      return
    }
    imageFiles.current.set(valueKey, file)
    setDocumentValues(current => ({ ...current, [valueKey]: { name: file.name, previewUrl: URL.createObjectURL(file) } }))
  }

  function readAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error ?? new Error("Could not read the image."))
      reader.readAsDataURL(file)
    })
  }

  async function embedDocumentImages(values: Record<string, unknown>) {
    const embedded = { ...values }
    for (const [valueKey, file] of imageFiles.current) {
      const existing = embedded[valueKey]
      const name = existing && typeof existing === "object" && !Array.isArray(existing) && typeof (existing as { name?: unknown }).name === "string"
        ? (existing as { name: string }).name
        : file.name
      embedded[valueKey] = { name, dataUrl: await readAsDataUrl(file) }
    }
    imageFiles.current.clear()
    return embedded
  }

  async function startFlow() {
    if (!selectedFlowId) return
    setDocumentBusy(true)
    try {
      setDocumentFlow(await api.medDocsWorkflow(selectedFlowId))
      setDocumentValues({})
      imageFiles.current.clear()
      setEditingDocumentId(null)
      setCorrectingDocumentId(null)
    } catch (reason) {
      alert.error(reason instanceof Error ? reason.message : "Could not open this MedDocs flow.")
    } finally {
      setDocumentBusy(false)
    }
  }

  function restoreDocument(document: PatientDocument, correction: boolean) {
    const workflow = document.content_snapshot.workflow
    const templates = document.content_snapshot.templates
    const values = document.content_snapshot.values
    if (!workflow || !Array.isArray(templates)) {
      alert.error("This saved document does not contain a reusable flow snapshot.")
      return
    }
    setDocumentFlow({ workflow: workflow as ExpandedMedDocsWorkflow["workflow"], templates: templates as ExpandedMedDocsWorkflow["templates"] })
    setDocumentValues(values && typeof values === "object" ? values as Record<string, unknown> : {})
    setEditingDocumentId(correction ? null : document.id)
    setCorrectingDocumentId(correction ? document.id : null)
    imageFiles.current.clear()
  }

  async function refreshDocuments() {
    setDocuments(await api.patientDocuments(patientId))
  }

  async function savePatientDocument(event: FormEvent) {
    event.preventDefault()
    if (!documentFlow) return
    const snapshot: Record<string, unknown> = {
      workflow: documentFlow.workflow,
      templates: documentFlow.templates,
      values: await embedDocumentImages(documentValues),
      saved_at: new Date().toISOString(),
    }
    setDocumentBusy(true)
    try {
      if (correctingDocumentId) {
        await api.correctPatientDocument(patientId, correctingDocumentId, snapshot)
      } else if (editingDocumentId) {
        await api.updatePatientDocument(patientId, editingDocumentId, snapshot)
      } else {
        await api.createPatientDocument(patientId, documentFlow.workflow.id, snapshot)
      }
      await refreshDocuments()
      setDocumentFlow(null)
      setEditingDocumentId(null)
      setCorrectingDocumentId(null)
      imageFiles.current.clear()
      alert.success("Patient documentation saved.")
    } catch (reason) {
      alert.error(reason instanceof Error ? reason.message : "Could not save patient documentation.")
    } finally {
      setDocumentBusy(false)
    }
  }

  async function finalizeDocument(documentId: string) {
    try {
      await api.finalizePatientDocument(patientId, documentId)
      await refreshDocuments()
      alert.success("Document finalized.")
    } catch (reason) {
      alert.error(reason instanceof Error ? reason.message : "Could not finalize the document.")
    }
  }

  async function archiveDocument(documentId: string) {
    try {
      await api.archivePatientDocument(patientId, documentId)
      await refreshDocuments()
      alert.success("Document archived.")
    } catch (reason) {
      alert.error(reason instanceof Error ? reason.message : "Could not archive the document.")
    }
  }

  /** Saves the selected workflow stage and its notes to the patient record. */
  async function saveWorkflow(e: FormEvent) {
    e.preventDefault(); const field = stages.find(s => s.id === stage)?.field
    if (!field) return
    try { const updated = await api.updateWorkflow(patientId, { stage, [field]: note }); setPatient(updated); setSaved(true); setTimeout(() => setSaved(false), 2500); alert.success("Workflow stage saved.") }
    catch (err) { alert.error(err instanceof Error ? err.message : "Could not save workflow") }
  }
  /** Adds a treatment entry and refreshes the treatment history panel. */
  async function addTreatment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget).entries())
    try { await api.addTreatment(patientId, { treatment_date: String(data.treatment_date), diagnosis: String(data.diagnosis), procedures: String(data.procedures || ""), treatment_plan: String(data.treatment_plan || ""), medications: String(data.medications || ""), response: String(data.response || "") }); e.currentTarget.reset(); await refresh(); alert.success("Treatment added.") }
    catch (err) { alert.error(err instanceof Error ? err.message : "Could not add treatment") }
  }
  /** Loads the structured summary and opens the browser print dialog. */
  async function printSummary() {
    try { await api.summary(patientId); setSummary(true); setTimeout(() => window.print(), 100) }
    catch (err) { alert.error(err instanceof Error ? err.message : "Could not prepare summary") }
  }
  /** Downloads the API-authorized patient summary as a Word document in this browser. */
  async function exportWordSummary() {
    setExportingWord(true)
    try {
      const data = await api.summary(patientId)
      const { downloadPatientSummaryDocx } = await import("@/patient-summary-docx")
      await downloadPatientSummaryDocx(data.patient, data.treatments, data.documents, data.generated_at)
      alert.success("Word summary downloaded.")
    } catch (err) {
      alert.error(err instanceof Error ? err.message : "Could not export the Word summary")
    } finally {
      setExportingWord(false)
    }
  }
  if (!patient) return <div className="space-y-4"><Link className="text-primary underline" to="/patients">← Patients</Link><p>{loadFailed ? "Patient record unavailable." : "Loading patient record…"}</p></div>

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4 print:hidden"><div><Link to="/patients" className="text-sm text-primary underline">← All patients</Link><h1 className="mt-3 text-3xl font-semibold">{patient.first_name} {patient.last_name}</h1><p className="mt-1 text-sm text-muted-foreground">{patient.phone || patient.email || "No contact details"} · Patient since {new Date(patient.created_at).toLocaleDateString()}</p></div><div className="flex flex-wrap gap-2"><button onClick={() => void printSummary()} className="rounded-xl border px-4 py-2.5 font-medium">Print / save PDF</button><button type="button" disabled={exportingWord} onClick={() => void exportWordSummary()} className="rounded-xl bg-primary px-4 py-2.5 font-medium text-primary-foreground disabled:cursor-wait disabled:opacity-60">{exportingWord ? "Preparing Word file\u2026" : "Download Word"}</button></div></div>
    {summary && <section className="rounded-2xl border bg-card p-6 print:border-0 print:p-0"><div className="mb-6 border-b pb-4"><p className="text-sm uppercase tracking-widest text-muted-foreground">Patient treatment summary</p><h2 className="mt-1 text-2xl font-semibold">{patient.first_name} {patient.last_name}</h2><p>{patient.date_of_birth || "Date of birth not recorded"} · {patient.phone || patient.email || "No contact details"}</p><p className="mt-2 text-sm">Reason for visit: {patient.reason_for_visit || "Not recorded"}</p></div><h3 className="mb-3 text-lg font-semibold">Treatments</h3>{treatments.length === 0 ? <p>No treatments recorded.</p> : treatments.map(t => <article key={t.id} className="mb-4 border-b pb-4"><p className="font-semibold">{new Date(t.treatment_date).toLocaleDateString()} · {t.diagnosis}</p>{t.procedures && <p>Procedures: {t.procedures}</p>}{t.treatment_plan && <p>Plan: {t.treatment_plan}</p>}{t.medications && <p>Medications: {t.medications}</p>}{t.response && <p>Response: {t.response}</p>}{t.notes && <p>Notes: {t.notes}</p>}</article>)}<h3 className="mb-3 mt-6 text-lg font-semibold">Saved documents</h3>{documents.length === 0 ? <p>No patient documents saved.</p> : documents.map(document => { const snapshot = document.content_snapshot as { workflow?: { title?: string } } | undefined; return <article key={document.id} className="mb-3 border-b pb-3"><p className="font-medium">{snapshot?.workflow?.title || "Patient document"} · v{document.version}</p><p className="text-sm capitalize text-muted-foreground">{document.status} · Updated {new Date(document.updated_at).toLocaleString()}</p></article> })}<button onClick={() => setSummary(false)} className="mt-4 rounded-xl border px-3 py-2 print:hidden">Close summary</button></section>}
    <section className="rounded-2xl border bg-card p-5 print:hidden"><h2 className="mb-4 text-lg font-semibold">Patient details</h2><div className="grid gap-3 text-sm sm:grid-cols-2"><p><span className="text-muted-foreground">DOB</span><br />{patient.date_of_birth || "—"}</p><p><span className="text-muted-foreground">Emergency contact</span><br />{patient.emergency_contact || "—"}</p><p><span className="text-muted-foreground">Medical history</span><br />{patient.medical_history || "—"}</p><p><span className="text-muted-foreground">Allergies</span><br />{patient.allergies || "—"}</p></div></section>
    <section className="rounded-2xl border bg-card p-5 print:hidden"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Care workflow</h2><span className="rounded-full bg-secondary px-3 py-1 text-xs capitalize">Current: {patient.workflow_stage.replace("_", " ")}</span></div><div role="tablist" aria-label="Patient workflow" className="mb-5 flex flex-wrap gap-2">{stages.map(s => <button key={s.id} role="tab" aria-selected={stage === s.id} onClick={() => { setStage(s.id); setNote(String(patient[s.field] ?? "")) }} className={`rounded-xl px-3 py-2 text-sm ${stage === s.id ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{s.label}</button>)}</div><form onSubmit={saveWorkflow} className="space-y-3"><label className="block text-sm font-medium">{stages.find(s => s.id === stage)?.label} notes<textarea readOnly={!canWrite} className={`${fieldClass} mt-2`} rows={4} value={note} onChange={e => setNote(e.target.value)} /></label>{canWrite && <button className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground">Save stage</button>}{saved && <span role="status" className="ml-3 text-sm text-muted-foreground">Saved</span>}</form></section>
    <section className="space-y-4 rounded-2xl border bg-card p-5 print:hidden">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Hospital documentation</h2><p className="mt-1 text-sm text-muted-foreground">Run a reusable flow configured for this hospital. Each patient document stays attached to this record.</p></div>{canWrite && <div className="flex flex-wrap gap-2"><select aria-label="Documentation flow" className={fieldClass} value={selectedFlowId} onChange={event => setSelectedFlowId(event.target.value)}><option value="">Choose a flow</option>{availableFlows.map(flow => <option key={flow.id} value={flow.id}>{flow.title} · v{flow.version}</option>)}</select><button type="button" disabled={!selectedFlowId || documentBusy} onClick={() => void startFlow()} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50">Start flow</button></div>}</div>
      {availableFlows.length === 0 && <p className="text-sm text-muted-foreground">No MedDocs flows are available for this hospital yet.</p>}
      {documentFlow && canWrite && <form onSubmit={savePatientDocument} className="space-y-5 rounded-xl bg-muted/30 p-4">
        <div><h3 className="font-semibold">{documentFlow.workflow.title}</h3><p className="text-xs text-muted-foreground">MedDocs flow version {documentFlow.workflow.version}</p></div>
        {documentFlow.templates.map((template, templateIndex) => (
          <section key={`${template.id}-${templateIndex}`} className="space-y-3 border-t pt-4">
            <h4 className="font-medium">{template.title}</h4>
            {template.sections.map((section) => (
              <div key={section.key} className="space-y-2">
                <h5 className="text-sm font-medium">{section.title}</h5>
                {section.fields.length ? section.fields.map((field) => {
                  const valueKey = flowValueKey(templateIndex, section.key, field.key)
                  const value = documentValues[valueKey]
                  const textValue = typeof value === "string" ? value : ""
                  if (field.type === "table") {
                    const table = tableValue(field, value)
                    const columns = tableColumns(field)
                    return <div key={field.key} className="space-y-2 text-sm">
                      <p className="font-medium">{field.title}</p>
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-sm">
                          <thead><tr><th className="min-w-36 border bg-muted/40 p-2 text-left">Row name (optional)</th>{columns.map((column, columnIndex) => <th key={columnIndex} className="min-w-32 border bg-muted/40 p-2 text-left">{column}</th>)}<th className="border bg-muted/40 p-2" /></tr></thead>
                          <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>
                            <td className="border p-2"><input aria-label={`${field.title} row ${rowIndex + 1} name, optional`} className={fieldClass} value={table.rowLabels[rowIndex] ?? ""} onChange={event => updateTableRowLabel(valueKey, field, rowIndex, event.target.value)} placeholder="Optional row name" /></td>
                            {row.map((cell, columnIndex) => <td key={columnIndex} className="border p-2"><input aria-label={`${field.title} row ${rowIndex + 1}, ${columns[columnIndex]}`} className={fieldClass} value={cell} onChange={event => updateTableCell(valueKey, field, rowIndex, columnIndex, event.target.value)} /></td>)}
                            <td className="border p-2"><button type="button" disabled={table.rows.length <= 1} aria-label={`Remove row ${rowIndex + 1} from ${field.title}`} onClick={() => removeTableRow(valueKey, field, rowIndex)} className="rounded px-2 py-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40">×</button></td>
                          </tr>)}</tbody>
                        </table>
                      </div>
                      <button type="button" onClick={() => addTableRow(valueKey, field)} className="rounded-lg border px-3 py-2 text-sm font-medium">+ Add row</button>
                    </div>
                  }
                  if (field.type === "image") {
                    const image = value && typeof value === "object" && !Array.isArray(value) ? value as { name?: string; previewUrl?: string; dataUrl?: string; note?: string } : null
                    const previewSrc = image?.previewUrl ?? (typeof image?.dataUrl === "string" && image.dataUrl.startsWith("data:image/") ? image.dataUrl : "")
                    return <div key={field.key} className="space-y-2 text-sm">
                      <p className="font-medium">{field.title}</p>
                      <div className="space-y-3 rounded-lg border border-dashed p-4">
                        <label className="block text-sm font-medium" htmlFor={`patient-doc-image-${valueKey}`}>Choose an image from your files</label>
                        <input id={`patient-doc-image-${valueKey}`} type="file" accept="image/*" className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border file:bg-white file:px-4 file:py-2 file:font-medium hover:file:bg-muted" onChange={event => { selectDocumentImage(valueKey, event.currentTarget.files?.[0]); event.currentTarget.value = "" }} />
                        <p className="text-xs text-muted-foreground">Images up to 400 KB are embedded in the saved document; larger images keep only the file name.</p>
                        {image?.note && <p className="text-sm text-muted-foreground">{image.note}</p>}
                        {image?.name && <p className="text-sm text-muted-foreground">{image.name}</p>}
                        {previewSrc && <img src={previewSrc} alt={`${field.title} preview`} className="max-h-64 max-w-full rounded-lg border object-contain" />}
                      </div>
                    </div>
                  }
                  const multiline = field.type === "notes"
                  return <label key={field.key} className="block space-y-1 text-sm">{field.title}{multiline ? <textarea className={fieldClass} rows={3} value={textValue} onChange={event => setDocumentValues(current => ({ ...current, [valueKey]: event.target.value }))} /> : <input className={fieldClass} type={field.type === "number" || field.type === "date" || field.type === "time" ? field.type : "text"} value={textValue} onChange={event => setDocumentValues(current => ({ ...current, [valueKey]: event.target.value }))} />}</label>
                }) : <label className="block space-y-1 text-sm">Notes<textarea className={fieldClass} rows={3} value={typeof documentValues[flowValueKey(templateIndex, section.key, "content")] === "string" ? documentValues[flowValueKey(templateIndex, section.key, "content")] as string : ""} onChange={event => setDocumentValues(current => ({ ...current, [flowValueKey(templateIndex, section.key, "content")]: event.target.value }))} /></label>}
              </div>
            ))}
          </section>
        ))}
        <div className="flex flex-wrap gap-2"><button disabled={documentBusy} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50">{documentBusy ? "Saving…" : correctingDocumentId ? "Save correction draft" : editingDocumentId ? "Save draft changes" : "Save draft"}</button><button type="button" onClick={() => { setDocumentFlow(null); imageFiles.current.clear() }} className="rounded-xl border px-4 py-2.5 text-sm font-medium">Cancel</button></div>
      </form>}
      {documents.length > 0 && (
        <div className="divide-y rounded-xl border">
          {documents.map((document) => {
            const savedFlow = document.content_snapshot.workflow as { title?: string } | undefined
            return (
              <article key={document.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div>
                  <p className="font-medium">{savedFlow?.title || "Patient document"} · v{document.version}</p>
                  <p className="text-xs capitalize text-muted-foreground">{document.status} · Updated {new Date(document.updated_at).toLocaleString()}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setPreviewDocument(document)} className="rounded-lg border px-3 py-2 text-sm">Preview</button>
                  {canWrite && document.status === "draft" && (
                    <>
                      <button type="button" onClick={() => restoreDocument(document, false)} className="rounded-lg border px-3 py-2 text-sm">Edit draft</button>
                      <button type="button" onClick={() => void finalizeDocument(document.id)} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">Finalize</button>
                    </>
                  )}
                  {canWrite && document.status === "final" && (
                    <button type="button" onClick={() => restoreDocument(document, true)} className="rounded-lg border px-3 py-2 text-sm">Create correction</button>
                  )}
                  {canWrite && document.status !== "archived" && (
                    <button type="button" onClick={() => void archiveDocument(document.id)} className="rounded-lg border px-3 py-2 text-sm">Archive</button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
    <section className="space-y-4 rounded-2xl border bg-card p-5 print:hidden"><h2 className="text-lg font-semibold">Treatment history</h2>{canWrite && <form onSubmit={addTreatment} className="grid gap-3 rounded-xl bg-muted/40 p-4 sm:grid-cols-2"><h3 className="font-medium sm:col-span-2">Add treatment for this patient</h3><label className="space-y-1 text-sm">Date<input className={fieldClass} name="treatment_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></label><label className="space-y-1 text-sm">Diagnosis *<input className={fieldClass} name="diagnosis" required /></label><label className="space-y-1 text-sm sm:col-span-2">Procedures<textarea className={fieldClass} name="procedures" rows={2} /></label><label className="space-y-1 text-sm">Treatment plan<textarea className={fieldClass} name="treatment_plan" rows={2} /></label><label className="space-y-1 text-sm">Medications<textarea className={fieldClass} name="medications" rows={2} /></label><label className="space-y-1 text-sm sm:col-span-2">Response / notes<textarea className={fieldClass} name="response" rows={2} /></label><button className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground sm:col-span-2">Add treatment record</button></form>}{treatments.length === 0 ? <p className="text-sm text-muted-foreground">No treatment records yet.</p> : treatments.map(t => <article key={t.id} className="border-t py-3"><p className="font-medium">{new Date(t.treatment_date).toLocaleDateString()} · {t.diagnosis}</p><p className="whitespace-pre-wrap text-sm text-muted-foreground">{t.procedures || t.treatment_plan || t.response || "No additional details"}</p></article>)}</section>
    {previewDocument && <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 print:hidden" role="dialog" aria-modal="true" aria-label="Saved document preview">
      <div className="my-8 w-full max-w-4xl rounded-2xl bg-white p-6 shadow-xl sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Document preview</h2>
          <button type="button" onClick={() => setPreviewDocument(null)} className="rounded-lg border px-3 py-2 text-sm font-medium">Close</button>
        </div>
        <PatientDocumentPreview document={previewDocument} />
      </div>
    </div>}
  </div>
}
