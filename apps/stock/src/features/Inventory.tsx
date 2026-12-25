import { useCallback, useEffect, useState, type FormEvent } from "react"
import { useAlert } from "../../../../packages/ui-kit/src/components/alert-toast"
import { stockApi, StockApiError } from "../api/stock"
import { fmtDate, fmtDateTime, fmtQty, todayString } from "../lib/format"
import type { ItemDetail, ItemKind, StockItem, StockSummary, StockMovement } from "../types"

const kindLabels: Record<ItemKind, string> = { product: "Products", drug: "Drugs", equipment: "Equipment" }

interface InventoryProps {
  canWrite: boolean
  refreshKey: number
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
}

function errorMessage(error: unknown): string {
  return error instanceof StockApiError ? error.message : "The request could not be completed. Try again."
}

export function Inventory({ canWrite, refreshKey, runAction }: InventoryProps) {
  const [summary, setSummary] = useState<StockSummary | null>(null)
  const [items, setItems] = useState<StockItem[] | null>(null)
  const [kind, setKind] = useState<ItemKind | "all">("all")
  const [search, setSearch] = useState("")
  const [showForm, setShowForm] = useState(false)
  const [selected, setSelected] = useState<ItemDetail | null>(null)
  const [action, setAction] = useState<"receive" | "issue" | "adjust" | "edit" | null>(null)
  const [today, setToday] = useState("")
  const [busyItemId, setBusyItemId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [summaryData, itemData] = await Promise.all([
        stockApi.summary(),
        stockApi.items({ kind: kind === "all" ? undefined : kind, q: search || undefined, include_inactive: true }),
      ])
      setSummary(summaryData)
      setItems(itemData)
    } catch {
      setItems([])
    }
  }, [kind, search])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [summaryData, itemData] = await Promise.all([
          stockApi.summary(),
          stockApi.items({ kind: kind === "all" ? undefined : kind, q: search || undefined, include_inactive: true }),
        ])
        if (active) {
          setSummary(summaryData)
          setItems(itemData)
          setToday(todayString())
        }
      } catch {
        if (active) setItems([])
      }
    })()
    return () => { active = false }
  }, [kind, search, refreshKey])

  const openDetail = async (item: StockItem) => {
    try {
      setSelected(await stockApi.itemDetail(item.id))
      setAction(null)
    } catch (error) {
      setSelected(null)
      void errorMessage(error)
    }
  }

  const refreshDetail = async () => {
    if (!selected) return
    setSelected(await stockApi.itemDetail(selected.item.id))
  }

  const isLow = (item: StockItem) =>
    item.kind === "product" && item.reorder_level !== null && item.on_hand <= item.reorder_level

  const quickAdjust = async (item: StockItem, delta: number) => {
    if (!canWrite || item.kind !== "product" || busyItemId) return
    setBusyItemId(item.id)
    const ok = await runAction(
      () => stockApi.adjust(item.id, {
        quantity: delta,
        reason: delta > 0 ? "Quick stock increase" : "Quick stock decrease",
      }),
      delta > 0 ? "One unit added." : "One unit removed.",
    )
    setBusyItemId(null)
    if (ok) await load()
  }

  return (
    <section>
      {summary && (
        <div className="stat-grid">
          <div className="stat-card"><strong>{summary.items.total}</strong><span>Catalog items</span></div>
          <div className="stat-card"><strong>{summary.items.products}</strong><span>Products</span></div>
          <div className="stat-card"><strong>{summary.items.drugs}</strong><span>Drugs</span></div>
          <div className="stat-card"><strong>{summary.items.equipment}</strong><span>Equipment types</span></div>
          <div className={`stat-card ${summary.low_stock_products ? "stat-warn" : ""}`}>
            <strong>{summary.low_stock_products}</strong><span>Low-stock products</span>
          </div>
          <div className={`stat-card ${summary.expiring_batches_30d ? "stat-warn" : ""}`}>
            <strong>{summary.expiring_batches_30d}</strong><span>Drug batches expiring ≤30d</span>
          </div>
        </div>
      )}

      <div className="card section">
        <div className="section-head">
          <div>
            <h2>Inventory</h2>
            <p className="section-help">Products, drugs, and equipment for {"your hospital"}. Select an item to see batches, assets, and movements.</p>
          </div>
          {canWrite && (
            <button className="button" type="button" onClick={() => setShowForm((value) => !value)}>
              {showForm ? "Close form" : "Add item"}
            </button>
          )}
        </div>
        {showForm && canWrite && (
          <ItemForm onDone={async () => { setShowForm(false); await load() }} runAction={runAction} />
        )}
        <div className="filter-row">
          <div className="kind-tabs" role="tablist">
            {(["all", "product", "drug", "equipment"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={kind === value}
                className={kind === value ? "kind-tab active" : "kind-tab"}
                onClick={() => setKind(value)}
              >
                {value === "all" ? "All" : kindLabels[value]}
              </button>
            ))}
          </div>
          <input
            className="search-input"
            type="search"
            placeholder="Search name, SKU, or category…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {items === null ? (
          <div className="empty">Loading inventory…</div>
        ) : items.length === 0 ? (
          <div className="empty">No stock items yet{canWrite ? " — add your first item above." : "."}</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Kind</th>
                  <th>Category</th>
                  <th className="num">On hand</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className={selected?.item.id === item.id ? "row-selected" : ""}
                    onClick={() => void openDetail(item)}
                  >
                    <td>
                      <p className="cell-title">{item.name}</p>
                      <p className="cell-sub">{item.sku ? `SKU ${item.sku}` : item.id.slice(0, 8)}</p>
                    </td>
                    <td>{kindLabels[item.kind]}</td>
                    <td>{item.category ?? "—"}</td>
                    <td className="num">
                      <span className="quantity-cell">
                        <span>
                          {item.kind === "equipment"
                            ? `${item.on_hand} in service · ${item.total_units} units`
                            : `${fmtQty(item.on_hand)}${item.unit ? ` ${item.unit}` : ""}`}
                          {isLow(item) && <span className="badge badge-warn"> low</span>}
                        </span>
                        {canWrite && item.kind === "product" && (
                          <span className="quick-adjust" aria-label={`Quick adjustment for ${item.name}`}>
                            <button
                              type="button"
                              className="quick-button"
                              disabled={busyItemId === item.id || item.on_hand <= 0}
                              onClick={(event) => { event.stopPropagation(); void quickAdjust(item, -1) }}
                              aria-label={`Decrease ${item.name} by one`}
                              title="Decrease by 1"
                            >−</button>
                            <button
                              type="button"
                              className="quick-button"
                              disabled={busyItemId === item.id}
                              onClick={(event) => { event.stopPropagation(); void quickAdjust(item, 1) }}
                              aria-label={`Increase ${item.name} by one`}
                              title="Increase by 1"
                            >+</button>
                          </span>
                        )}
                      </span>
                    </td>
                    <td>{item.is_active ? "Active" : "Inactive"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <ItemDetailPanel
          detail={selected}
          today={today}
          canWrite={canWrite}
          action={action}
          setAction={setAction}
          runAction={runAction}
          onChanged={async () => { await refreshDetail(); await load() }}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  )
}

function ItemForm({ onDone, runAction }: { onDone: () => Promise<void>; runAction: InventoryProps["runAction"] }) {
  const [kind, setKind] = useState<ItemKind>("product")
  const [name, setName] = useState("")
  const [sku, setSku] = useState("")
  const [category, setCategory] = useState("")
  const [unit, setUnit] = useState("")
  const [reorderLevel, setReorderLevel] = useState("")

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    const ok = await runAction(
      () => stockApi.createItem({
        kind,
        name: name.trim(),
        sku: sku.trim() || undefined,
        category: category.trim() || undefined,
        unit: unit.trim() || undefined,
        reorder_level: reorderLevel ? Number(reorderLevel) : undefined,
      }),
      "Item added to inventory.",
    )
    if (ok) {
      setName(""); setSku(""); setCategory(""); setUnit(""); setReorderLevel("")
      await onDone()
    }
  }

  return (
    <form className="inline-form" onSubmit={(event) => void submit(event)}>
      <select value={kind} onChange={(e) => setKind(e.target.value as ItemKind)} aria-label="Item kind">
        <option value="product">Product</option>
        <option value="drug">Drug</option>
        <option value="equipment">Equipment</option>
      </select>
      <input placeholder="Item name *" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      <input placeholder="SKU" value={sku} onChange={(e) => setSku(e.target.value)} maxLength={80} />
      <input placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={120} />
      <input placeholder="Unit (e.g. box, vial)" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={40} />
      <input placeholder="Reorder level" type="number" min="0" step="any" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} />
      <button className="button" type="submit" disabled={!name.trim()}>Add</button>
    </form>
  )
}

function EditItemForm({ item, runAction, onDone, onCancel }: {
  item: StockItem
  runAction: InventoryProps["runAction"]
  onDone: () => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(item.name)
  const [sku, setSku] = useState(item.sku ?? "")
  const [category, setCategory] = useState(item.category ?? "")
  const [unit, setUnit] = useState(item.unit ?? "")
  const [reorderLevel, setReorderLevel] = useState(item.reorder_level !== null ? String(item.reorder_level) : "")
  const [notes, setNotes] = useState(item.notes ?? "")
  const [isActive, setIsActive] = useState(item.is_active)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    const ok = await runAction(
      () => stockApi.updateItem(item.id, {
        name: name.trim(),
        sku: sku.trim() || null,
        category: category.trim() || null,
        unit: unit.trim() || null,
        reorder_level: reorderLevel ? Number(reorderLevel) : null,
        notes: notes.trim() || null,
        is_active: isActive,
      }),
      "Item updated.",
    )
    if (ok) await onDone()
  }

  return (
    <form className="inline-form" onSubmit={(event) => void submit(event)}>
      <input placeholder="Item name *" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      <input placeholder="SKU" value={sku} onChange={(e) => setSku(e.target.value)} maxLength={80} />
      <input placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={120} />
      <input placeholder="Unit (e.g. box, vial)" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={40} />
      <input placeholder="Reorder level" type="number" min="0" step="any" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} />
      <input placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
      <label className="checklist">
        <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
        Active
      </label>
      <button className="button small" type="submit" disabled={!name.trim()}>Save</button>
      <button className="button small secondary" type="button" onClick={onCancel}>Cancel</button>
    </form>
  )
}

function ItemDetailPanel({ detail, today, canWrite, action, setAction, runAction, onChanged, onClose }: {
  detail: ItemDetail
  today: string
  canWrite: boolean
  action: "receive" | "issue" | "adjust" | "edit" | null
  setAction: (value: "receive" | "issue" | "adjust" | "edit" | null) => void
  runAction: InventoryProps["runAction"]
  onChanged: () => Promise<void>
  onClose: () => void
}) {
  const alert = useAlert()
  const { item, batches, assets, movements } = detail
  const [quantity, setQuantity] = useState("")
  const [batchNumber, setBatchNumber] = useState("")
  const [expiryDate, setExpiryDate] = useState("")
  const [unitCost, setUnitCost] = useState("")
  const [batchId, setBatchId] = useState("")
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const [serialNumber, setSerialNumber] = useState("")
  const [location, setLocation] = useState("")

  const reset = () => { setQuantity(""); setBatchNumber(""); setExpiryDate(""); setUnitCost(""); setBatchId(""); setReason(""); setNote(""); setSerialNumber(""); setLocation("") }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const qty = Number(quantity)
    try {
      let ok = false
      if (action === "receive") {
        ok = await runAction(
          () => stockApi.receive(item.id, {
            quantity: qty,
            batch_number: item.kind === "drug" ? batchNumber.trim() || undefined : undefined,
            expiry_date: expiryDate || undefined,
            unit_cost: unitCost ? Number(unitCost) : undefined,
            note: note.trim() || undefined,
          }),
          "Stock received.",
        )
      } else if (action === "issue") {
        ok = await runAction(
          () => stockApi.issue(item.id, { quantity: qty, batch_id: batchId || undefined, note: note.trim() || undefined }),
          "Stock issued.",
        )
      } else if (action === "adjust") {
        ok = await runAction(
          () => stockApi.adjust(item.id, {
            quantity: qty,
            reason: reason.trim(),
            batch_id: batchId || undefined,
            note: note.trim() || undefined,
          }),
          "Stock adjusted.",
        )
      }
      if (ok) { reset(); setAction(null); await onChanged() }
    } catch (error) {
      alert.error(errorMessage(error))
    }
  }

  const registerAsset = async (event: FormEvent) => {
    event.preventDefault()
    const ok = await runAction(
      () => stockApi.registerAsset({
        item_id: item.id,
        serial_number: serialNumber.trim() || undefined,
        location: location.trim() || undefined,
      }),
      "Equipment asset registered.",
    )
    if (ok) { setSerialNumber(""); setLocation(""); await onChanged() }
  }

  return (
    <div className="card section">
      <div className="section-head">
        <div>
          <h2>{item.name}</h2>
          <p className="section-help">
            {kindLabels[item.kind]}{item.sku ? ` · SKU ${item.sku}` : ""}{item.category ? ` · ${item.category}` : ""}
            {item.unit ? ` · unit: ${item.unit}` : ""}
            {item.reorder_level !== null ? ` · reorder at ${fmtQty(item.reorder_level)}` : ""}
          </p>
        </div>
        <button className="button secondary" type="button" onClick={onClose}>Close</button>
      </div>

      {canWrite && (
        <div className="action-row">
          {item.kind !== "equipment" && (
            <>
              {item.kind === "drug" ? (
                <>
                  <button
                    className="button small secondary"
                    type="button"
                    disabled={item.on_hand <= 0}
                    onClick={() => {
                      const ok = runAction(
                        () => stockApi.issue(item.id, { quantity: 1, note: "Quick stock decrease" }),
                        "One unit removed.",
                      )
                      void ok.then((success) => { if (success) void onChanged() })
                    }}
                  >−1 unit</button>
                  <button
                    className="button small"
                    type="button"
                    onClick={() => { setAction(action === "receive" ? null : "receive"); setQuantity("1") }}
                  >+1 unit</button>
                </>
              ) : (
                <>
                  <button
                    className="button small secondary"
                    type="button"
                    disabled={item.on_hand <= 0}
                    onClick={() => {
                      const ok = runAction(
                        () => stockApi.adjust(item.id, { quantity: -1, reason: "Quick stock decrease" }),
                        "One unit removed.",
                      )
                      void ok.then((success) => { if (success) void onChanged() })
                    }}
                  >−1 unit</button>
                  <button
                    className="button small"
                    type="button"
                    onClick={() => {
                      const ok = runAction(
                        () => stockApi.adjust(item.id, { quantity: 1, reason: "Quick stock increase" }),
                        "One unit added.",
                      )
                      void ok.then((success) => { if (success) void onChanged() })
                    }}
                  >+1 unit</button>
                </>
              )}
              <button className="button small" type="button" onClick={() => { setAction(action === "receive" ? null : "receive"); reset() }}>Receive</button>
              <button className="button small secondary" type="button" onClick={() => { setAction(action === "issue" ? null : "issue"); reset() }}>Issue / use</button>
              <button className="button small secondary" type="button" onClick={() => { setAction(action === "adjust" ? null : "adjust"); reset() }}>Adjust / write-off</button>
            </>
          )}
          <button className="button small secondary" type="button" onClick={() => { setAction(action === "edit" ? null : "edit"); reset() }}>Edit item</button>
        </div>
      )}
      {canWrite && item.kind === "equipment" && (
        <form className="inline-form" onSubmit={(event) => void registerAsset(event)}>
          <input placeholder="Serial number" value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} maxLength={120} />
          <input placeholder="Location" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} />
          <button className="button small" type="submit">Register asset</button>
        </form>
      )}

      {action === "edit" && canWrite && (
        <EditItemForm
          item={item}
          runAction={runAction}
          onDone={async () => { setAction(null); await onChanged() }}
          onCancel={() => setAction(null)}
        />
      )}

      {action && action !== "edit" && item.kind !== "equipment" && (
        <form className="inline-form" onSubmit={(event) => void submit(event)}>
          <input placeholder={action === "adjust" ? "Delta (+/-) *" : "Quantity *"} type="number" step="any" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          {item.kind === "drug" && action === "receive" && (
            <>
              <input placeholder="Batch number *" required value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} maxLength={120} />
              <input type="date" aria-label="Expiry date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
              <input placeholder="Unit cost" type="number" min="0" step="any" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
            </>
          )}
          {item.kind === "drug" && action !== "receive" && batches.length > 0 && (
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)} aria-label="Batch">
              <option value="">{action === "issue" ? "First-expiry-first-out (default)" : "Select batch *"}</option>
              {batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.batch_number} · {fmtQty(batch.quantity_on_hand)} left{batch.expiry_date ? ` · exp ${fmtDate(batch.expiry_date)}` : ""}
                </option>
              ))}
            </select>
          )}
          {action === "adjust" && (
            <input placeholder="Reason *" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          )}
          <input placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          <button className="button small" type="submit">
            {action === "receive" ? "Receive" : action === "issue" ? "Issue" : "Apply"}
          </button>
        </form>
      )}

      {item.kind === "drug" && batches.length > 0 && (
        <div className="subsection">
          <h3>Batches</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Batch</th><th>Expiry</th><th className="num">On hand</th><th className="num">Unit cost</th></tr></thead>
              <tbody>
                {batches.map((batch) => <BatchRow key={batch.id} batch={batch} today={today} />)}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {item.kind === "equipment" && assets.length > 0 && (
        <div className="subsection">
          <h3>Assets</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Serial</th><th>Status</th><th>Location</th><th>Next maintenance</th></tr></thead>
              <tbody>
                {assets.map((asset) => (
                  <tr key={asset.id}>
                    <td>{asset.serial_number ?? "—"}</td>
                    <td><span className={`badge badge-${asset.status === "in_service" ? "ok" : asset.status === "maintenance" ? "warn" : "muted"}`}>{asset.status.replace("_", " ")}</span></td>
                    <td>{asset.location ?? "—"}</td>
                    <td>{fmtDate(asset.next_maintenance_due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="subsection">
        <h3>Recent movements</h3>
        {movements.length === 0 ? (
          <p className="empty">No movements recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>When</th><th>Type</th><th className="num">Qty</th><th>Batch / asset</th><th>By</th><th>Note</th></tr></thead>
              <tbody>
                {movements.map((movement) => <MovementRow key={movement.id} movement={movement} />)}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

function BatchRow({ batch, today }: { batch: ItemDetail["batches"][number]; today: string }) {
  const expiry = fmtDate(batch.expiry_date)
  const expired = Boolean(batch.expiry_date && today && batch.expiry_date < today)
  return (
    <tr>
      <td>{batch.batch_number}</td>
      <td>{expiry}{expired && <span className="badge badge-danger"> expired</span>}</td>
      <td className="num">{fmtQty(batch.quantity_on_hand)}</td>
      <td className="num">{batch.unit_cost !== null ? fmtQty(batch.unit_cost) : "—"}</td>
    </tr>
  )
}

export function MovementRow({ movement, showItem = false }: { movement: StockMovement; showItem?: boolean }) {
  return (
    <tr>
      <td>{fmtDateTime(movement.created_at)}</td>
      {showItem && (
        <td>
          <p className="cell-title">{movement.item_name}</p>
          {movement.item_kind && <p className="cell-sub">{movement.item_kind}</p>}
        </td>
      )}
      <td><span className={`badge badge-${movement.movement_type === "receive" || movement.movement_type === "return" ? "ok" : movement.movement_type === "issue" ? "info" : "warn"}`}>{movement.movement_type.replace("_", " ")}</span></td>
      <td className={`num ${movement.quantity < 0 ? "qty-neg" : ""}`}>{movement.quantity > 0 ? `+${fmtQty(movement.quantity)}` : fmtQty(movement.quantity)}</td>
      <td>{movement.batch_number ?? movement.serial_number ?? "—"}</td>
      <td>{movement.actor_name ?? "—"}</td>
      <td>{movement.reason ?? movement.note ?? "—"}</td>
    </tr>
  )
}
