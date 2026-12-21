import { useEffect, useRef, useState } from "react"
import { CalendarDays } from "lucide-react"
import { Link, useParams, useSearchParams } from "react-router"
import { useAuth } from "../auth-context"
import { templates } from "./TempMark"

type FieldType = "notes" | "text" | "number" | "date" | "time" | "table" | "image"

type DraftField = {
  id: string
  name: string
  type: FieldType
  value: string
  tableData: string[][]
  rowLabels: string[]
  imageUrl?: string
  imageName?: string
  imageError?: string
}

type DraftSection = {
  id: string
  name: string
  fields: DraftField[]
}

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

type SavedTemplate = {
  id: string
  slug: string
  title: string
  category: string
  description: string
  sections: SectionDefinition[]
  based_on_template_id: string
  based_on_version: number
  created_at: string
}

type TemplateResponse = {
  title: string
  sections: SectionDefinition[]
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "")
const EMPTY_TEMPLATES: SavedTemplate[] = []

/** Determines section progress without treating empty table rows as entered content. */
function hasFieldContent(field: DraftField) {
  if (field.type === "image") return Boolean(field.imageUrl)
  if (field.type === "table") return field.rowLabels.some((label) => label.trim()) || field.tableData.slice(1).some((row) => row.some((cell) => cell.trim()))
  return field.value.trim().length > 0
}

/** Builds editable, blank document fields from a published or saved template structure. */
function makeSections(definitions: SectionDefinition[], namespace: string, addDefaultNotes: boolean): DraftSection[] {
  return [...definitions]
    .sort((left, right) => left.position - right.position)
    .map((section) => {
      const definitions = [...section.fields].sort((left, right) => left.position - right.position)
      const fields = definitions.map((field) => {
        const columns = field.type === "table" && field.columns.length > 0
          ? field.columns
          : ["Column 1", "Column 2"]
        const rowLabels = field.type === "table"
          ? field.row_labels?.length ? field.row_labels : [""]
          : []
        return {
          id: `${namespace}-${section.key}-${field.key}`,
          name: field.title,
          type: field.type,
          value: "",
          tableData: field.type === "table"
            ? [columns, ...rowLabels.map(() => columns.map(() => ""))]
            : [],
          rowLabels,
        }
      })
      if (addDefaultNotes && fields.length === 0) {
        fields.push({
          id: `${namespace}-${section.key}-notes`,
          name: "Notes",
          type: "notes",
          value: "",
          tableData: [],
          rowLabels: [],
        })
      }
      return { id: `${namespace}-${section.key}`, name: section.title, fields }
    })
}

/** Supplies a lightweight bundled structure when the public catalog cannot be reached. */
function makeBundledSections(templateId: string): DraftSection[] {
  const template = templates.find((item) => item.id === templateId)
  return (template?.sections ?? []).map((name, index) => ({
    id: `bundled-section-${index}`,
    name,
    fields: [{
      id: `bundled-field-${index}`,
      name: "Notes",
      type: "notes",
      value: "",
      tableData: [],
      rowLabels: [],
    }],
  }))
}

/** Resolves the template route parameter before rendering the document-entry screen. */
export function DocumentEntry() {
  const { templateId = "" } = useParams()
  return <DocumentEntryContent key={templateId} templateId={templateId} />
}

/** Document entry (/documents/new/:templateId): keeps draft text and images in browser memory only. */
function DocumentEntryContent({ templateId }: { templateId: string }) {
  const [searchParams] = useSearchParams()
  const requestedTemplateId = searchParams.get("template")
  const template = templates.find((item) => item.id === templateId)
  const { idToken, setIdToken } = useAuth()
  const [documentTitle, setDocumentTitle] = useState("")
  const [selectedTemplateTitle, setSelectedTemplateTitle] = useState(template?.title ?? "")
  const [sections, setSections] = useState<DraftSection[]>(() => makeBundledSections(templateId))
  const [catalogWarning, setCatalogWarning] = useState("")
  const [ready, setReady] = useState(false)
  const [savedTemplateList, setSavedTemplateList] = useState<{ token: string; items: SavedTemplate[] } | null>(null)
  const [savedListStatus, setSavedListStatus] = useState<{ token: string; loading: boolean; error: string } | null>(null)
  const [authError, setAuthError] = useState("")
  const appliedTemplateId = useRef("")
  const userStartedRef = useRef(false)
  const imageUrls = useRef(new Set<string>())
  const datePickerRefs = useRef(new Map<string, HTMLInputElement>())
  const savedTemplates = idToken && savedTemplateList?.token === idToken ? savedTemplateList.items : EMPTY_TEMPLATES
  const savedListState = idToken && savedListStatus?.token === idToken
    ? savedListStatus
    : { token: idToken ?? "", loading: Boolean(idToken), error: "" }
  // Load the public structure without replacing a draft the user has started editing.
  useEffect(() => {
    if (!templateId) return
    const controller = new AbortController()
    appliedTemplateId.current = ""
    fetch(`${API_BASE_URL}/api/templates/${encodeURIComponent(templateId)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Template unavailable")
        return response.json() as Promise<TemplateResponse>
      })
      .then((sourceTemplate) => {
        if (appliedTemplateId.current || userStartedRef.current) return
        setCatalogWarning("")
        setSelectedTemplateTitle(sourceTemplate.title)
        setSections(makeSections(sourceTemplate.sections, "system", true))
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCatalogWarning("The backend catalog is unavailable. Showing the bundled template preview.")
        }
      })
    return () => controller.abort()
  }, [templateId])

  // Release preview object URLs as soon as their image fields are removed from the draft.
  useEffect(() => {
    const activeImageUrls = new Set(sections.flatMap((section) => section.fields.flatMap((field) => field.imageUrl ? [field.imageUrl] : [])))
    for (const imageUrl of imageUrls.current) {
      if (!activeImageUrls.has(imageUrl)) {
        URL.revokeObjectURL(imageUrl)
        imageUrls.current.delete(imageUrl)
      }
    }
  }, [sections])

  // Release any remaining local image previews when this document-entry screen unmounts.
  useEffect(() => () => {
    for (const imageUrl of imageUrls.current) URL.revokeObjectURL(imageUrl)
    imageUrls.current.clear()
  }, [])

  // Load private structures for selection; patient entries are not sent with this request.
  useEffect(() => {
    if (!idToken) return
    const controller = new AbortController()
    fetch(`${API_BASE_URL}/api/me/templates`, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401) {
          setIdToken(null)
          setAuthError("Your Google sign-in expired. Sign in again to access private templates.")
          throw new Error("Sign-in expired")
        }
        if (!response.ok) throw new Error("Saved templates unavailable")
        return response.json() as Promise<SavedTemplate[]>
      })
      .then((items) => {
        setSavedTemplateList({ token: idToken, items })
        setSavedListStatus({ token: idToken, loading: false, error: "" })
        if (requestedTemplateId) {
          const savedTemplate = items.find((item) => item.id === requestedTemplateId)
          if (savedTemplate && appliedTemplateId.current !== requestedTemplateId) applySavedTemplate(savedTemplate)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSavedListStatus({ token: idToken, loading: false, error: "Could not load private templates. Check the backend and database configuration." })
        }
      })
    return () => controller.abort()
  }, [idToken, requestedTemplateId, setIdToken])

  /** Replaces the active draft structure with a saved template while leaving values blank. */
  function applySavedTemplate(savedTemplate: SavedTemplate) {
    appliedTemplateId.current = savedTemplate.id
    userStartedRef.current = true
    setSections(makeSections(savedTemplate.sections, `saved-${savedTemplate.id}`, false))
    setSelectedTemplateTitle(savedTemplate.title)
    setDocumentTitle("")
    setReady(false)
  }

  /** Updates an in-memory document field and clears the prepared status after an edit. */
  function updateField(sectionId: string, fieldId: string, updates: Partial<Pick<DraftField, "value" | "tableData" | "rowLabels" | "imageUrl" | "imageName" | "imageError">>) {
    userStartedRef.current = true
    setSections((current) => current.map((section) => section.id === sectionId
      ? { ...section, fields: section.fields.map((field) => field.id === fieldId ? { ...field, ...updates } : field) }
      : section))
    setReady(false)
  }

  /** Opens the native date picker, with focus as a fallback for unsupported browsers. */
  function openDatePicker(fieldId: string) {
    const input = datePickerRefs.current.get(fieldId)
    if (input?.showPicker) input.showPicker()
    else input?.focus()
  }

  /** Changes one entered table cell while retaining the other rows and columns. */
  function updateTableCell(sectionId: string, field: DraftField, rowIndex: number, columnIndex: number, value: string) {
    const tableData = field.tableData.map((row, index) => index === rowIndex
      ? row.map((cell, cellIndex) => cellIndex === columnIndex ? value : cell)
      : row)
    updateField(sectionId, field.id, { tableData })
  }

  /** Adds a blank entered-data row using the active table's configured columns. */
  function addTableRow(sectionId: string, field: DraftField) {
    const columnCount = field.tableData[0]?.length ?? 0
    updateField(sectionId, field.id, {
      tableData: [...field.tableData, Array.from({ length: columnCount }, () => "")],
      rowLabels: [...field.rowLabels, ""],
    })
  }

  /** Removes a document table row but preserves one row for continued entry. */
  function removeTableRow(sectionId: string, field: DraftField, rowIndex: number) {
    if (field.rowLabels.length <= 1) return
    updateField(sectionId, field.id, {
      tableData: [field.tableData[0], ...field.tableData.slice(1).filter((_, index) => index !== rowIndex)],
      rowLabels: field.rowLabels.filter((_, index) => index !== rowIndex),
    })
  }

  /** Updates a row's optional label without changing its clinical values. */
  function updateTableRowName(sectionId: string, field: DraftField, rowIndex: number, name: string) {
    const rowLabels = field.rowLabels.map((label, index) => index === rowIndex ? name : label)
    updateField(sectionId, field.id, { rowLabels })
  }

  /** Validates a local image selection and creates a browser-only preview URL. */
  function selectImage(sectionId: string, field: DraftField, file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith("image/")) {
      updateField(sectionId, field.id, { imageError: "Choose an image file." })
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      updateField(sectionId, field.id, { imageError: "Choose an image smaller than 5 MB." })
      return
    }
    const imageUrl = URL.createObjectURL(file)
    imageUrls.current.add(imageUrl)
    updateField(sectionId, field.id, { imageUrl, imageName: file.name, imageError: undefined })
  }

  if (!template) {
    return <section className="space-y-4"><h1 className="text-3xl font-semibold">Template not found</h1><Link className="text-teal-800 underline" to="/market">Return to templates</Link></section>
  }

  const filledSections = sections.filter((section) => section.fields.some(hasFieldContent)).length

  return (
    <section className="mx-auto max-w-4xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link className="text-sm font-medium text-teal-800 hover:underline" to="/market">&larr; Template library</Link>
        <Link className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50" to={`/templates/${templateId}`}>Customize structure</Link>
      </div>
      {catalogWarning && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{catalogWarning}</p>}
      <header className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Document entry / {template.category}</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{selectedTemplateTitle || template.title}</h1>
        <p className="max-w-2xl leading-7 text-muted-foreground">All sections are shown together in one document layout. Enter values here; the reusable template structure stays unchanged.</p>
      </header>
      <div className="space-y-2 rounded-xl border bg-white p-5 shadow-sm">
        <label className="text-sm font-semibold" htmlFor="document-title">Document name</label>
        <input id="document-title" className="w-full rounded-lg border px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={documentTitle} onChange={(event) => { userStartedRef.current = true; setDocumentTitle(event.target.value); setReady(false) }} placeholder={`${selectedTemplateTitle || template.title} document`} />
      </div>
      <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div><h2 className="font-semibold">Document fields</h2><p className="mt-1 text-sm text-muted-foreground">Complete the sections in order or move anywhere on this page.</p></div>
          <span className="text-sm text-muted-foreground">{filledSections} of {sections.length} sections started</span>
        </div>
        <div className="divide-y px-5 sm:px-8">
          {sections.map((section, sectionIndex) => (
            <section key={section.id} aria-labelledby={`document-section-${section.id}`} className="space-y-5 py-7">
              <div className="flex items-baseline gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">{String(sectionIndex + 1).padStart(2, "0")}</span>
                <h3 id={`document-section-${section.id}`} className="text-xl font-semibold">{section.name}</h3>
              </div>
              {section.fields.length === 0 && <p className="text-sm text-muted-foreground">No fields in this section.</p>}
              <div className="space-y-5">
                {section.fields.map((field) => (
                  <div key={field.id} className="space-y-3">
                    <label className="block text-sm font-medium" htmlFor={`document-field-${field.id}`}>{field.name}</label>
                    {field.type === "notes" && <textarea id={`document-field-${field.id}`} className="min-h-32 w-full resize-y rounded-lg border px-4 py-3 leading-6 outline-none focus:ring-2 focus:ring-teal-600" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} placeholder={`Enter ${(field.name || "notes").toLowerCase()}...`} />}
                    {field.type === "text" && <input id={`document-field-${field.id}`} type="text" className="w-full rounded-lg border px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} placeholder={`Enter ${(field.name || "value").toLowerCase()}...`} />}
                    {field.type === "number" && <input id={`document-field-${field.id}`} type="number" step="any" className="w-full rounded-lg border px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} placeholder="Enter a number" />}
                    {field.type === "date" && <div className="flex flex-wrap gap-2">
                      <input ref={(element) => { if (element) datePickerRefs.current.set(field.id, element); else datePickerRefs.current.delete(field.id) }} id={`document-field-${field.id}`} type="date" className="min-w-52 flex-1 rounded-lg border px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} />
                      <button type="button" onClick={() => openDatePicker(field.id)} className="inline-flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium hover:bg-slate-50"><CalendarDays aria-hidden="true" size={18} />Choose date</button>
                    </div>}
                    {field.type === "time" && <input id={`document-field-${field.id}`} type="time" step={60} className="w-full rounded-lg border px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={field.value} onChange={(event) => updateField(section.id, field.id, { value: event.target.value })} />}
                    {field.type === "table" && <div className="space-y-3">
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-sm">
                          <thead><tr><th className="min-w-40 border bg-slate-50 p-2 text-left">Row name (optional)</th>{field.tableData[0]?.map((column, columnIndex) => <th key={columnIndex} className="min-w-36 border bg-slate-50 p-2 text-left">{column}</th>)}</tr></thead>
                          <tbody>{field.tableData.slice(1).map((row, rowIndex) => <tr key={rowIndex}>
                            <th className="border p-2 text-left"><input aria-label={`${field.name}, row ${rowIndex + 1} name, optional`} className="w-full min-w-32 rounded border px-2 py-2 font-normal outline-none focus:ring-2 focus:ring-teal-600" value={field.rowLabels[rowIndex] ?? ""} onChange={(event) => updateTableRowName(section.id, field, rowIndex, event.target.value)} placeholder="Optional row name" /></th>
                            {row.map((cell, columnIndex) => <td key={columnIndex} className="border p-2"><input aria-label={`${field.name}, row ${rowIndex + 1}, ${field.tableData[0]?.[columnIndex] ?? `column ${columnIndex + 1}`}`} className="w-full min-w-28 rounded border px-2 py-2 outline-none focus:ring-2 focus:ring-teal-600" value={cell} onChange={(event) => updateTableCell(section.id, field, rowIndex + 1, columnIndex, event.target.value)} /></td>)}
                            <td className="border p-2"><button type="button" disabled={field.rowLabels.length <= 1} aria-label={`Remove row ${rowIndex + 1} from ${field.name}`} onClick={() => removeTableRow(section.id, field, rowIndex)} className="rounded px-2 py-1 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-40">×</button></td>
                          </tr>)}</tbody>
                        </table>
                      </div>
                      <button type="button" onClick={() => addTableRow(section.id, field)} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">+ Add row</button>
                    </div>}
                    {field.type === "image" && <div className="space-y-3 rounded-lg border border-dashed p-4">
                      <label className="block text-sm font-medium" htmlFor={`field-image-${field.id}`}>Choose an image from your files</label>
                      <input id={`field-image-${field.id}`} type="file" accept="image/*" className="block w-full text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border file:bg-white file:px-4 file:py-2 file:font-medium hover:file:bg-slate-50" onChange={(event) => { selectImage(section.id, field, event.currentTarget.files?.[0]); event.currentTarget.value = "" }} />
                      <p className="text-xs text-muted-foreground">Select an image from your device. It stays in this browser session only; maximum size: 5 MB.</p>
                      {field.imageError && <p role="alert" className="text-sm text-red-700">{field.imageError}</p>}
                      {field.imageUrl && <div className="space-y-2"><p className="text-sm text-muted-foreground">{field.imageName}</p><img src={field.imageUrl} alt={`${field.name} preview`} className="max-h-64 max-w-full rounded-lg border object-contain" /><button type="button" onClick={() => updateField(section.id, field.id, { imageUrl: undefined, imageName: undefined })} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">Remove image</button></div>}
                    </div>}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-white p-5">
        <div><p className="font-semibold">Prepare this document</p><p className="mt-1 text-sm text-muted-foreground">This marks the session-only draft as ready; it does not save or submit it.</p></div>
        <button type="button" disabled={!documentTitle.trim() || sections.length === 0} onClick={() => setReady(true)} className="rounded-lg bg-teal-800 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50">{ready ? "Document is ready" : "Mark document ready"}</button>
      </div>
      {ready && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">“{documentTitle}” is ready in this browser session with {filledSections} completed {filledSections === 1 ? "section" : "sections"}. It has not been saved.</p>}
      <section aria-labelledby="my-templates-title" className="space-y-4 rounded-xl border bg-white p-5 shadow-sm">
        <div><h2 id="my-templates-title" className="font-semibold">My private templates</h2><p className="mt-1 text-sm text-muted-foreground">Choose one of your saved structures.</p></div>
        {authError && <p role="alert" className="text-sm text-red-700">{authError}</p>}
        {savedListState.loading && <p role="status" className="text-sm text-muted-foreground">Loading your templates…</p>}
        {savedListState.error && <p role="alert" className="text-sm text-red-700">{savedListState.error}</p>}
        {idToken && !savedListState.loading && !savedListState.error && savedTemplates.length === 0 && <p className="text-sm text-muted-foreground">No private templates found.</p>}
        {savedTemplates.length > 0 && <ul className="grid gap-2 sm:grid-cols-2">
          {savedTemplates.map((savedTemplate) => <li key={savedTemplate.id}>
            <button type="button" onClick={() => applySavedTemplate(savedTemplate)} aria-pressed={selectedTemplateTitle === savedTemplate.title} className={`w-full rounded-lg border p-3 text-left hover:bg-slate-50 ${selectedTemplateTitle === savedTemplate.title ? "border-teal-700 bg-teal-50" : "bg-white"}`}>
              <span className="block font-medium">{savedTemplate.title}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{savedTemplate.sections.length} sections · {savedTemplate.category}</span>
            </button>
          </li>)}
        </ul>}
      </section>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><h2 className="font-semibold">Privacy reminder</h2><p className="mt-2">Document entries and images stay in this browser session and are cleared when you leave. Secure clinical-document storage is not implemented. Use synthetic data only.</p></div>
    </section>
  )
}
