import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { api, type PatientImportSummary } from '../../api/client.ts'
import { isValidSourceId, parsePatientImportFile, type ParsedPatientFile } from '../../lib/patient-import.ts'

type PatientImportDialogProps = {
  onClose: () => void
  onImported: (summary: PatientImportSummary) => void
}

export function PatientImportDialog({ onClose, onImported }: PatientImportDialogProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [sourceId, setSourceId] = useState('local-project')
  const [selectedFileName, setSelectedFileName] = useState('')
  const [parsedFile, setParsedFile] = useState<ParsedPatientFile | null>(null)
  const [error, setError] = useState('')
  const [isImporting, setIsImporting] = useState(false)

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    setParsedFile(null)
    setSelectedFileName(file?.name ?? '')
    setError('')
    if (!file) return
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file smaller than 5 MB.')
      setParsedFile(parsePatientImportFile(await file.text(), file.name))
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'The patient file could not be read.')
    }
  }

  async function importFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!parsedFile) return
    if (!isValidSourceId(sourceId)) {
      setError('Use a source ID with letters, numbers, dots, underscores, colons, or hyphens.')
      return
    }

    setIsImporting(true)
    setError('')
    try {
      const result = parsedFile.fhirBundle
        ? await api.importFhirPatients(sourceId.trim(), parsedFile.fhirBundle)
        : await api.importPatients(sourceId.trim(), parsedFile.patients)
      onImported(result)
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'The patients could not be imported.')
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <div className="patient-import-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="patient-import-dialog" role="dialog" aria-modal="true" aria-labelledby="patient-import-title">
        <div className="patient-import-heading">
          <div><span className="eyebrow">PATIENT CONNECTORS</span><h2 id="patient-import-title">Import patients</h2></div>
          <button type="button" className="patient-import-close" aria-label="Close import dialog" onClick={onClose}>×</button>
        </div>
        <p className="patient-import-intro">Load a CSV or JSON export from another system. Imports are tied to a stable source ID so you can safely run the same file again.</p>
        <form onSubmit={importFile}>
          <label className="patient-import-field">
            <span>Source ID</span>
            <input value={sourceId} maxLength={80} onChange={(event) => setSourceId(event.target.value)} placeholder="for example, local-ehr" />
            <small>Keep the same ID for repeat imports from this source.</small>
          </label>
          <label className="patient-import-field">
            <span>Patient file</span>
            <input ref={fileInput} type="file" accept=".csv,.json,text/csv,application/json" onChange={selectFile} />
            <small>CSV columns: <code>external_id</code>, <code>display_name</code>. JSON also accepts FHIR R4 Bundles.</small>
          </label>
          {selectedFileName && <div className="patient-import-file">{selectedFileName}</div>}
          {parsedFile && (
            <div className="patient-import-preview">
              <strong>{parsedFile.patients.length} patients ready to import</strong>
              <span>{parsedFile.patients.slice(0, 5).map((patient) => patient.displayName).join(', ')}{parsedFile.patients.length > 5 ? ', …' : ''}</span>
            </div>
          )}
          {error && <div className="form-error patient-import-error" role="alert">{error}</div>}
          <div className="patient-import-actions">
            <button type="button" className="secondary-button" onClick={onClose} disabled={isImporting}>Cancel</button>
            <button type="submit" className="primary-button" disabled={!parsedFile || isImporting}>
              {isImporting ? 'Importing…' : 'Import patients'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
