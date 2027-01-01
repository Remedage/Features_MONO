import { useCallback, useEffect, useState } from "react"
import { useAlert } from "../../../../packages/ui-kit/src/components/alert-toast"
import { labApi, LabApiError } from "../api/lab"
import type { LabPatient } from "../types"

interface PatientsProps {
  canWrite: boolean
  refreshKey: number
}

export function Patients({ canWrite, refreshKey }: PatientsProps) {
  const alert = useAlert()
  const [patients, setPatients] = useState<LabPatient[] | null>(null)
  const [search, setSearch] = useState("")
  const [syncing, setSyncing] = useState(false)

  const load = useCallback(async () => {
    try {
      setPatients(await labApi.patients(search || undefined))
    } catch {
      setPatients([])
    }
  }, [search])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const data = await labApi.patients(search || undefined)
        if (active) setPatients(data)
      } catch {
        if (active) setPatients([])
      }
    })()
    return () => { active = false }
  }, [search, refreshKey])

  const sync = async () => {
    setSyncing(true)
    try {
      const result = await labApi.syncPatients()
      alert.success(`Patient sync complete — ${result.created} added, ${result.updated} updated, ${result.unchanged} unchanged.`)
      await load()
    } catch (error) {
      alert.error(error instanceof LabApiError ? error.message : "Patient sync failed. Try again.")
    } finally {
      setSyncing(false)
    }
  }

  return (
    <section>
      <div className="card section">
        <div className="section-head">
          <div>
            <h2>Patients</h2>
            <p className="section-help">
              Minimal patient references synced from PtManage — the canonical patient record stays in PtManage.
            </p>
          </div>
          {canWrite && (
            <button className="button" type="button" disabled={syncing} onClick={() => void sync()}>
              {syncing ? "Syncing…" : "Sync from PtManage"}
            </button>
          )}
        </div>
        <div className="filter-row">
          <input
            className="search-input"
            type="search"
            placeholder="Search patient name…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {patients === null ? (
          <div className="empty">Loading patients…</div>
        ) : patients.length === 0 ? (
          <div className="empty">
            {canWrite
              ? "No patients yet — sync from PtManage to pull the latest patient references."
              : "No patients synced yet."}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>PtManage ID</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {patients.map((patient) => (
                  <tr key={patient.id}>
                    <td>
                      <p className="cell-title">{patient.display_name}</p>
                    </td>
                    <td><code>{patient.ptmanage_patient_id ?? patient.id.slice(0, 8)}</code></td>
                    <td>{new Date(patient.created_at).toLocaleDateString(undefined, { dateStyle: "medium" })}</td>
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
