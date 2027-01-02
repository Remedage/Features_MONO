import { useState } from "react"
import { labApi } from "../api/lab"
import { fmtDateTime } from "../lib/format"
import { buildReportContent } from "./report-content"
import type {
  LabDocument,
  LabOrderDetail,
  ReportContent,
  ReportEntry,
  ReportTemplate,
} from "../types"

interface ReportComposerProps {
  order: LabOrderDetail
  template: ReportTemplate
  canWrite: boolean
  initialContent?: ReportContent
  initialTitle?: string
  documentId?: string
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
  onDone: () => void
}

/** Read-only rendering of a report content snapshot, shared by composer preview and saved documents. */
export function ReportDocumentView({
  title,
  templateTitle,
  patientName,
  orderId,
  status,
  content,
  footer,
}: {
  title: string
  templateTitle: string
  patientName: string
  orderId: string
  status: string
  content: ReportContent
  footer?: string
}) {
  return (
    <article className="report-document">
      <header className="report-document-head">
        <div>
          <h2>{title}</h2>
          <p className="cell-sub">{templateTitle}</p>
        </div>
        <dl className="report-document-meta">
          <div><dt>Patient</dt><dd>{patientName}</dd></div>
          <div><dt>Order</dt><dd>{orderId.slice(0, 8)}</dd></div>
          <div><dt>Status</dt><dd className="capitalize">{status}</dd></div>
        </dl>
      </header>
      {content.sections.map((section) => (
        <section key={section.key} className="report-document-section">
          <h3>{section.title}</h3>
          {section.entries.length === 0 && <p className="cell-sub">No fields.</p>}
          {section.entries.map((entry) =>
            entry.type === "table" && entry.table ? (
              <div key={entry.key} className="report-table-wrap">
                <p className="report-entry-title">{entry.title}</p>
                <table className="data-table report-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      {entry.table.columns.map((column, index) => <th key={index}>{column || `Column ${index + 1}`}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {entry.table.cells.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        <th>{entry.table!.row_labels[rowIndex] || `Row ${rowIndex + 1}`}</th>
                        {row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : entry.type === "image" ? (
              <div key={entry.key} className="report-entry">
                <p className="report-entry-title">{entry.title}</p>
                <p className="cell-sub">Image attachment — not captured in this report.</p>
              </div>
            ) : (
              <div key={entry.key} className="report-entry">
                <p className="report-entry-title">{entry.title}</p>
                {entry.type === "notes"
                  ? <p className="report-entry-value report-entry-notes">{entry.value || "—"}</p>
                  : <p className="report-entry-value">{entry.value || "—"}</p>}
              </div>
            ),
          )}
        </section>
      ))}
      {footer && <footer className="report-document-footer">{footer}</footer>}
    </article>
  )
}

/** Composer for a lab report: template fields pre-filled from the order, editable before saving. */
export function ReportComposer({
  order,
  template,
  canWrite,
  initialContent,
  initialTitle,
  documentId,
  runAction,
  onDone,
}: ReportComposerProps) {
  const [title, setTitle] = useState(
    initialTitle ?? `${template.title} — ${order.order.patient_display_name}`,
  )
  const [content, setContent] = useState<ReportContent>(
    () => initialContent ?? buildReportContent(template, order),
  )
  const [isSaving, setIsSaving] = useState(false)

  const editable = canWrite

  function updateEntry(sectionKey: string, entryKey: string, updates: Partial<ReportEntry>) {
    setContent((current) => ({
      sections: current.sections.map((section) =>
        section.key !== sectionKey
          ? section
          : {
              ...section,
              entries: section.entries.map((entry) =>
                entry.key === entryKey ? { ...entry, ...updates } : entry,
              ),
            },
      ),
    }))
  }

  function updateCell(sectionKey: string, entryKey: string, rowIndex: number, columnIndex: number, value: string) {
    setContent((current) => ({
      sections: current.sections.map((section) =>
        section.key !== sectionKey
          ? section
          : {
              ...section,
              entries: section.entries.map((entry) => {
                if (entry.key !== entryKey || !entry.table) return entry
                const cells = entry.table.cells.map((row, index) =>
                  index === rowIndex
                    ? row.map((cell, cellIndex) => (cellIndex === columnIndex ? value : cell))
                    : row,
                )
                return { ...entry, table: { ...entry.table, cells } }
              }),
            },
      ),
    }))
  }

  function addTableRow(sectionKey: string, entryKey: string) {
    setContent((current) => ({
      sections: current.sections.map((section) =>
        section.key !== sectionKey
          ? section
          : {
              ...section,
              entries: section.entries.map((entry) => {
                if (entry.key !== entryKey || !entry.table) return entry
                const columnCount = entry.table.columns.length
                return {
                  ...entry,
                  table: {
                    ...entry.table,
                    row_labels: [...entry.table.row_labels, ""],
                    cells: [...entry.table.cells, Array.from({ length: columnCount }, () => "")],
                  },
                }
              }),
            },
      ),
    }))
  }

  function removeTableRow(sectionKey: string, entryKey: string, rowIndex: number) {
    setContent((current) => ({
      sections: current.sections.map((section) =>
        section.key !== sectionKey
          ? section
          : {
              ...section,
              entries: section.entries.map((entry) => {
                if (entry.key !== entryKey || !entry.table || entry.table.cells.length <= 1) return entry
                return {
                  ...entry,
                  table: {
                    ...entry.table,
                    row_labels: entry.table.row_labels.filter((_, index) => index !== rowIndex),
                    cells: entry.table.cells.filter((_, index) => index !== rowIndex),
                  },
                }
              }),
            },
      ),
    }))
  }

  async function persist(finalize: boolean): Promise<LabDocument | null> {
    const trimmedTitle = title.trim()
    if (!trimmedTitle) return null
    let saved: LabDocument | null = null
    const ok = await runAction(async () => {
      saved = documentId
        ? await labApi.updateDocument(documentId, { title: trimmedTitle, content })
        : await labApi.createDocument(order.order.id, {
            template_source: template.source,
            template_id: template.id,
            template_slug: template.slug,
            template_title: template.title,
            template_version: template.version,
            title: trimmedTitle,
            content,
          })
      if (finalize && saved) {
        saved = await labApi.finalizeDocument(saved.id)
      }
    }, finalize ? "Report finalized." : "Report draft saved.")
    return ok ? saved : null
  }

  const saveDraft = async () => {
    setIsSaving(true)
    try {
      const saved = await persist(false)
      if (saved) onDone()
    } finally {
      setIsSaving(false)
    }
  }

  const saveAndFinalize = async () => {
    setIsSaving(true)
    try {
      const saved = await persist(true)
      if (saved) onDone()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="report-composer">
      <div className="no-print">
        <div className="card section">
          <div className="section-head">
            <div>
              <h2>Compose lab report</h2>
              <p className="section-help">
                {order.order.patient_display_name} · {template.title}
                {template.source === "custom" ? " (hospital draft)" : " (base template)"}
              </p>
            </div>
            <button className="button secondary" type="button" onClick={onDone}>Back</button>
          </div>
          <div className="form-grid">
            <label className="form-span">
              Report title
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} disabled={!editable} />
            </label>
          </div>
          {content.sections.map((section) => (
            <fieldset key={section.key} className="service-fieldset report-section">
              <legend>{section.title}</legend>
              {section.entries.map((entry) => (
                <div key={entry.key} className="report-field">
                  <p className="report-entry-title">{entry.title}</p>
                  {entry.type === "table" && entry.table ? (
                    <div className="table-wrap">
                      <table className="data-table report-edit-table">
                        <thead>
                          <tr>
                            <th>Row</th>
                            {entry.table.columns.map((column, columnIndex) => (
                              <th key={columnIndex}>{column || `Column ${columnIndex + 1}`}</th>
                            ))}
                            {editable && <th />}
                          </tr>
                        </thead>
                        <tbody>
                          {entry.table.cells.map((row, rowIndex) => (
                            <tr key={rowIndex}>
                              <th>{entry.table!.row_labels[rowIndex] || `Row ${rowIndex + 1}`}</th>
                              {row.map((cell, columnIndex) => (
                                <td key={columnIndex}>
                                  <input
                                    value={cell}
                                    disabled={!editable}
                                    onChange={(event) =>
                                      updateCell(section.key, entry.key, rowIndex, columnIndex, event.target.value)
                                    }
                                    aria-label={`${entry.title} row ${rowIndex + 1} column ${columnIndex + 1}`}
                                  />
                                </td>
                              ))}
                              {editable && (
                                <td>
                                  <button
                                    type="button"
                                    className="button small secondary"
                                    disabled={entry.table!.cells.length <= 1}
                                    onClick={() => removeTableRow(section.key, entry.key, rowIndex)}
                                  >
                                    Remove
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {editable && (
                        <button
                          type="button"
                          className="button small secondary"
                          onClick={() => addTableRow(section.key, entry.key)}
                        >
                          + Add row
                        </button>
                      )}
                    </div>
                  ) : entry.type === "image" ? (
                    <p className="cell-sub">Image attachment — not captured in this report.</p>
                  ) : entry.type === "notes" ? (
                    <textarea
                      className="report-notes"
                      value={entry.value ?? ""}
                      disabled={!editable}
                      onChange={(event) => updateEntry(section.key, entry.key, { value: event.target.value })}
                      maxLength={20000}
                    />
                  ) : (
                    <input
                      type={entry.type === "number" || entry.type === "date" || entry.type === "time" ? entry.type : "text"}
                      value={entry.value ?? ""}
                      disabled={!editable}
                      onChange={(event) => updateEntry(section.key, entry.key, { value: event.target.value })}
                      maxLength={20000}
                    />
                  )}
                </div>
              ))}
            </fieldset>
          ))}
          {editable && (
            <div className="cell-actions">
              <button className="button" type="button" disabled={isSaving || !title.trim()} onClick={() => void saveDraft()}>
                {isSaving ? "Saving…" : "Save draft"}
              </button>
              <button className="button secondary" type="button" disabled={isSaving || !title.trim()} onClick={() => void saveAndFinalize()}>
                Save &amp; finalize
              </button>
              <button className="button secondary" type="button" onClick={() => window.print()}>
                Print
              </button>
            </div>
          )}
          {!editable && (
            <button className="button secondary" type="button" onClick={() => window.print()}>
              Print
            </button>
          )}
        </div>
      </div>
      <div className="print-document">
        <ReportDocumentView
          title={title.trim() || template.title}
          templateTitle={template.title}
          patientName={order.order.patient_display_name}
          orderId={order.order.id}
          status="draft"
          content={content}
          footer={`Generated ${fmtDateTime(new Date().toISOString())}`}
        />
      </div>
    </div>
  )
}
