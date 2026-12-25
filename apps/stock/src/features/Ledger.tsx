import { useEffect, useState } from "react"
import { stockApi } from "../api/stock"
import { MovementRow } from "./Inventory"
import type { StockMovement } from "../types"

export function Ledger({ refreshKey }: { refreshKey: number }) {
  const [movements, setMovements] = useState<StockMovement[] | null>(null)
  const [typeFilter, setTypeFilter] = useState<string>("all")

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const rows = await stockApi.movements(undefined, 300)
        if (active) setMovements(rows)
      } catch {
        if (active) setMovements([])
      }
    })()
    return () => { active = false }
  }, [refreshKey])

  const rows = (movements ?? []).filter((movement) => typeFilter === "all" || movement.movement_type === typeFilter)

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>Movement ledger</h2>
          <p className="section-help">Immutable audit trail of every stock receipt, issue, adjustment, and write-off.</p>
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by movement type">
          <option value="all">All movements</option>
          <option value="receive">Receipts</option>
          <option value="issue">Issues</option>
          <option value="adjust">Adjustments</option>
          <option value="write_off">Write-offs</option>
          <option value="return">Returns</option>
        </select>
      </div>
      {movements === null ? (
        <div className="empty">Loading ledger…</div>
      ) : rows.length === 0 ? (
        <div className="empty">No movements recorded yet.</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>When</th><th>Item</th><th>Type</th><th className="num">Qty</th><th>Batch / asset</th><th>By</th><th>Reason / note</th></tr>
            </thead>
            <tbody>
              {rows.map((movement) => (
                <MovementRow key={movement.id} movement={movement} showItem />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
