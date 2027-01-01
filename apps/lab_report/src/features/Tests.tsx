import { useCallback, useEffect, useState, type FormEvent } from "react"
import { labApi } from "../api/lab"
import type { LabTest } from "../types"

interface TestsProps {
  canWrite: boolean
  refreshKey: number
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
}

export function Tests({ canWrite, refreshKey, runAction }: TestsProps) {
  const [tests, setTests] = useState<LabTest[] | null>(null)
  const [search, setSearch] = useState("")
  const [showInactive, setShowInactive] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<LabTest | null>(null)

  const load = useCallback(async () => {
    try {
      setTests(await labApi.tests({ q: search || undefined, include_inactive: showInactive }))
    } catch {
      setTests([])
    }
  }, [search, showInactive])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const data = await labApi.tests({ q: search || undefined, include_inactive: showInactive })
        if (active) setTests(data)
      } catch {
        if (active) setTests([])
      }
    })()
    return () => { active = false }
  }, [search, showInactive, refreshKey])

  return (
    <section>
      <div className="card section">
        <div className="section-head">
          <div>
            <h2>Test catalog</h2>
            <p className="section-help">Laboratory tests available for ordering. Reference ranges flag abnormal numeric results automatically.</p>
          </div>
          {canWrite && (
            <button className="button" type="button" onClick={() => { setShowForm((value) => !value); setEditing(null) }}>
              {showForm ? "Close form" : "Add test"}
            </button>
          )}
        </div>
        {showForm && canWrite && !editing && (
          <TestForm onDone={async () => { setShowForm(false); await load() }} runAction={runAction} />
        )}
        <div className="filter-row">
          <input
            className="search-input"
            type="search"
            placeholder="Search name, code, or category…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <label className="checklist">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            Show inactive
          </label>
        </div>
        {tests === null ? (
          <div className="empty">Loading tests…</div>
        ) : tests.length === 0 ? (
          <div className="empty">No tests found{canWrite ? " — add your first test above." : "."}</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Test</th>
                  <th>Code</th>
                  <th>Category</th>
                  <th>Unit</th>
                  <th>Reference range</th>
                  <th>Status</th>
                  {canWrite && <th></th>}
                </tr>
              </thead>
              <tbody>
                {tests.map((test) => (
                  <tr key={test.id}>
                    <td>
                      <p className="cell-title">{test.name}</p>
                      {test.notes && <p className="cell-sub">{test.notes}</p>}
                    </td>
                    <td>{test.code}</td>
                    <td>{test.category ?? "—"}</td>
                    <td>{test.unit ?? "—"}</td>
                    <td>
                      {test.reference_low !== null || test.reference_high !== null
                        ? `${test.reference_low ?? "…"} – ${test.reference_high ?? "…"}`
                        : "—"}
                    </td>
                    <td>{test.is_active ? <span className="badge badge-ok">Active</span> : <span className="badge badge-muted">Inactive</span>}</td>
                    {canWrite && (
                      <td>
                        <button className="button small secondary" type="button" onClick={() => { setEditing(test); setShowForm(true) }}>
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editing && canWrite && (
          <TestForm
            test={editing}
            onDone={async () => { setEditing(null); setShowForm(false); await load() }}
            runAction={runAction}
          />
        )}
      </div>
    </section>
  )
}

function TestForm({ test, onDone, runAction }: {
  test?: LabTest
  onDone: () => Promise<void>
  runAction: TestsProps["runAction"]
}) {
  const [code, setCode] = useState(test?.code ?? "")
  const [name, setName] = useState(test?.name ?? "")
  const [category, setCategory] = useState(test?.category ?? "")
  const [unit, setUnit] = useState(test?.unit ?? "")
  const [referenceLow, setReferenceLow] = useState(test?.reference_low !== null && test?.reference_low !== undefined ? String(test.reference_low) : "")
  const [referenceHigh, setReferenceHigh] = useState(test?.reference_high !== null && test?.reference_high !== undefined ? String(test.reference_high) : "")
  const [notes, setNotes] = useState(test?.notes ?? "")
  const [isActive, setIsActive] = useState(test?.is_active ?? true)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!code.trim() || !name.trim()) return
    const payload = {
      code: code.trim(),
      name: name.trim(),
      category: category.trim() || null,
      unit: unit.trim() || null,
      reference_low: referenceLow ? Number(referenceLow) : null,
      reference_high: referenceHigh ? Number(referenceHigh) : null,
      notes: notes.trim() || null,
      is_active: isActive,
    }
    const ok = await runAction(
      () => test ? labApi.updateTest(test.id, payload) : labApi.createTest(payload),
      test ? "Test updated." : "Test added to the catalog.",
    )
    if (ok) await onDone()
  }

  return (
    <form className="inline-form" onSubmit={(event) => void submit(event)}>
      <input placeholder="Test name *" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
      <input placeholder="Code *" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={40} />
      <input placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={120} />
      <input placeholder="Unit (e.g. g/dL, U/L)" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={40} />
      <input placeholder="Reference low" type="number" step="any" value={referenceLow} onChange={(e) => setReferenceLow(e.target.value)} />
      <input placeholder="Reference high" type="number" step="any" value={referenceHigh} onChange={(e) => setReferenceHigh(e.target.value)} />
      <input placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
      <label className="checklist">
        <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
        Active
      </label>
      <button className="button small" type="submit" disabled={!code.trim() || !name.trim()}>
        {test ? "Save" : "Add"}
      </button>
    </form>
  )
}
