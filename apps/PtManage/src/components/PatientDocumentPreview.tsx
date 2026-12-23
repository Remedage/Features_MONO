import type { PatientDocument } from "@/api"

type FieldDefinition = {
  key: string
  title: string
  type: string
  columns?: string[]
  row_labels?: string[]
}

type SectionDefinition = {
  key: string
  title: string
  fields?: FieldDefinition[]
}

type TemplateDefinition = {
  id?: string
  title: string
  sections: SectionDefinition[]
}

type WorkflowSnapshot = {
  title?: string
  version?: number
}

type DocumentSnapshot = {
  workflow?: WorkflowSnapshot
  templates?: TemplateDefinition[]
  values?: Record<string, unknown>
}

function valueKey(templateIndex: number, sectionKey: string, fieldKey: string) {
  return `${templateIndex}:${sectionKey}:${fieldKey}`
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function asString(value: unknown) {
  return typeof value === "string" ? value : ""
}

function TableValue({ field, value }: { field: FieldDefinition; value: unknown }) {
  const record = asRecord(value)
  const rows = Array.isArray(record?.rows) ? record.rows : null
  const rowLabels = Array.isArray(record?.rowLabels) ? record.rowLabels : []
  const columns = field.columns?.length ? field.columns : ["Column 1", "Column 2"]
  if (!rows) {
    const text = asString(value)
    return text.trim() ? <p className="whitespace-pre-wrap text-sm">{text}</p> : <p className="text-sm text-muted-foreground">Not recorded</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className="border bg-muted/40 p-2 text-left font-medium">Row name</th>
            {columns.map((column, index) => <th key={index} className="border bg-muted/40 p-2 text-left font-medium">{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              <th className="border p-2 text-left font-normal">{asString(rowLabels[rowIndex]) || "—"}</th>
              {(Array.isArray(row) ? row : columns.map(() => "")).map((cell, columnIndex) => (
                <td key={columnIndex} className="border p-2">{asString(cell) || "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ImageValue({ value }: { value: unknown }) {
  const record = asRecord(value)
  const dataUrl = typeof record?.dataUrl === "string" ? record.dataUrl : ""
  const name = asString(record?.name) || "Image"
  if (dataUrl.startsWith("data:image/")) {
    return <img src={dataUrl} alt={name} className="max-h-72 max-w-full rounded-lg border object-contain" />
  }
  return <p className="text-sm text-muted-foreground">{name}{record?.note ? ` — ${asString(record.note)}` : " (image not embedded)"}</p>
}

function FieldValue({ field, value }: { field: FieldDefinition; value: unknown }) {
  if (field.type === "table") return <TableValue field={field} value={value} />
  if (field.type === "image") {
    const record = asRecord(value)
    if (record) return <ImageValue value={value} />
    const text = asString(value)
    return text.trim() ? <p className="text-sm">{text}</p> : <p className="text-sm text-muted-foreground">Not recorded</p>
  }
  const text = asString(value)
  if (!text.trim()) return <p className="text-sm text-muted-foreground">Not recorded</p>
  return <p className="whitespace-pre-wrap text-sm">{text}</p>
}

/** Read-only rendering of a saved patient document snapshot for open/preview. */
export function PatientDocumentPreview({ document }: { document: PatientDocument }) {
  const snapshot = (document.content_snapshot ?? {}) as DocumentSnapshot
  const templates = Array.isArray(snapshot.templates) ? snapshot.templates : []
  const values = asRecord(snapshot.values) ?? {}
  const title = snapshot.workflow?.title || "Patient document"

  return (
    <div className="space-y-6">
      <header className="space-y-1 border-b pb-4">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Saved document · {document.status} · v{document.version}</p>
        <h3 className="text-2xl font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">MedDocs flow v{document.meddocs_flow_version} · Updated {new Date(document.updated_at).toLocaleString()}</p>
      </header>
      {templates.length === 0 && <p className="text-sm text-muted-foreground">This document does not contain a flow snapshot to preview.</p>}
      {templates.map((template, templateIndex) => (
        <section key={template.id ?? templateIndex} className="space-y-4">
          <h4 className="text-lg font-semibold">{template.title}</h4>
          {(template.sections ?? []).map((section) => {
              const fields = section.fields ?? []
              return (
                <div key={section.key} className="space-y-3 rounded-xl border p-4">
                  <h5 className="text-sm font-semibold">{section.title}</h5>
                  {fields.length === 0 ? (
                    <FieldValue field={{ key: "content", title: "Notes", type: "notes" }} value={values[valueKey(templateIndex, section.key, "content")]} />
                  ) : fields.map((field) => (
                    <div key={field.key} className="space-y-1">
                      <p className="text-sm font-medium">{field.title}</p>
                      <FieldValue field={field} value={values[valueKey(templateIndex, section.key, field.key)]} />
                    </div>
                  ))}
                </div>
              )
            })}
        </section>
      ))}
    </div>
  )
}
