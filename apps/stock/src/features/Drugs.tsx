import { useEffect, useState } from "react"
import { stockApi } from "../api/stock"
import { fmtDate, fmtQty, todayString } from "../lib/format"
import type { DrugBatch } from "../types"

function plusDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function Drugs({ refreshKey }: { refreshKey: number }) {
  const [batches, setBatches] = useState<DrugBatch[] | null>(null)
  const [today, setToday] = useState("")
  const [expiringOnly, setExpiringOnly] = useState(true)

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
                    <td className="num">{fmtQty(batch.quantity_on_hand)}{batch.item_unit ? ` ${batch.item_unit}` : ""}</td>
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
