import { useEffect, useState } from "react"
import { stockApi } from "../api/stock"
import { fmtDate, fmtQty, todayString } from "../lib/format"
import type { DrugBatch } from "../types"

function plusDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

interface DrugsProps {
  canWrite: boolean
  refreshKey: number
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
}

export function Drugs({ canWrite, refreshKey, runAction }: DrugsProps) {
  const [batches, setBatches] = useState<DrugBatch[] | null>(null)
  const [today, setToday] = useState("")
  const [expiringOnly, setExpiringOnly] = useState(true)
  const [busyBatchId, setBusyBatchId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const rows = await stockApi.batches(expiringOnly ? 90 : undefined)
        if (active) {
          setBatches(rows)
          setToday(todayString())
        }
      } catch {
        if (active) setBatches([])
      }
    })()
    return () => { active = false }
  }, [expiringOnly, refreshKey])

  const rows = batches ?? []
  const in30 = today ? plusDays(today, 30) : ""
  const expired = rows.filter((batch) => batch.expiry_date && batch.expiry_date < today)
  const expiringSoon = rows.filter((batch) => batch.expiry_date && batch.expiry_date >= today && batch.expiry_date <= in30)

  const quickAdjust = async (batch: DrugBatch, delta: number) => {
    if (!canWrite || busyBatchId) return
    setBusyBatchId(batch.id)
    await runAction(
      () => stockApi.adjust(batch.item_id, {
        quantity: delta,
        reason: delta > 0 ? "Quick batch stock increase" : "Quick batch stock decrease",
        batch_id: batch.id,
      }),
      delta > 0 ? "One unit added to batch." : "One unit removed from batch.",
    )
    setBusyBatchId(null)
  }

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>Drug batches</h2>
          <p className="section-help">Batch-level stock with expiry tracking for quality assurance. Issues consume first-expiry-first-out.</p>
        </div>
        <label className="checklist">
          <input type="checkbox" checked={expiringOnly} onChange={(e) => setExpiringOnly(e.target.checked)} />
          Expiring within 90 days
        </label>
      </div>

      {(expired.length > 0 || expiringSoon.length > 0) && (
        <div className="alert-row">
          {expired.length > 0 && <span className="badge badge-danger">{expired.length} expired batch{expired.length === 1 ? "" : "es"}</span>}
          {expiringSoon.length > 0 && <span className="badge badge-warn">{expiringSoon.length} expiring within 30 days</span>}
        </div>
      )}

      {batches === null ? (
        <div className="empty">Loading batches…</div>
      ) : rows.length === 0 ? (
        <div className="empty">{expiringOnly ? "No batches expiring within 90 days." : "No drug batches in stock."}</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Drug</th><th>Batch</th><th>Expiry</th><th className="num">On hand</th><th className="num">Unit cost</th><th>Received</th></tr>
            </thead>
            <tbody>
              {rows.map((batch) => {
                const expiredBatch = Boolean(batch.expiry_date && today && batch.expiry_date < today)
                const soonBatch = Boolean(batch.expiry_date && today && batch.expiry_date >= today && batch.expiry_date <= in30)
                return (
                  <tr key={batch.id}>
                    <td>
                      <p className="cell-title">{batch.item_name}</p>
                      {batch.item_sku && <p className="cell-sub">{batch.item_sku}</p>}
                    </td>
                    <td>{batch.batch_number}</td>
                    <td>
                      {fmtDate(batch.expiry_date)}
                      {expiredBatch && <span className="badge badge-danger"> expired</span>}
                      {soonBatch && !expiredBatch && <span className="badge badge-warn"> ≤30d</span>}
                    </td>
                    <td className="num">
                      <span className="quantity-cell">
                        <span>{fmtQty(batch.quantity_on_hand)}{batch.item_unit ? ` ${batch.item_unit}` : ""}</span>
                        {canWrite && (
                          <span className="quick-adjust" aria-label={`Quick adjustment for batch ${batch.batch_number}`}>
                            <button
                              type="button"
                              className="quick-button"
                              disabled={busyBatchId === batch.id || batch.quantity_on_hand <= 0}
                              onClick={() => void quickAdjust(batch, -1)}
                              aria-label={`Decrease batch ${batch.batch_number} by one`}
                              title="Decrease by 1"
                            >−</button>
                            <button
                              type="button"
                              className="quick-button"
                              disabled={busyBatchId === batch.id}
                              onClick={() => void quickAdjust(batch, 1)}
                              aria-label={`Increase batch ${batch.batch_number} by one`}
                              title="Increase by 1"
                            >+</button>
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="num">{batch.unit_cost !== null ? fmtQty(batch.unit_cost) : "—"}</td>
                    <td>{fmtDate(batch.received_at)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
