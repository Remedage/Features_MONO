import { useEffect, useState, type FormEvent } from "react"
import { stockApi } from "../api/stock"
import { fmtDate, fmtDateTime } from "../lib/format"
import type { EquipmentAsset, EquipmentStatus, StockItem } from "../types"

const statusLabels: Record<EquipmentStatus, string> = {
  in_service: "In service",
  maintenance: "Maintenance",
  retired: "Retired",
}

interface EquipmentProps {
  canWrite: boolean
  refreshKey: number
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
}

export function Equipment({ canWrite, refreshKey, runAction }: EquipmentProps) {
  const [assets, setAssets] = useState<EquipmentAsset[] | null>(null)
  const [items, setItems] = useState<StockItem[]>([])
  const [statusFilter, setStatusFilter] = useState<EquipmentStatus | "all">("all")
  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [assetRows, itemRows] = await Promise.all([
          stockApi.equipment(statusFilter === "all" ? undefined : statusFilter),
          stockApi.items({ kind: "equipment", include_inactive: false }),
        ])
        if (active) {
          setAssets(assetRows)
          setItems(itemRows)
        }
      } catch {
        if (active) setAssets([])
      }
    })()
    return () => { active = false }
  }, [statusFilter, refreshKey])

  const reload = async () => {
    setAssets(await stockApi.equipment(statusFilter === "all" ? undefined : statusFilter))
  }

  const setStatus = async (asset: EquipmentAsset, status: EquipmentStatus) => {
    if (status === asset.status) return
    const ok = await runAction(
      () => stockApi.updateAsset(asset.id, { status }),
      `Asset marked ${statusLabels[status].toLowerCase()}.`,
    )
    if (ok) await reload()
  }

  const saveMaintenance = async (asset: EquipmentAsset, nextDue: string) => {
    const ok = await runAction(
      () => stockApi.updateAsset(asset.id, {
        last_maintenance_at: new Date().toISOString(),
        next_maintenance_due: nextDue || null,
      }),
      "Maintenance logged.",
    )
    if (ok) await reload()
  }

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>Equipment</h2>
          <p className="section-help">Serialized assets with service status and maintenance scheduling.</p>
        </div>
        <div className="head-actions">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as EquipmentStatus | "all")} aria-label="Filter by status">
            <option value="all">All statuses</option>
            <option value="in_service">In service</option>
            <option value="maintenance">Maintenance</option>
            <option value="retired">Retired</option>
          </select>
          {canWrite && (
            <button className="button" type="button" onClick={() => setShowForm((v) => !v)}>
              {showForm ? "Close" : "Register asset"}
            </button>
          )}
        </div>
      </div>

      {showForm && canWrite && (
        <AssetForm items={items} runAction={runAction} onDone={async () => { setShowForm(false); await reload() }} />
      )}

      {assets === null ? (
        <div className="empty">Loading equipment…</div>
      ) : assets.length === 0 ? (
        <div className="empty">No equipment assets{statusFilter !== "all" ? " with this status" : ""} yet.</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Equipment</th><th>Serial</th><th>Status</th><th>Location</th><th>Last maintenance</th><th>Next due</th></tr>
            </thead>
            <tbody>
              {assets.map((asset) => (
                <AssetRow
                  key={asset.id}
                  asset={asset}
                  canWrite={canWrite}
                  onStatus={(status) => void setStatus(asset, status)}
                  onMaintenance={(nextDue) => void saveMaintenance(asset, nextDue)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function AssetForm({ items, runAction, onDone }: {
  items: StockItem[]
  runAction: EquipmentProps["runAction"]
  onDone: () => Promise<void>
}) {
  const [itemId, setItemId] = useState("")
  const [serial, setSerial] = useState("")
  const [location, setLocation] = useState("")

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!itemId) return
    const ok = await runAction(
      () => stockApi.registerAsset({
        item_id: itemId,
        serial_number: serial.trim() || undefined,
        location: location.trim() || undefined,
      }),
      "Asset registered.",
    )
    if (ok) {
      setItemId(""); setSerial(""); setLocation("")
      await onDone()
    }
  }

  return (
    <form className="inline-form" onSubmit={(event) => void submit(event)}>
      <select required value={itemId} onChange={(e) => setItemId(e.target.value)} aria-label="Equipment item">
        <option value="">Equipment item…</option>
        {items.map((item) => <option key={item.id} value={item.id}>{item.name}{item.sku ? ` (${item.sku})` : ""}</option>)}
      </select>
      <input placeholder="Serial number" value={serial} onChange={(e) => setSerial(e.target.value)} maxLength={120} />
      <input placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} />
      <button className="button" type="submit" disabled={!itemId}>Register</button>
    </form>
  )
}

function AssetRow({ asset, canWrite, onStatus, onMaintenance }: {
  asset: EquipmentAsset
  canWrite: boolean
  onStatus: (status: EquipmentStatus) => void
  onMaintenance: (nextDue: string) => void
}) {
  const [nextDue, setNextDue] = useState("")
  return (
    <tr>
      <td>
        <p className="cell-title">{asset.item_name}</p>
        {asset.item_sku && <p className="cell-sub">{asset.item_sku}</p>}
      </td>
      <td>{asset.serial_number ?? "—"}</td>
      <td>
        {canWrite ? (
          <select value={asset.status} onChange={(e) => onStatus(e.target.value as EquipmentStatus)} aria-label="Asset status">
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        ) : (
          <span className={`badge badge-${asset.status === "in_service" ? "ok" : asset.status === "maintenance" ? "warn" : "muted"}`}>{statusLabels[asset.status]}</span>
        )}
      </td>
      <td>{asset.location ?? "—"}</td>
      <td>{asset.last_maintenance_at ? fmtDateTime(asset.last_maintenance_at) : "—"}</td>
      <td>
        <span className="cell-sub">{fmtDate(asset.next_maintenance_due)}</span>
        {canWrite && (
          <span className="cell-actions">
            <input type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} aria-label="Next maintenance due" />
            <button className="button small secondary" type="button" disabled={!nextDue} onClick={() => onMaintenance(nextDue)}>Log</button>
          </span>
        )}
      </td>
    </tr>
  )
}
