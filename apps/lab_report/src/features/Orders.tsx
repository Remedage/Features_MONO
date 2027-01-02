import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { labApi } from "../api/lab"
import { fmtDateTime } from "../lib/format"
import type { LabOrder, LabOrderDetail, LabPatient, LabSummary, LabTest, OrderPriority, OrderStatus } from "../types"

interface OrdersProps {
  canWrite: boolean
  refreshKey: number
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
  onCreateReport?: (orderId: string) => void
}

const statusLabels: Record<OrderStatus, string> = {
  ordered: "Ordered",
  collected: "Collected",
  resulted: "Resulted",
  cancelled: "Cancelled",
}

const priorityLabels: Record<OrderPriority, string> = {
  routine: "Routine",
  urgent: "Urgent",
  stat: "STAT",
}

const statusFilters: Array<OrderStatus | "all"> = ["all", "ordered", "collected", "resulted", "cancelled"]

function statusBadge(status: OrderStatus) {
  const tone = status === "resulted" ? "badge-ok" : status === "cancelled" ? "badge-muted" : status === "ordered" ? "badge-info" : "badge-warn"
  return <span className={`badge ${tone}`}>{statusLabels[status]}</span>
}

function priorityBadge(priority: OrderPriority) {
  if (priority === "routine") return null
  return <span className={`badge ${priority === "stat" ? "badge-danger" : "badge-warn"}`}>{priorityLabels[priority]}</span>
}

export function Orders({ canWrite, refreshKey, runAction, onCreateReport }: OrdersProps) {
  const [summary, setSummary] = useState<LabSummary | null>(null)
  const [orders, setOrders] = useState<LabOrder[] | null>(null)
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all")
  const [showForm, setShowForm] = useState(false)
  const [selected, setSelected] = useState<LabOrderDetail | null>(null)

  const load = useCallback(async () => {
    try {
      const [summaryData, orderData] = await Promise.all([
        labApi.summary(),
        labApi.orders({ status: statusFilter === "all" ? undefined : statusFilter }),
      ])
      setSummary(summaryData)
      setOrders(orderData)
    } catch {
      setOrders([])
    }
  }, [statusFilter])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [summaryData, orderData] = await Promise.all([
          labApi.summary(),
          labApi.orders({ status: statusFilter === "all" ? undefined : statusFilter }),
        ])
        if (active) {
          setSummary(summaryData)
          setOrders(orderData)
        }
      } catch {
        if (active) setOrders([])
      }
    })()
    return () => { active = false }
  }, [statusFilter, refreshKey])

  const openDetail = async (order: LabOrder) => {
    try {
      setSelected(await labApi.orderDetail(order.id))
    } catch {
      setSelected(null)
    }
  }

  const refreshDetail = async () => {
    if (!selected) return
    setSelected(await labApi.orderDetail(selected.order.id))
  }

  return (
    <section>
      {summary && (
        <div className="stat-grid">
          <div className="stat-card"><strong>{summary.total}</strong><span>Total orders</span></div>
          <div className="stat-card"><strong>{summary.ordered}</strong><span>Awaiting collection</span></div>
          <div className="stat-card"><strong>{summary.collected}</strong><span>Collected</span></div>
          <div className="stat-card"><strong>{summary.resulted}</strong><span>Resulted</span></div>
          <div className={`stat-card ${summary.pending_priority ? "stat-warn" : ""}`}>
            <strong>{summary.pending_priority}</strong><span>Urgent / STAT pending</span>
          </div>
          <div className="stat-card"><strong>{summary.tests}</strong><span>Active tests</span></div>
        </div>
      )}

      <div className="card section">
        <div className="section-head">
          <div>
            <h2>Lab orders</h2>
            <p className="section-help">Orders for {"your hospital"}'s patients. Select an order to record results.</p>
          </div>
          {canWrite && (
            <button className="button" type="button" onClick={() => setShowForm((value) => !value)}>
              {showForm ? "Close form" : "New order"}
            </button>
          )}
        </div>
        {showForm && canWrite && (
          <OrderForm
            onDone={async () => { setShowForm(false); await load() }}
            runAction={runAction}
          />
        )}
        <div className="filter-row">
          <div className="kind-tabs" role="tablist">
            {statusFilters.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={statusFilter === value}
                className={statusFilter === value ? "kind-tab active" : "kind-tab"}
                onClick={() => setStatusFilter(value)}
              >
                {value === "all" ? "All" : statusLabels[value]}
              </button>
            ))}
          </div>
        </div>
        {orders === null ? (
          <div className="empty">Loading orders…</div>
        ) : orders.length === 0 ? (
          <div className="empty">No lab orders{canWrite ? " — create your first order above." : "."}</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Priority</th>
                  <th>Tests</th>
                  <th>Status</th>
                  <th>Ordered</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    className={selected?.order.id === order.id ? "row-selected" : ""}
                    onClick={() => void openDetail(order)}
                  >
                    <td>
                      <p className="cell-title">{order.patient_display_name}</p>
                      <p className="cell-sub">{order.id.slice(0, 8)}</p>
                    </td>
                    <td>{priorityBadge(order.priority) ?? <span className="badge badge-muted">Routine</span>}</td>
                    <td>{order.resulted_count}/{order.item_count} resulted</td>
                    <td>{statusBadge(order.status)}</td>
                    <td>{fmtDateTime(order.created_at)}</td>
                    <td>{order.ordered_by_name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <OrderDetailPanel
          key={selected.order.id}
          detail={selected}
          canWrite={canWrite}
          runAction={runAction}
          onCreateReport={onCreateReport}
          onChanged={async () => { await refreshDetail(); await load() }}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  )
}

function OrderForm({ onDone, runAction }: {
  onDone: () => Promise<void>
  runAction: OrdersProps["runAction"]
}) {
  const [patients, setPatients] = useState<LabPatient[] | null>(null)
  const [tests, setTests] = useState<LabTest[] | null>(null)
  const [patientId, setPatientId] = useState("")
  const [priority, setPriority] = useState<OrderPriority>("routine")
  const [notes, setNotes] = useState("")
  const [selectedTests, setSelectedTests] = useState<Set<string>>(new Set())

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [patientData, testData] = await Promise.all([labApi.patients(), labApi.tests()])
        if (active) {
          setPatients(patientData)
          setTests(testData)
        }
      } catch {
        if (active) {
          setPatients([])
          setTests([])
        }
      }
    })()
    return () => { active = false }
  }, [])

  const groupedTests = useMemo(() => {
    const groups = new Map<string, LabTest[]>()
    for (const test of tests ?? []) {
      const key = test.category ?? "Other"
      groups.set(key, [...(groups.get(key) ?? []), test])
    }
    return [...groups.entries()]
  }, [tests])

  const toggleTest = (id: string) => {
    setSelectedTests((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!patientId || selectedTests.size === 0) return
    const ok = await runAction(
      () => labApi.createOrder({
        patient_id: patientId,
        priority,
        clinical_notes: notes.trim() || undefined,
        items: [...selectedTests],
      }),
      "Lab order created.",
    )
    if (ok) {
      setPatientId(""); setPriority("routine"); setNotes(""); setSelectedTests(new Set())
      await onDone()
    }
  }

  return (
    <form className="card section order-form" onSubmit={(event) => void submit(event)}>
      <h3>New lab order</h3>
      <div className="form-grid">
        <label>
          Patient
          <select value={patientId} onChange={(e) => setPatientId(e.target.value)} required>
            <option value="">Select a patient…</option>
            {(patients ?? []).map((patient) => (
              <option key={patient.id} value={patient.id}>{patient.display_name}</option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select value={priority} onChange={(e) => setPriority(e.target.value as OrderPriority)}>
            <option value="routine">Routine</option>
            <option value="urgent">Urgent</option>
            <option value="stat">STAT</option>
          </select>
        </label>
        <label className="form-span">
          Clinical notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} placeholder="Optional clinical context" />
        </label>
      </div>
      {patients !== null && patients.length === 0 && (
        <p className="section-help">No patients synced yet — open the Patients tab and sync from PtManage first.</p>
      )}
      <fieldset className="service-fieldset">
        <legend>Tests ({selectedTests.size} selected)</legend>
        {tests === null ? (
          <div className="empty">Loading tests…</div>
        ) : tests.length === 0 ? (
          <div className="empty">No active tests — add them in the Test catalog tab first.</div>
        ) : (
          groupedTests.map(([category, categoryTests]) => (
            <div key={category} className="subsection">
              <h3>{category}</h3>
              <div className="checklist">
                {categoryTests.map((test) => (
                  <label key={test.id}>
                    <input
                      type="checkbox"
                      checked={selectedTests.has(test.id)}
                      onChange={() => toggleTest(test.id)}
                    />
                    {test.name} <span className="cell-sub">({test.code}{test.unit ? ` · ${test.unit}` : ""})</span>
                  </label>
                ))}
              </div>
            </div>
          ))
        )}
      </fieldset>
      <button className="button" type="submit" disabled={!patientId || selectedTests.size === 0}>
        Create order
      </button>
    </form>
  )
}

function OrderDetailPanel({ detail, canWrite, runAction, onCreateReport, onChanged, onClose }: {
  detail: LabOrderDetail
  canWrite: boolean
  runAction: OrdersProps["runAction"]
  onCreateReport?: (orderId: string) => void
  onChanged: () => Promise<void>
  onClose: () => void
}) {
  const { order, items } = detail
  const [status, setStatus] = useState<OrderStatus>(order.status)
  const [priority, setPriority] = useState<OrderPriority>(order.priority)
  const [notes, setNotes] = useState(order.clinical_notes ?? "")
  const [results, setResults] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((item) => [item.id, item.result_value ?? ""])),
  )

  const editable = canWrite && order.status !== "cancelled" && order.status !== "resulted"
  const pendingCount = items.filter((item) => item.status !== "resulted").length

  const saveOrder = async (event: FormEvent) => {
    event.preventDefault()
    const ok = await runAction(
      () => labApi.updateOrder(order.id, {
        status,
        priority,
        clinical_notes: notes.trim() || null,
      }),
      "Order updated.",
    )
    if (ok) await onChanged()
  }

  const saveResult = async (itemId: string) => {
    const value = (results[itemId] ?? "").trim()
    if (!value) return
    const ok = await runAction(
      () => labApi.recordResult(order.id, itemId, { result_value: value }),
      "Result recorded.",
    )
    if (ok) await onChanged()
  }

  const cancelOrder = async () => {
    const ok = await runAction(
      () => labApi.updateOrder(order.id, { status: "cancelled" }),
      "Order cancelled.",
    )
    if (ok) await onChanged()
  }

  return (
    <div className="card section">
      <div className="section-head">
        <div>
          <h2>{order.patient_display_name}</h2>
          <p className="section-help">
            {statusLabels[order.status]} · {priorityLabels[order.priority]} · ordered {fmtDateTime(order.created_at)}
            {order.ordered_by_name ? ` by ${order.ordered_by_name}` : ""}
          </p>
        </div>
        <div className="cell-actions">
          {order.status === "resulted" && onCreateReport && (
            <button className="button" type="button" onClick={() => onCreateReport(order.id)}>
              Create report
            </button>
          )}
          <button className="button secondary" type="button" onClick={onClose}>Close</button>
        </div>
      </div>

      {canWrite && order.status !== "resulted" && order.status !== "cancelled" && (
        <form className="inline-form" onSubmit={(event) => void saveOrder(event)}>
          <select value={status} onChange={(e) => setStatus(e.target.value as OrderStatus)} aria-label="Order status">
            <option value="ordered">Ordered</option>
            <option value="collected">Collected</option>
            <option value="resulted" disabled={pendingCount > 0}>Resulted{pendingCount > 0 ? ` (${pendingCount} pending)` : ""}</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select value={priority} onChange={(e) => setPriority(e.target.value as OrderPriority)} aria-label="Order priority">
            <option value="routine">Routine</option>
            <option value="urgent">Urgent</option>
            <option value="stat">STAT</option>
          </select>
          <input placeholder="Clinical notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
          <button className="button small" type="submit">Save</button>
          <button className="button small danger" type="button" onClick={() => void cancelOrder()}>Cancel order</button>
        </form>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Test</th>
              <th>Reference</th>
              <th>Result</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <p className="cell-title">{item.test_name}</p>
                  <p className="cell-sub">{item.test_code}{item.test_unit ? ` · ${item.test_unit}` : ""}</p>
                </td>
                <td>
                  {item.reference_low !== null || item.reference_high !== null
                    ? `${item.reference_low ?? "…"} – ${item.reference_high ?? "…"}`
                    : "—"}
                </td>
                <td>
                  {item.status === "resulted" ? (
                    <span>
                      {item.result_value}
                      {item.is_abnormal && <span className="badge badge-danger"> abnormal</span>}
                      {item.resulted_by_name && <p className="cell-sub">by {item.resulted_by_name} · {fmtDateTime(item.resulted_at)}</p>}
                    </span>
                  ) : editable ? (
                    <span className="cell-actions">
                      <input
                        placeholder="Result"
                        value={results[item.id] ?? ""}
                        onChange={(e) => setResults((current) => ({ ...current, [item.id]: e.target.value }))}
                        maxLength={500}
                      />
                      <button className="button small" type="button" onClick={() => void saveResult(item.id)}>
                        Save
                      </button>
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{item.status === "resulted" ? <span className="badge badge-ok">Resulted</span> : <span className="badge badge-info">Pending</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
