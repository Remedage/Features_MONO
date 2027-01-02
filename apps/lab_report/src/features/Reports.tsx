import { useCallback, useEffect, useMemo, useState } from "react"
import { labApi } from "../api/lab"
import { fmtDateTime } from "../lib/format"
import { ReportComposer, ReportDocumentView } from "./ReportComposer"
import type {
  LabDocument,
  LabOrder,
  LabOrderDetail,
  ReportTemplate,
  ReportTemplatesResponse,
} from "../types"

interface ReportsProps {
  canWrite: boolean
  refreshKey: number
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
  initialOrderId?: string | null
  onInitialOrderHandled?: () => void
}

type ComposeState = {
  order: LabOrderDetail
  template: ReportTemplate
  document?: LabDocument
}

/** Reports tab: lists lab report documents and composes new ones from MedDocs templates. */
export function Reports({ canWrite, refreshKey, runAction, initialOrderId, onInitialOrderHandled }: ReportsProps) {
  const [documents, setDocuments] = useState<LabDocument[] | null>(null)
  const [templates, setTemplates] = useState<ReportTemplatesResponse | null>(null)
  const [templatesError, setTemplatesError] = useState("")
  const [orders, setOrders] = useState<LabOrder[] | null>(null)
  const [compose, setCompose] = useState<ComposeState | null>(null)
  const [viewing, setViewing] = useState<LabDocument | null>(null)
  const [picking, setPicking] = useState(() => Boolean(initialOrderId))
  const [pickOrderId, setPickOrderId] = useState(() => initialOrderId ?? "")
  const [pickTemplateKey, setPickTemplateKey] = useState("")

  const load = useCallback(async () => {
    try {
      const [documentData, templateData, orderData] = await Promise.all([
        labApi.documents(),
        labApi.reportTemplates().catch(() => null),
        labApi.orders(),
      ])
      setDocuments(documentData)
      setTemplates(templateData)
      setTemplatesError(templateData ? "" : "Report templates are unavailable. Check the MedDocs integration.")
      setOrders(orderData)
    } catch {
      setDocuments([])
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [documentData, templateData, orderData] = await Promise.all([
          labApi.documents(),
          labApi.reportTemplates().catch(() => null),
          labApi.orders(),
        ])
        if (!active) return
        setDocuments(documentData)
        setTemplates(templateData)
        setTemplatesError(templateData ? "" : "Report templates are unavailable. Check the MedDocs integration.")
        setOrders(orderData)
      } catch {
        if (active) setDocuments([])
      }
    })()
    return () => { active = false }
  }, [refreshKey])

  const allTemplates = useMemo(() => {
    if (!templates) return []
    return [...templates.system, ...templates.custom]
  }, [templates])

  const templateKey = (template: ReportTemplate) => `${template.source}:${template.id}`

  const startCompose = async (orderId: string, template?: ReportTemplate) => {
    const resolvedTemplate = template
      ?? allTemplates.find((item) => templateKey(item) === (pickTemplateKey || (allTemplates[0] ? templateKey(allTemplates[0]) : "")))
      ?? templates?.system[0]
      ?? templates?.custom[0]
    if (!resolvedTemplate) return
    try {
      const detail = await labApi.orderDetail(orderId)
      setCompose({ order: detail, template: resolvedTemplate })
      setPicking(false)
      setViewing(null)
    } catch {
      // order detail failure leaves the picker open
    }
  }

  useEffect(() => {
    if (initialOrderId) onInitialOrderHandled?.()
  }, [initialOrderId, onInitialOrderHandled])

  const openPicker = () => {
    const firstResulted = orders?.find((order) => order.status === "resulted") ?? orders?.[0]
    setPickOrderId(firstResulted?.id ?? "")
    setPickTemplateKey(allTemplates[0] ? templateKey(allTemplates[0]) : "")
    setPicking(true)
  }

  const effectiveTemplateKey = pickTemplateKey || (allTemplates[0] ? templateKey(allTemplates[0]) : "")

  const beginCompose = () => {
    if (!pickOrderId) return
    const template = allTemplates.find((item) => templateKey(item) === effectiveTemplateKey)
    void startCompose(pickOrderId, template)
  }

  const editDocument = async (document: LabDocument) => {
    const template = allTemplates.find(
      (item) => item.source === document.template_source && item.id === document.template_id,
    )
    if (!template) return
    try {
      const detail = await labApi.orderDetail(document.order_id)
      setCompose({ order: detail, template, document })
      setViewing(null)
    } catch {
      // leave list unchanged
    }
  }

  const finalizeDocument = async (document: LabDocument) => {
    const ok = await runAction(() => labApi.finalizeDocument(document.id), "Report finalized.")
    if (ok) {
      setViewing(null)
      await load()
    }
  }

  if (compose) {
    return (
      <ReportComposer
        key={compose.document?.id ?? `${compose.order.order.id}-${compose.template.source}-${compose.template.id}`}
        order={compose.order}
        template={compose.template}
        canWrite={canWrite}
        documentId={compose.document?.id}
        initialContent={compose.document?.content}
        initialTitle={compose.document?.title}
        runAction={runAction}
        onDone={() => { setCompose(null); void load() }}
      />
    )
  }

  if (viewing) {
    const document = viewing
    return (
      <section>
        <div className="card section">
          <div className="section-head">
            <div>
              <h2>{document.title}</h2>
              <p className="section-help">
                {document.patient_display_name ?? "Patient"} · {document.template_title} ·{" "}
                <span className={`badge ${document.status === "final" ? "badge-ok" : "badge-info"}`}>
                  {document.status === "final" ? "Final" : "Draft"}
                </span>
              </p>
            </div>
            <div className="cell-actions">
              <button className="button secondary" type="button" onClick={() => window.print()}>Print</button>
              {canWrite && document.status === "draft" && (
                <>
                  <button className="button secondary" type="button" onClick={() => void editDocument(document)}>Edit</button>
                  <button className="button" type="button" onClick={() => void finalizeDocument(document)}>Finalize</button>
                </>
              )}
              <button className="button secondary" type="button" onClick={() => setViewing(null)}>Back</button>
            </div>
          </div>
          <ReportDocumentView
            title={document.title}
            templateTitle={document.template_title}
            patientName={document.patient_display_name ?? ""}
            orderId={document.order_id}
            status={document.status}
            content={document.content}
            footer={`Created by ${document.created_by_name ?? "unknown"} · ${fmtDateTime(document.created_at)}${document.finalized_at ? ` · Finalized ${fmtDateTime(document.finalized_at)}` : ""}`}
          />
        </div>
      </section>
    )
  }

  return (
    <section>
      <div className="card section">
        <div className="section-head">
          <div>
            <h2>Lab reports</h2>
            <p className="section-help">
              Documents composed from MedDocs lab test templates and lab order results.
            </p>
          </div>
          {canWrite && (
            <button className="button" type="button" onClick={openPicker} disabled={!templates || allTemplates.length === 0}>
              New report
            </button>
          )}
        </div>
        {templatesError && <p className="status-error">{templatesError}</p>}
        {templates && !templates.custom_available && (
          <p className="section-help">Hospital lab test drafts are unavailable — the meddocs service is not assigned to this hospital. Base templates are still usable.</p>
        )}
        {picking && (
          <div className="card section order-form">
            <h3>New lab report</h3>
            <div className="form-grid">
              <label>
                Lab order
                <select value={pickOrderId} onChange={(event) => setPickOrderId(event.target.value)}>
                  {(orders ?? []).map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.patient_display_name} · {order.status} · {fmtDateTime(order.created_at)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Template
                <select value={effectiveTemplateKey} onChange={(event) => setPickTemplateKey(event.target.value)}>
                  {templates?.system.map((template) => (
                    <option key={templateKey(template)} value={templateKey(template)}>
                      {template.title} (base)
                    </option>
                  ))}
                  {templates?.custom.map((template) => (
                    <option key={templateKey(template)} value={templateKey(template)}>
                      {template.title} (hospital draft)
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="cell-actions">
              <button className="button" type="button" disabled={!pickOrderId || !effectiveTemplateKey} onClick={beginCompose}>
                Compose report
              </button>
              <button className="button secondary" type="button" onClick={() => setPicking(false)}>Cancel</button>
            </div>
          </div>
        )}
        {documents === null ? (
          <div className="empty">Loading reports…</div>
        ) : documents.length === 0 ? (
          <div className="empty">No lab reports yet{canWrite ? " — create one with New report." : "."}</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Patient</th>
                  <th>Template</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.id} className="row-clickable" onClick={() => setViewing(document)}>
                    <td><p className="cell-title">{document.title}</p><p className="cell-sub">{document.order_id.slice(0, 8)}</p></td>
                    <td>{document.patient_display_name ?? "—"}</td>
                    <td>{document.template_title}</td>
                    <td><span className={`badge ${document.status === "final" ? "badge-ok" : "badge-info"}`}>{document.status === "final" ? "Final" : "Draft"}</span></td>
                    <td>{fmtDateTime(document.created_at)}</td>
                    <td>{document.created_by_name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
