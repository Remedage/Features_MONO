import { useEffect, useRef, useState } from "react"
import { CalendarDays } from "lucide-react"
import { Link, useParams } from "react-router"
import { API_BASE_URL, platformFetch } from "../../api-base"
import { useAuth } from "../auth-context"

type FieldType = "notes" | "text" | "number" | "date" | "time" | "table" | "image"

type FieldDefinition = {
  key: string
  title: string
  type: FieldType
  position: number
  columns: string[]
  row_labels?: string[]
}

type SectionDefinition = {
  key: string
  title: string
  position: number
  fields: FieldDefinition[]
}

type TemplateDefinition = {
  title: string
  sections: SectionDefinition[]
}

type WorkflowStep = {
  template_type: "system" | "private"
  template_id: string
}

type Workflow = {
  id: string
  title: string
  description: string
  steps: WorkflowStep[]
}

type EntryField = {
  id: string
  title: string
  type: FieldType
  value: string
  columns: string[]
  rowLabels: string[]
  rows: string[][]
  imageUrl?: string
  imageName?: string
  imageError?: string
}

type EntrySection = {
  id: string
  title: string
  templateTitle: string
  fields: EntryField[]
}

/** Expands ordered workflow references into blank entry sections for the workflow-use page. */
function makeEntrySections(workflow: Workflow, sourceTemplates: Map<string, TemplateDefinition>): EntrySection[] {
  return workflow.steps.flatMap((step, stepIndex) => {
    const key = `${step.template_type}:${step.template_id}`
    const template = sourceTemplates.get(key)
    if (!template) throw new Error("A template used by this workflow is no longer available.")
    return [...template.sections]
      .sort((left, right) => left.position - right.position)
      .map((section, sectionIndex) => ({
        id: `step-${stepIndex}-${section.key}`,
        title: section.title,
        templateTitle: template.title,
        fields: [...section.fields]
          .sort((left, right) => left.position - right.position)
          .map((field) => {
            const columns = field.type === "table" && field.columns.length > 0 ? field.columns : []
            const rowLabels = field.type === "table" ? field.row_labels?.length ? field.row_labels : [""] : []
            return {
              id: `step-${stepIndex}-${sectionIndex}-${field.key}`,
              title: field.title,
              type: field.type,
              value: "",
              columns,
              rowLabels,
              rows: rowLabels.map(() => columns.map(() => "")),
            }
          }),
      }))
  })
}

/** Workflow use (/workflows/:workflowId/use): requires sign-in before loading private definitions. */
export function WorkflowEntry() {
  const { workflowId = "" } = useParams()
  const { idToken, setIdToken } = useAuth()

  if (!idToken) {
    return (
      <section className="mx-auto max-w-4xl space-y-4">
        <Link className="text-sm font-medium text-teal-800 hover:underline" to="/workflows">&larr; Workflows</Link>
        <div className="space-y-3 rounded-xl border bg-white p-6">
          <h1 className="text-2xl font-semibold">Sign in from the top navigation to use this workflow</h1>
        </div>
      </section>
    )
  }
  return <WorkflowEntryContent key={`${idToken}:${workflowId}`} workflowId={workflowId} token={idToken} setIdToken={setIdToken} />
}

/** Loads the workflow's permitted templates and keeps combined document values in browser state. */
function WorkflowEntryContent({ workflowId, token, setIdToken }: {
  workflowId: string
  token: string
  setIdToken: (token: string | null) => void
}) {
  const [workflow, setWorkflow] = useState<Workflow | null>(null)
  const [sections, setSections] = useState<EntrySection[]>([])
  const [documentTitle, setDocumentTitle] = useState("")
  const [ready, setReady] = useState(false)
  const [error, setError] = useState("")
  const imageUrls = useRef(new Set<string>())
  const datePickerRefs = useRef(new Map<string, HTMLInputElement>())

  // Resolve the workflow and its system/private source definitions for the combined entry screen.
  useEffect(() => {
    const controller = new AbortController()

    platformFetch(`${API_BASE_URL}/api/me/workflows/${encodeURIComponent(workflowId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401) {
          setIdToken(null)
          throw new Error("Your portal session or hospital access is no longer active. Sign in through the project portal.")
        }
        if (!response.ok) throw new Error("Could not load this workflow.")
        return response.json() as Promise<Workflow>
      })
      .then(async (loadedWorkflow) => {
        const [privateResponse, systemTemplates] = await Promise.all([
          loadedWorkflow.steps.some((step) => step.template_type === "private")
            ? platformFetch(`${API_BASE_URL}/api/me/templates`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
            : Promise.resolve(null),
          Promise.all(loadedWorkflow.steps.filter((step) => step.template_type === "system").map(async (step): Promise<[string, TemplateDefinition]> => {
            const response = await platformFetch(`${API_BASE_URL}/api/templates/${encodeURIComponent(step.template_id)}`, { signal: controller.signal })
            if (!response.ok) throw new Error("A system template used by this workflow is no longer available.")
            return [`system:${step.template_id}`, await response.json() as TemplateDefinition]
          })),
        ])
        if (privateResponse?.status === 401) {
          setIdToken(null)
          throw new Error("Your portal session or hospital access is no longer active. Sign in through the project portal.")
        }
        if (privateResponse && !privateResponse.ok) throw new Error("Could not load your private templates.")
        const privateTemplates = privateResponse ? await privateResponse.json() as (TemplateDefinition & { id: string })[] : []
        const sourceTemplates = new Map<string, TemplateDefinition>(systemTemplates)
        privateTemplates.forEach((template) => sourceTemplates.set(`private:${template.id}`, template))
        setWorkflow(loadedWorkflow)
        setSections(makeEntrySections(loadedWorkflow, sourceTemplates))
        setDocumentTitle(loadedWorkflow.title)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not prepare this workflow.")
      })
    return () => controller.abort()
  }, [setIdToken, token, workflowId])

  // Release local image preview URLs when a workflow image is removed.
  useEffect(() => {
    const activeUrls = new Set(sections.flatMap((section) => section.fields.flatMap((field) => field.imageUrl ? [field.imageUrl] : [])))
    for (const imageUrl of imageUrls.current) {
      if (!activeUrls.has(imageUrl)) {
        URL.revokeObjectURL(imageUrl)
        imageUrls.current.delete(imageUrl)
      }
    }
  }, [sections])

  // Release any remaining workflow image previews when leaving the entry screen.
  useEffect(() => () => {
    for (const imageUrl of imageUrls.current) URL.revokeObjectURL(imageUrl)
    imageUrls.current.clear()
  }, [])

  /** Updates one combined-document field and marks the session-only draft as not ready. */
  function updateField(sectionId: string, fieldId: string, updates: Partial<EntryField>) {
    setSections((current) => current.map((section) => section.id === sectionId
      ? { ...section, fields: section.fields.map((field) => field.id === fieldId ? { ...field, ...updates } : field) }
      : section))
    setReady(false)
  }

  /** Opens the native date picker for a field in the combined workflow document. */
  function openDatePicker(fieldId: string) {
    const input = datePickerRefs.current.get(fieldId)
    if (input?.showPicker) input.showPicker()
    else input?.focus()
  }

  /** Changes one value in a workflow table without replacing its other cells. */
  function updateCell(section: EntrySection, field: EntryField, rowIndex: number, columnIndex: number, value: string) {
    const rows = field.rows.map((row, index) => index === rowIndex ? row.map((cell, cellIndex) => cellIndex === columnIndex ? value : cell) : row)
    updateField(section.id, field.id, { rows })
  }

  /** Adds a blank row to a table in the combined workflow entry. */
  function addRow(section: EntrySection, field: EntryField) {
    updateField(section.id, field.id, {
      rows: [...field.rows, field.columns.map(() => "")],
      rowLabels: [...field.rowLabels, ""],
    })
  }

  /** Removes one workflow-entry row while retaining at least one editable row. */
  function removeRow(section: EntrySection, field: EntryField, rowIndex: number) {
    if (field.rows.length <= 1) return
    updateField(section.id, field.id, {
      rows: field.rows.filter((_, index) => index !== rowIndex),
      rowLabels: field.rowLabels.filter((_, index) => index !== rowIndex),
    })
  }

  /** Validates an image and creates a local preview for this workflow session only. */
  function selectImage(section: EntrySection, field: EntryField, file?: File) {
    if (!file) return
    if (!file.type.startsWith("image/")) {
      updateField(section.id, field.id, { imageError: "Choose an image file." })
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      updateField(section.id, field.id, { imageError: "Choose an image smaller than 5 MB." })
      return
    }
    const imageUrl = URL.createObjectURL(file)
    imageUrls.current.add(imageUrl)
    updateField(section.id, field.id, { imageUrl, imageName: file.name, imageError: undefined })
  }

  const startedSections = sections.filter((section) => section.fields.some((field) => field.type === "image" ? Boolean(field.imageUrl) : field.type === "table" ? field.rows.some((row) => row.some((cell) => cell.trim())) : field.value.trim())).length

  return (
    <section className="mx-auto max-w-4xl space-y-8">
      <Link className="text-sm font-medium text-teal-800 hover:underline" to="/workflows">&larr; Workflows</Link>
      {!workflow && !error && <p role="status" className="text-sm text-muted-foreground">Loading workflow templates…</p>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {workflow && !error && <>
        <header className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Workflow · {workflow.steps.length} templates</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{workflow.title}</h1>
          {workflow.description && <p className="max-w-2xl leading-7 text-muted-foreground">{workflow.description}</p>}
          <p className="text-sm text-muted-foreground">Complete the combined documentation in one continuous page. Your entries stay in this browser session.</p>
        </header>
        <label className="block space-y-2 rounded-xl border bg-white p-5 text-sm font-semibold">Document name
          <input className="w-full rounded-lg border px-4 py-3 font-normal outline-none focus:ring-2 focus:ring-teal-600" value={documentTitle} onChange={(event) => { setDocumentTitle(event.target.value); setReady(false) }} />
        </label>
        <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
            <div><h2 className="font-semibold">Combined workflow document</h2><p className="mt-1 text-sm text-muted-foreground">Templates appear in the saved order.</p></div>
            <span className="text-sm text-muted-foreground">{startedSections} of {sections.length} sections started</span>
          </div>
          <div className="divide-y px-5 sm:px-8">
            {sections.map((section, sectionIndex) => (
              <section key={section.id} className="space-y-5 py-7">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">{section.templateTitle}</p>
                  <h2 className="text-xl font-semibold">{String(sectionIndex + 1).padStart(2, "0")} · {section.title}</h2>
                </div>
                {section.fields.map((field) => (
                  <div key={field.id} className="space-y-3">
                    <label className="block text-sm font-medium" htmlFor={`workflow-field-${field.id}`}>{field.title}</label>
                    {field.type === "notes" && <textarea id={`workflow-field-${field.id}`} className="min-h-32 w-full rounded-lg border px-4 py-3 leading-6" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} />}
                    {field.type === "text" && <input id={`workflow-field-${field.id}`} className="w-full rounded-lg border px-4 py-3" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} />}
                    {field.type === "number" && <input id={`workflow-field-${field.id}`} type="number" step="any" className="w-full rounded-lg border px-4 py-3" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} />}
                    {field.type === "date" && <div className="flex flex-wrap gap-2">
                      <input ref={(element) => { if (element) datePickerRefs.current.set(field.id, element); else datePickerRefs.current.delete(field.id) }} id={`workflow-field-${field.id}`} type="date" className="min-w-52 flex-1 rounded-lg border px-4 py-3" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} />
                      <button type="button" onClick={() => openDatePicker(field.id)} className="inline-flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium hover:bg-slate-50"><CalendarDays aria-hidden="true" size={18} />Choose date</button>
                    </div>}
                    {field.type === "time" && <input id={`workflow-field-${field.id}`} type="time" step={60} className="w-full rounded-lg border px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} />}
                    {field.type === "table" && <div className="space-y-3 overflow-x-auto">
                      <table className="w-full border-collapse text-sm"><thead><tr><th className="min-w-36 border bg-slate-50 p-2 text-left">Row name (optional)</th>{field.columns.map((column, index) => <th key={index} className="min-w-32 border bg-slate-50 p-2 text-left">{column}</th>)}</tr></thead>
                        <tbody>{field.rows.map((row, rowIndex) => <tr key={rowIndex}>
                          <td className="border p-2"><input aria-label={`${field.title} row ${rowIndex + 1} name, optional`} className="w-full min-w-32 rounded border px-2 py-2" value={field.rowLabels[rowIndex] ?? ""} onChange={(event) => updateField(section.id, field.id, { rowLabels: field.rowLabels.map((label, index) => index === rowIndex ? event.target.value : label) })} placeholder="Optional row name" /></td>
                          {row.map((cell, columnIndex) => <td key={columnIndex} className="border p-2"><input aria-label={`${field.title} row ${rowIndex + 1}, ${field.columns[columnIndex]}`} className="w-full min-w-28 rounded border px-2 py-2" value={cell} onChange={(event) => updateCell(section, field, rowIndex, columnIndex, event.target.value)} /></td>)}
                          <td className="border p-2"><button type="button" disabled={field.rows.length <= 1} aria-label={`Remove row ${rowIndex + 1} from ${field.title}`} onClick={() => removeRow(section, field, rowIndex)} className="rounded px-2 py-1 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-40">×</button></td>
                        </tr>)}</tbody>
                      </table>
                      <button type="button" onClick={() => addRow(section, field)} className="rounded-lg border px-3 py-2 text-sm font-medium">+ Add row</button>
                    </div>}
                    {field.type === "image" && <div className="space-y-3 rounded-lg border border-dashed p-4">
                      <label className="block text-sm font-medium" htmlFor={`workflow-image-${field.id}`}>Choose an image from your files</label>
                      <input id={`workflow-image-${field.id}`} type="file" accept="image/*" className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border file:bg-white file:px-4 file:py-2 file:font-medium hover:file:bg-slate-50" onChange={(event) => { selectImage(section, field, event.currentTarget.files?.[0]); event.currentTarget.value = "" }} />
                      <p className="text-xs text-muted-foreground">Image stays in this browser session only; maximum size: 5 MB.</p>
                      {field.imageError && <p role="alert" className="text-sm text-red-700">{field.imageError}</p>}
                      {field.imageName && <p className="text-sm text-muted-foreground">{field.imageName}</p>}
                      {field.imageUrl && <img src={field.imageUrl} alt={`${field.title} preview`} className="max-h-64 max-w-full rounded-lg border object-contain" />}
                      {field.imageUrl && <button type="button" onClick={() => updateField(section.id, field.id, { imageUrl: undefined, imageName: undefined })} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">Remove image</button>}
                    </div>}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-white p-5">
          <div><p className="font-semibold">Prepare this document</p><p className="mt-1 text-sm text-muted-foreground">This marks the session-only draft as ready. It is not saved or submitted.</p></div>
          <button type="button" disabled={!documentTitle.trim()} onClick={() => setReady(true)} className="rounded-lg bg-teal-800 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{ready ? "Workflow document is ready" : "Mark document ready"}</button>
        </div>
        {ready && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">“{documentTitle}” is ready in this browser session. It has not been saved.</p>}
        <aside className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><h2 className="font-semibold">Privacy reminder</h2><p className="mt-2">Workflow definitions are reusable, but clinical entries and images remain in this browser session and are cleared when you leave. Use synthetic data only.</p></aside>
      </>}
    </section>
  )
}
