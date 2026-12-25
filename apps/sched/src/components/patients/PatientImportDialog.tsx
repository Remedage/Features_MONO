import { useState } from 'react'
import { useAlert } from '../../../../../packages/ui-kit/src/components/alert-toast'
import { api, type PatientImportSummary } from '../../api/client.ts'

type PatientImportDialogProps = {
  onClose: () => void
  onImported: (summary: PatientImportSummary) => void
}

export function PatientImportDialog({ onClose, onImported }: PatientImportDialogProps) {
  const alert = useAlert()
  const [isSyncing, setIsSyncing] = useState(false)

  async function syncPatients() {
    setIsSyncing(true)
    try {
      onImported(await api.syncPtManagePatients())
      alert.success('Patient references synced.')
    } catch (syncError) {
      alert.error(syncError instanceof Error ? syncError.message : 'PtManage patients could not be synchronized.')
    } finally {
      setIsSyncing(false)
    }
  }

  return (
    <div className="patient-import-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="patient-import-dialog" role="dialog" aria-modal="true" aria-labelledby="patient-import-title">
        <div className="patient-import-heading">
          <div><span className="eyebrow">PATIENT CONNECTOR</span><h2 id="patient-import-title">Sync from PtManage</h2></div>
          <button type="button" className="patient-import-close" aria-label="Close patient sync dialog" onClick={onClose}>×</button>
        </div>
        <p className="patient-import-intro">Refresh this hospital schedule with patient references from PtManage. Scheduler receives each stable patient ID and display name only.</p>
        <div className="patient-import-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={isSyncing}>Cancel</button>
          <button type="button" className="primary-button" onClick={syncPatients} disabled={isSyncing}>
            {isSyncing ? 'Syncing…' : 'Sync patient references'}
          </button>
        </div>
      </section>
    </div>
  )
}
