import { useEffect, useRef, useState } from "react"
import { Link, useParams } from "react-router"
import { API_BASE_URL, platformFetch } from "../../api-base"
import { useAuth } from "../auth-context"
import { templates } from "./TempMark"

export type DraftFieldType = "notes" | "text" | "number" | "date" | "time" | "table" | "image"

export type SavedTemplateField = {
  key: string
  title: string
  type: DraftFieldType
  position: number
  columns: string[]
  row_labels: string[]
}

export type SavedTemplateSection = {
  key: string
  title: string
  description: string
  required: boolean
  position: number
  fields: SavedTemplateField[]
}

export type SavedTemplate = {
  id: string
  slug: string
  title: string
  category: string
  description: string
  sections: SavedTemplateSection[]
  based_on_template_id: string
  based_on_version: number
  created_at: string
}

export type DraftField = {
  id: string
  name: string
  type: DraftFieldType
  value: string
  tableData: string[][]
  rowLabels: string[]
  imageUrl?: string
  imageError?: string
}

export type DraftSection = {
  id: string
  name: string
  fields: DraftField[]
}

/** Converts a saved structure into the blank editor state used by the template designer. */
export function makeDraftSections(savedTemplate: SavedTemplate): DraftSection[] {
  return [...savedTemplate.sections]
    .sort((left, right) => left.position - right.position)
    .map((section) => {
      const fields = [...section.fields]
        .sort((left, right) => left.position - right.position)
        .map((field) => {
          const columns = field.type === "table" && field.columns.length > 0
            ? field.columns
            : ["Column 1", "Column 2"]
          const rowLabels = field.type === "table" && field.row_labels?.length > 0
            ? field.row_labels
            : field.type === "table" ? ["", ""] : []
          return {
            id: `saved-${savedTemplate.id}-${field.key}`,
            name: field.title,
            type: field.type,
            value: "",
            tableData: field.type === "table"
              ? [columns, ...rowLabels.map(() => columns.map(() => ""))]
              : [],
            rowLabels,
          }
        })
      return {
        id: `saved-${savedTemplate.id}-${section.key}`,
        name: section.title,
        fields,
      }
    })
}

/** Interactive, session-only sample of a structure, used in the template designer's preview. */
export function TemplatePreview({ title, sections }: { title: string; sections: DraftSection[] }) {
  const [values, setValues] = useState<Record<string, string>>({})
  const valueKeys = sections.flatMap((section) => section.fields.flatMap((field) => {
    if (field.type === "table") {
      return field.tableData.slice(1).flatMap((row, rowIndex) =>
        row.map((_, columnIndex) => `${field.id}-row-${rowIndex}-column-${columnIndex}`),
      )
    }
    return field.type === "image" ? [] : [field.id]
  }))
  const completedCount = valueKeys.filter((key) => values[key]?.trim()).length

  /** Fills preview-only controls with synthetic values without changing the saved structure. */
  function fillSampleValues() {
    const sampleValues: Record<string, string> = {}
    sections.forEach((section) => section.fields.forEach((field) => {
      if (field.type === "table") {
        field.tableData.slice(1).forEach((row, rowIndex) => row.forEach((_, columnIndex) => {
          sampleValues[`${field.id}-row-${rowIndex}-column-${columnIndex}`] = `Sample ${rowIndex + 1}.${columnIndex + 1}`
        }))
      } else if (field.type !== "image") {
        sampleValues[field.id] = field.type === "notes"
          ? "Example entry for preview only."
          : field.type === "number" ? "42"
            : field.type === "date" ? "2026-01-15"
              : field.type === "time" ? "09:00" : "Example text"
      }
    }))
    setValues(sampleValues)
  }

  /** Updates only the local sample state rendered by this preview. */
  function updateValue(key: string, value: string) {
    setValues((current) => ({ ...current, [key]: value }))
  }

  return (
    <div className="template-preview space-y-5 rounded-lg border bg-slate-50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">Interactive preview</p>
          <h3 className="mt-1 text-lg font-semibold">{title || "Untitled template"}</h3>
          <p className="mt-1 text-sm text-muted-foreground">Temporary values stay in this preview and are never saved.</p>
        </div>
        <div className="template-preview-controls flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm text-muted-foreground" aria-live="polite">
            {completedCount} of {valueKeys.length} fields filled
          </span>
          <button type="button" onClick={fillSampleValues} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100">Fill sample</button>
          <button type="button" onClick={() => setValues({})} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100">Reset</button>
          <button type="button" onClick={() => window.print()} className="rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-900">Print preview</button>
        </div>
      </div>
      {sections.length === 0 && <p className="text-sm text-muted-foreground">Add a section to preview this template.</p>}
      {sections.map((section, sectionIndex) => (
        <section key={section.id} aria-labelledby={`preview-section-${section.id}`} className="space-y-4 rounded-lg border bg-white p-4">
          <div className="flex items-baseline gap-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">{String(sectionIndex + 1).padStart(2, "0")}</span>
            <h4 id={`preview-section-${section.id}`} className="font-semibold">{section.name || "Untitled section"}</h4>
          </div>
          {section.fields.length === 0 && <p className="text-sm text-muted-foreground">No fields in this section.</p>}
          {section.fields.map((field) => (
            <div key={field.id} className="space-y-2">
              <p className="text-sm font-medium">{field.name || "Untitled field"}</p>
              {field.type === "notes" && <textarea aria-label={`${field.name} preview`} value={values[field.id] ?? ""} onChange={(event) => updateValue(field.id, event.target.value)} placeholder="Multiline text" className="min-h-20 w-full rounded-lg border bg-white px-3 py-2 text-sm" />}
              {(field.type === "text" || field.type === "number" || field.type === "date" || field.type === "time") && <input aria-label={`${field.name} preview`} type={field.type} value={values[field.id] ?? ""} onChange={(event) => updateValue(field.id, event.target.value)} step={field.type === "time" ? 60 : undefined} className="w-full rounded-lg border bg-white px-3 py-2 text-sm" />}
              {field.type === "image" && <div className="rounded-lg border border-dashed bg-white p-4 text-sm text-muted-foreground">Image upload · Maximum size: 5 MB · Add an image in “Use this template”.</div>}
              {field.type === "table" && <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead><tr><th className="border bg-slate-50 p-2 text-left">Row</th>{(field.tableData[0] ?? []).map((column, columnIndex) => <th key={columnIndex} className="min-w-28 border bg-slate-50 p-2 text-left">{column || `Column ${columnIndex + 1}`}</th>)}</tr></thead>
                  <tbody>{field.tableData.slice(1).map((row, rowIndex) => <tr key={rowIndex}>
                    <th className="border p-2 text-left font-normal">{field.rowLabels[rowIndex] || `Row ${rowIndex + 1}`}</th>
                    {row.map((_, columnIndex) => {
                      const key = `${field.id}-row-${rowIndex}-column-${columnIndex}`
                      return <td key={columnIndex} className="border p-2"><input aria-label={`${field.name || "Table"} ${field.rowLabels[rowIndex] || `Row ${rowIndex + 1}`} ${field.tableData[0]?.[columnIndex] || `Column ${columnIndex + 1}`} preview`} value={values[key] ?? ""} onChange={(event) => updateValue(key, event.target.value)} className="w-full min-w-24 rounded border bg-white px-2 py-2" /></td>
                    })}
                  </tr>)}</tbody>
                </table>
              </div>}
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

/** Template designer (/templates/:templateId): edits structure, previews it, and saves private copies. */
export function TemplateBuilder() {
  const { templateId } = useParams()
  const template = templates.find((item) => item.id === templateId)
  const templateTitle = template?.title ?? ""
  const { idToken, setIdToken } = useAuth()
  const [customTemplateName, setCustomTemplateName] = useState(template ? `${template.title} custom` : "")
  const [templateCategory, setTemplateCategory] = useState(template?.category ?? "")
  const [templateDescription, setTemplateDescription] = useState(template?.description ?? "")
  const [sections, setSections] = useState<DraftSection[]>(() => template?.sections.map((name, index) => ({
    id: `section-${index}`,
    name,
    fields: [{ id: `field-${index}-0`, name: "Notes", type: "notes", value: "", tableData: [], rowLabels: [] }],
  })) ?? [])
  const [newSection, setNewSection] = useState("")
  const [newFieldType, setNewFieldType] = useState<DraftFieldType>("text")
  const [activeSection, setActiveSection] = useState(0)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [previewedSavedTemplateId, setPreviewedSavedTemplateId] = useState("")
  const [sourceTemplate, setSourceTemplate] = useState<{ routeId: string; id: string } | null>(null)
  const [savedTemplateList, setSavedTemplateList] = useState<{ token: string; items: SavedTemplate[] } | null>(null)
  const [isSavingTemplate, setIsSavingTemplate] = useState(false)
  const [templateSaveError, setTemplateSaveError] = useState("")
  const [templateSaveMessage, setTemplateSaveMessage] = useState("")
  const [savedListStatus, setSavedListStatus] = useState<{ token: string; error: string } | null>(null)
  const [authError, setAuthError] = useState("")
  const nextId = useRef(0)
  const sourceOverride = useRef(false)
  const baseTemplateId = sourceTemplate && sourceTemplate.routeId === templateId ? sourceTemplate.id : ""
  const savedTemplates = idToken && savedTemplateList?.token === idToken ? savedTemplateList.items : []
  const savedListError = idToken && savedListStatus?.token === idToken ? savedListStatus.error : ""

  useEffect(() => {
    if (!templateId) return
    const controller = new AbortController()
    sourceOverride.current = false
    platformFetch(`${API_BASE_URL}/api/templates/${encodeURIComponent(templateId)}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Source template unavailable")
        return response.json() as Promise<{ id: string; category: string; description: string }>
      })
      .then((sourceTemplate) => {
        if (!sourceOverride.current) {
          setSourceTemplate({ routeId: templateId, id: sourceTemplate.id })
          setTemplateCategory(sourceTemplate.category)
          setTemplateDescription(sourceTemplate.description)
          setTemplateSaveError("")
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setTemplateSaveError("The source template could not be loaded from the backend.")
      })
    return () => controller.abort()
  }, [templateId])

  useEffect(() => {
    if (!idToken) return

    const controller = new AbortController()
    platformFetch(`${API_BASE_URL}/api/me/templates`, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401) {
          setIdToken(null)
          setAuthError("Your portal session or hospital access is no longer active. Sign in through the project portal.")
          throw new Error("Sign-in expired")
        }
        if (!response.ok) throw new Error("Saved templates unavailable")
        return response.json() as Promise<SavedTemplate[]>
      })
      .then((items) => {
        setSavedTemplateList({ token: idToken, items })
        setSavedListStatus({ token: idToken, error: "" })
      })
      .catch(() => {
        if (!controller.signal.aborted) setSavedListStatus({ token: idToken, error: "Could not load your saved templates. Check the backend and database configuration." })
      })
    return () => controller.abort()
  }, [idToken, setIdToken])

  if (!template) return <section className="space-y-4"><h1 className="text-3xl font-semibold">Template not found</h1><Link className="text-teal-800 underline" to="/market">Return to templates</Link></section>

  /** Adds a uniquely named section to the template-structure editor. */
  function addSection() {
    const section = newSection.trim()
    if (!section || sections.some((item) => item.name.toLowerCase() === section.toLowerCase())) return
    const id = `custom-section-${nextId.current++}`
    const fieldId = `custom-field-${nextId.current++}`
    setSections((current) => [...current, {
      id,
      name: section,
      fields: [{ id: fieldId, name: "Notes", type: "notes", value: "", tableData: [], rowLabels: [] }],
    }])
    setNewSection("")
    setActiveSection(sections.length)
  }

  /** Removes a section and keeps the selected editor tab within the remaining list. */
  function removeSection(index: number) {
    setSections((current) => current.filter((_, sectionIndex) => sectionIndex !== index))
    setActiveSection((current) => Math.min(current, Math.max(0, sections.length - 2)))
  }

  /** Adds a blank field definition, initializing a small grid when the field is a table. */
  function addField(sectionId: string, type: DraftFieldType) {
    const fieldId = `custom-field-${nextId.current++}`
    const fieldNames: Record<DraftFieldType, string> = {
      notes: "Notes",
      text: "New text field",
      number: "New number field",
      date: "New date field",
      time: "New time field",
      table: "New table",
      image: "New image",
    }
    const tableData = type === "table" ? [
      ["Column 1", "Column 2"],
      ["", ""],
      ["", ""],
    ] : []
    const rowLabels = type === "table" ? ["", ""] : []
    setSections((current) => current.map((section) => section.id === sectionId
      ? { ...section, fields: [...section.fields, { id: fieldId, name: fieldNames[type], type, value: "", tableData, rowLabels }] }
      : section))
  }

  /** Updates a section label shown in the designer and future documents. */
  function updateSectionName(sectionId: string, name: string) {
    setSections((current) => current.map((section) => section.id === sectionId ? { ...section, name } : section))
  }

  /** Applies a partial field-definition edit in the selected template section. */
  function updateField(sectionId: string, fieldId: string, updates: Partial<Pick<DraftField, "name" | "value" | "tableData" | "rowLabels" | "imageUrl" | "imageError">>) {
    setSections((current) => current.map((section) => section.id === sectionId
      ? { ...section, fields: section.fields.map((field) => field.id === fieldId ? { ...field, ...updates } : field) }
      : section))
  }

  /** Resets table-only structure when switching field types in the template designer. */
  function changeFieldType(sectionId: string, fieldId: string, type: DraftFieldType) {
    setSections((current) => current.map((section) => section.id === sectionId
      ? {
          ...section,
          fields: section.fields.map((field) => {
            if (field.id !== fieldId) return field
            const tableData = type !== "table"
              ? []
              : field.type === "table" && field.tableData[0]?.length
                ? field.tableData
                : [["Column 1", "Column 2"], ["", ""], ["", ""]]
            const rowLabels = type !== "table"
              ? []
              : field.type === "table" && field.rowLabels.length > 0
                ? field.rowLabels
                : ["", ""]
            return { ...field, type, tableData, rowLabels }
          }),
        }
      : section))
  }

  /** Edits a table header or sample cell in the structure editor. */
  function updateTableCell(sectionId: string, field: DraftField, rowIndex: number, columnIndex: number, value: string) {
    const tableData = field.tableData.map((row, index) => index === rowIndex
      ? row.map((cell, cellIndex) => cellIndex === columnIndex ? value : cell)
      : row)
    updateField(sectionId, field.id, { tableData })
  }

  /** Adds a named column across the table definition and its blank rows. */
  function addTableColumn(sectionId: string, field: DraftField) {
    const tableData = field.tableData.map((row, index) => [...row, index === 0 ? `Column ${row.length + 1}` : ""])
    updateField(sectionId, field.id, { tableData })
  }

  /** Changes the optional label for one table row in the structure editor. */
  function updateTableRowName(sectionId: string, field: DraftField, rowIndex: number, name: string) {
    const rowLabels = field.rowLabels.map((label, index) => index === rowIndex ? name : label)
    updateField(sectionId, field.id, { rowLabels })
  }

  /** Adds a blank row while preserving the table's configured number of columns. */
  function addTableRow(sectionId: string, field: DraftField) {
    const columnCount = field.tableData[0]?.length ?? 2
    updateField(sectionId, field.id, {
      tableData: [...field.tableData, Array.from({ length: columnCount }, () => "")],
      rowLabels: [...field.rowLabels, ""],
    })
  }

  /** Removes a table row but keeps at least one editable row in the designer. */
  function removeTableRow(sectionId: string, field: DraftField, rowIndex: number) {
    if (field.rowLabels.length <= 1) return
    updateField(sectionId, field.id, {
      tableData: [field.tableData[0], ...field.tableData.slice(1).filter((_, index) => index !== rowIndex)],
      rowLabels: field.rowLabels.filter((_, index) => index !== rowIndex),
    })
  }

  /** Deletes one field definition from its template section. */
  function removeField(sectionId: string, fieldId: string) {
    setSections((current) => current.map((section) => section.id === sectionId
      ? { ...section, fields: section.fields.filter((field) => field.id !== fieldId) }
      : section))
  }

  /** Persists only the reusable structure through the private-template API. */
  async function saveTemplate() {
    if (!idToken || !baseTemplateId || !customTemplateName.trim() || sections.length === 0) return

    setIsSavingTemplate(true)
    setTemplateSaveError("")
    setTemplateSaveMessage("")
    const payload = {
      title: customTemplateName.trim(),
      category: templateCategory,
      description: templateDescription || `Customized from ${templateTitle}.`,
      based_on_template_id: baseTemplateId,
      tags: [],
      sections: sections.map((section, sectionIndex) => ({
        key: `section-${sectionIndex + 1}`,
        title: section.name.trim() || `Section ${sectionIndex + 1}`,
        description: "",
        required: false,
        position: sectionIndex,
        fields: section.fields.map((field, fieldIndex) => ({
          key: `field-${fieldIndex + 1}`,
          title: field.name.trim() || `Field ${fieldIndex + 1}`,
          type: field.type,
          position: fieldIndex,
          columns: field.type === "table"
            ? (field.tableData[0] ?? []).map((column, columnIndex) => column.trim() || `Column ${columnIndex + 1}`)
            : [],
          row_labels: field.type === "table" ? field.rowLabels.map((label) => label.trim()) : [],
        })),
      })),
    }

    try {
      const response = await platformFetch(`${API_BASE_URL}/api/me/templates`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      })
      if (response.status === 401) {
        setIdToken(null)
        setAuthError("Your Google sign-in expired. Sign in again to save private templates.")
        return
      }
      if (!response.ok) {
        setTemplateSaveError(response.status === 503
          ? "Template storage is unavailable. Check the backend database configuration."
          : "The template could not be saved. Check its section and field names, then try again.")
        return
      }

      const savedTemplate = await response.json() as SavedTemplate
      setSavedTemplateList((current) => ({
        token: idToken,
        items: [savedTemplate, ...(current?.token === idToken ? current.items : [])],
      }))
      setTemplateSaveMessage(`Saved “${savedTemplate.title}” to your private templates.`)
    } catch {
      setTemplateSaveError("Could not reach the backend. Your template was not saved.")
    } finally {
      setIsSavingTemplate(false)
    }
  }

  /** Loads a saved structure into the editor without importing any clinical entries. */
  function loadSavedTemplate(savedTemplate: SavedTemplate) {
    sourceOverride.current = true
    setSections(makeDraftSections(savedTemplate))
    setActiveSection(0)
    setSourceTemplate({ routeId: templateId ?? "", id: savedTemplate.based_on_template_id })
    setTemplateCategory(savedTemplate.category)
    setTemplateDescription(savedTemplate.description)
    setCustomTemplateName(savedTemplate.title)
    setTemplateSaveError("")
    setTemplateSaveMessage(`Loaded “${savedTemplate.title}” structure.`)
  }

  const currentSection = sections[activeSection]

  return (
    <section className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link className="text-sm font-medium text-teal-800 hover:underline" to="/market">&larr; Template library</Link>
        <Link className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50" to={`/documents/new/${templateId}`}>Use this template</Link>
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-7">
          <header className="space-y-3">
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Template designer / {template.category}</p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Customize {template.title}</h1>
              <button type="button" aria-expanded={isPreviewOpen} onClick={() => setIsPreviewOpen((current) => !current)} className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50">{isPreviewOpen ? "Hide preview" : "Preview changes"}</button>
            </div>
            <p className="max-w-2xl leading-7 text-muted-foreground">Edit the reusable structure here. Enter document values from the separate “Use template” flow.</p>
          </header>
          {isPreviewOpen && <TemplatePreview title={customTemplateName} sections={sections} />}
          <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
              <div><h2 className="font-semibold">Template sections</h2><p className="mt-1 text-sm text-muted-foreground">Select a section to edit its name and field definitions.</p></div>
              <span className="text-sm text-muted-foreground">{sections.length} sections</span>
            </div>
            <div className="grid md:grid-cols-[220px_minmax(0,1fr)]">
              <nav aria-label="Document sections" className="border-b bg-slate-50 p-3 md:border-b-0 md:border-r">
                <ol className="space-y-1">
                  {sections.map((section, index) => <li key={section.id}><div className={`flex items-center rounded-lg ${index === activeSection ? "bg-white shadow-sm" : ""}`}><button type="button" onClick={() => setActiveSection(index)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left text-sm"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-slate-200 text-xs font-bold text-slate-600">{index + 1}</span><span className="truncate">{section.name || "Untitled section"}</span></button><button type="button" aria-label={`Remove ${section.name || "section"}`} title="Remove section" className="mr-2 rounded px-2 py-1 text-slate-400 hover:bg-red-50 hover:text-red-700" onClick={() => removeSection(index)}>×</button></div></li>)}
                </ol>
                {sections.length === 0 && <p className="p-3 text-sm text-muted-foreground">Add a section to start.</p>}
              </nav>
              <div className="min-h-72 p-5 sm:p-7">
                {currentSection ? <div className="space-y-5">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">Section {String(activeSection + 1).padStart(2, "0")}</p>
                    <label className="mt-3 block text-sm font-semibold" htmlFor={`section-name-${currentSection.id}`}>Section name</label>
                    <input id={`section-name-${currentSection.id}`} className="mt-1 w-full rounded-lg border px-4 py-3 text-lg font-semibold outline-none focus:ring-2 focus:ring-teal-600" value={currentSection.name} onChange={(event) => updateSectionName(currentSection.id, event.target.value)} />
                  </div>
                  <div className="space-y-4">
                    {currentSection.fields.map((field) => (
                      <div key={field.id} className="space-y-3 rounded-lg border p-4">
                        <div className="flex items-center gap-3">
                          <label className="sr-only" htmlFor={`field-name-${field.id}`}>Field name</label>
                          <input id={`field-name-${field.id}`} className="min-w-0 flex-1 rounded-lg border px-3 py-2 font-medium outline-none focus:ring-2 focus:ring-teal-600" value={field.name} onChange={(event) => updateField(currentSection.id, field.id, { name: event.target.value })} placeholder="Text field name" />
                          <button type="button" aria-label={`Remove ${field.name || "text field"}`} onClick={() => removeField(currentSection.id, field.id)} className="rounded px-2 py-1 text-slate-400 hover:bg-red-50 hover:text-red-700">Remove</button>
                        </div>
                        <div className="flex flex-col gap-2 sm:max-w-xs">
                          <label className="text-sm font-medium" htmlFor={`field-type-${field.id}`}>Field type</label>
                          <select id={`field-type-${field.id}`} value={field.type} onChange={(event) => {
                            const fieldType = event.target.value
                            if (fieldType === "notes" || fieldType === "text" || fieldType === "number" || fieldType === "date" || fieldType === "time" || fieldType === "table" || fieldType === "image") {
                              changeFieldType(currentSection.id, field.id, fieldType)
                            }
                          }} className="rounded-lg border bg-white px-3 py-2 outline-none focus:ring-2 focus:ring-teal-600">
                            <option value="notes">Multiline text</option>
                            <option value="text">Text</option>
                            <option value="number">Number</option>
                            <option value="date">Date</option>
                            <option value="time">Time</option>
                            <option value="table">Table</option>
                            <option value="image">Image</option>
                          </select>
                        </div>
                        {field.type === "table" ? <div className="space-y-3">
                          <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-sm">
                              <thead><tr><th className="min-w-40 border bg-slate-50 p-2 text-left">Row name (optional)</th>{field.tableData[0]?.map((column, columnIndex) => <th key={columnIndex} className="min-w-36 border bg-slate-50 p-2 text-left"><label className="sr-only" htmlFor={`table-header-${field.id}-${columnIndex}`}>{field.name} column {columnIndex + 1} name</label><input id={`table-header-${field.id}-${columnIndex}`} className="w-full rounded border px-2 py-1 font-semibold outline-none focus:ring-2 focus:ring-teal-600" value={column} onChange={(event) => updateTableCell(currentSection.id, field, 0, columnIndex, event.target.value)} placeholder={`Column ${columnIndex + 1}`} /></th>)}</tr></thead>
                              <tbody>{field.tableData.slice(1).map((row, rowIndex) => <tr key={rowIndex}>
                                <th className="border p-2 text-left">
                                  <div className="flex items-center gap-2">
                                    <label className="sr-only" htmlFor={`table-row-name-${field.id}-${rowIndex}`}>{field.name} row {rowIndex + 1} name, optional</label>
                                    <input id={`table-row-name-${field.id}-${rowIndex}`} className="w-full rounded border px-2 py-1 font-normal outline-none focus:ring-2 focus:ring-teal-600" value={field.rowLabels[rowIndex] ?? ""} onChange={(event) => updateTableRowName(currentSection.id, field, rowIndex, event.target.value)} placeholder="Optional row name" />
                                    <button type="button" disabled={field.rowLabels.length <= 1} aria-label={`Remove row ${rowIndex + 1} from ${field.name}`} onClick={() => removeTableRow(currentSection.id, field, rowIndex)} className="rounded px-2 py-1 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-40">×</button>
                                  </div>
                                </th>
                                {row.map((_, columnIndex) => <td key={columnIndex} className="border p-2"><span className="text-xs text-muted-foreground">Value input</span></td>)}
                              </tr>)}</tbody>
                            </table>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => addTableRow(currentSection.id, field)} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">+ Add row</button>
                            <button type="button" onClick={() => addTableColumn(currentSection.id, field)} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">+ Add column</button>
                          </div>
                        </div> : <p className="text-sm text-muted-foreground">Values for this field are entered when using the template.</p>}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-medium" htmlFor="new-field-type">Field type</label>
                      <select id="new-field-type" value={newFieldType} onChange={(event) => {
                        const fieldType = event.target.value
                        if (fieldType === "text" || fieldType === "number" || fieldType === "date" || fieldType === "time" || fieldType === "table" || fieldType === "image") setNewFieldType(fieldType)
                      }} className="rounded-lg border bg-white px-3 py-2 outline-none focus:ring-2 focus:ring-teal-600">
                        <option value="text">Text</option>
                        <option value="number">Number</option>
                        <option value="date">Date</option>
                        <option value="time">Time</option>
                        <option value="table">Table</option>
                        <option value="image">Image</option>
                      </select>
                    </div>
                    <button type="button" onClick={() => addField(currentSection.id, newFieldType)} className="rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-slate-50">+ Add field</button>
                  </div>
                  <p className="text-xs text-muted-foreground">This designer edits structure only; document values are entered separately.</p>
                  <div className="flex justify-between"><button type="button" disabled={activeSection === 0} onClick={() => setActiveSection((current) => current - 1)} className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40">Previous</button><button type="button" disabled={activeSection >= sections.length - 1} onClick={() => setActiveSection((current) => current + 1)} className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-40">Next section</button></div>
                </div> : <p className="text-sm text-muted-foreground">Add a section below to start your document.</p>}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="new-section" className="sr-only">New section name</label>
            <input id="new-section" className="min-w-0 flex-1 rounded-lg border bg-white px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={newSection} onChange={(event) => setNewSection(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSection() } }} placeholder="Add a custom section" />
            <button type="button" onClick={addSection} disabled={!newSection.trim() || sections.some((item) => item.name.toLowerCase() === newSection.trim().toLowerCase())} className="rounded-lg border bg-white px-4 py-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">+ Add section</button>
          </div>
          <section aria-labelledby="save-template-title" className="space-y-4 rounded-xl border bg-white p-5 shadow-sm">
            <div>
              <h2 id="save-template-title" className="font-semibold">Save this template</h2>
              <p className="mt-1 text-sm text-muted-foreground">Only the template structure and field definitions are saved. Entered form values and images are excluded.</p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="custom-template-name">Template name</label>
              <input id="custom-template-name" className="w-full rounded-lg border px-4 py-3 outline-none focus:ring-2 focus:ring-teal-600" value={customTemplateName} onChange={(event) => setCustomTemplateName(event.target.value)} maxLength={160} />
            </div>
            {authError && <p role="alert" className="text-sm text-red-700">{authError}</p>}
            <button type="button" onClick={saveTemplate} disabled={!idToken || !baseTemplateId || isSavingTemplate || !customTemplateName.trim() || sections.length === 0} className="rounded-lg bg-teal-800 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50">{isSavingTemplate ? "Saving template..." : "Save to my templates"}</button>
            {templateSaveError && <p role="alert" className="text-sm text-red-700">{templateSaveError}</p>}
            {templateSaveMessage && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-950">{templateSaveMessage}</p>}
            {savedListError && <p role="alert" className="text-sm text-red-700">{savedListError}</p>}
            {savedTemplates.length > 0 && <div className="space-y-3 border-t pt-4">
              <h3 className="font-semibold">My saved templates</h3>
              <ul className="space-y-2">
                {savedTemplates.map((savedTemplate) => <li key={savedTemplate.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3">
                  <div><p className="font-medium">{savedTemplate.title}</p><p className="text-xs text-muted-foreground">{savedTemplate.sections.length} sections · {savedTemplate.category}</p></div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => loadSavedTemplate(savedTemplate)} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100">Load structure</button>
                    <button type="button" aria-expanded={previewedSavedTemplateId === savedTemplate.id} onClick={() => setPreviewedSavedTemplateId((current) => current === savedTemplate.id ? "" : savedTemplate.id)} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100">{previewedSavedTemplateId === savedTemplate.id ? "Hide preview" : "Preview"}</button>
                  </div>
                  {previewedSavedTemplateId === savedTemplate.id && <div className="mt-3 space-y-3 border-t pt-3">
                    <TemplatePreview title={savedTemplate.title} sections={makeDraftSections(savedTemplate)} />
                    <Link to={`/documents/new/${templateId}?template=${encodeURIComponent(savedTemplate.id)}`} className="inline-flex rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900">Use this template</Link>
                  </div>}
                </li>)}
              </ul>
            </div>}
          </section>
        </div>
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Template overview</p>
            <h2 className="mt-3 font-semibold">{customTemplateName || `${template.title} custom`}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Customized from {template.title}</p>
            <div className="mt-5 space-y-3 border-t pt-4 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Sections</span><span className="font-medium">{sections.length}</span></div><div className="flex justify-between"><span className="text-muted-foreground">Fields</span><span className="font-medium">{sections.reduce((count, section) => count + section.fields.length, 0)}</span></div><div className="flex justify-between"><span className="text-muted-foreground">Saved to account</span><span className="font-medium text-amber-800">After saving</span></div></div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><h2 className="font-semibold">Template privacy</h2><p className="mt-2">Only this reusable structure is saved to your private account. Clinical entries and images belong in the separate document flow and are not stored yet.</p></div>
        </aside>
      </div>
    </section>
  )
}
