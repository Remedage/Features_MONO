import type { PatientImportEntry } from '../api/client.ts'

export type ParsedPatientFile = {
  patients: PatientImportEntry[]
  fhirBundle?: Record<string, unknown>
}

const MAX_PATIENTS_PER_IMPORT = 500

function readObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function readText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function pickValue(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = readText(record[key])
    if (value) return value
  }
  return ''
}

function normalizeRows(rows: unknown[]) {
  if (!rows.length) throw new Error('The file does not contain any patient records.')
  if (rows.length > MAX_PATIENTS_PER_IMPORT) {
    throw new Error(`Choose a file with ${MAX_PATIENTS_PER_IMPORT} or fewer patients.`)
  }

  const patients = rows.map((row, index) => {
    const record = readObject(row)
    if (!record) throw new Error(`Patient row ${index + 1} must be an object.`)
    const externalId = pickValue(record, ['external_id', 'externalId', 'source_id', 'sourceId', 'id'])
    const displayName = pickValue(record, ['display_name', 'displayName', 'name'])
    if (!externalId || !displayName) {
      throw new Error(`Patient row ${index + 1} needs an ID and a display name.`)
    }
    return { externalId, displayName }
  })

  if (new Set(patients.map((patient) => patient.externalId)).size !== patients.length) {
    throw new Error('Each patient must have a unique source ID in this file.')
  }
  return patients
}

function parseCsv(text: string) {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
      } else {
        field += character
      }
      continue
    }

    if (character === '"' && field.length === 0) quoted = true
    else if (character === ',') {
      row.push(field)
      field = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(field)
      if (row.some((cell) => cell.trim())) rows.push(row)
      row = []
      field = ''
    } else field += character
  }

  if (quoted) throw new Error('The CSV has an unclosed quoted field.')
  if (field.length || row.length) {
    row.push(field)
    if (row.some((cell) => cell.trim())) rows.push(row)
  }
  if (rows.length < 2) throw new Error('The CSV needs a header and at least one patient row.')

  const headers = rows[0].map((header) => header.trim().toLocaleLowerCase().replaceAll(' ', '_'))
  const externalColumn = headers.findIndex((header) => ['external_id', 'externalid', 'source_id', 'sourceid', 'id', 'patient_id'].includes(header))
  const nameColumn = headers.findIndex((header) => ['display_name', 'displayname', 'name', 'patient_name'].includes(header))
  if (externalColumn < 0 || nameColumn < 0) {
    throw new Error('The CSV must include ID and name columns, such as external_id and display_name.')
  }

  return normalizeRows(rows.slice(1).map((cells) => ({
    external_id: cells[externalColumn] ?? '',
    display_name: cells[nameColumn] ?? '',
  })))
}

function fhirPatientToImportItem(resource: Record<string, unknown>): PatientImportEntry {
  let externalId = ''
  if (Array.isArray(resource.identifier)) {
    for (const value of resource.identifier) {
      const identifier = readObject(value)
      const identifierValue = readText(identifier?.value)
      if (!identifierValue) continue
      const system = readText(identifier?.system)
      externalId = system ? `${system}|${identifierValue}` : identifierValue
      break
    }
  }
  if (!externalId) externalId = readText(resource.id)

  const names = Array.isArray(resource.name) ? resource.name.map(readObject).filter((name) => name !== null) : []
  names.sort((first, second) => Number(readText(first.use) !== 'usual') - Number(readText(second.use) !== 'usual'))
  let displayName = ''
  for (const name of names) {
    displayName = readText(name.text)
    if (!displayName) {
      const given = Array.isArray(name.given) ? name.given.map(readText).filter(Boolean) : []
      displayName = [...given, readText(name.family)].filter(Boolean).join(' ')
    }
    if (displayName) break
  }
  if (!externalId || !displayName) throw new Error('Every FHIR Patient needs a stable ID and a displayable name.')
  return { externalId, displayName }
}

function parseFhirBundle(bundle: Record<string, unknown>) {
  if (!Array.isArray(bundle.entry)) throw new Error('The FHIR Bundle does not contain entries.')
  const patients: PatientImportEntry[] = []
  for (const value of bundle.entry) {
    const entry = readObject(value)
    const resource = readObject(entry?.resource)
    if (resource?.resourceType === 'Patient') patients.push(fhirPatientToImportItem(resource))
  }
  if (!patients.length) throw new Error('The FHIR Bundle does not contain any Patient resources.')
  if (patients.length > MAX_PATIENTS_PER_IMPORT) {
    throw new Error(`Choose a FHIR Bundle with ${MAX_PATIENTS_PER_IMPORT} or fewer patients.`)
  }
  if (new Set(patients.map((patient) => patient.externalId)).size !== patients.length) {
    throw new Error('Each FHIR Patient must have a unique identifier in this Bundle.')
  }
  return patients
}

export function parsePatientImportFile(text: string, fileName: string): ParsedPatientFile {
  if (fileName.toLocaleLowerCase().endsWith('.csv')) return { patients: parseCsv(text) }

  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new Error('The JSON file could not be read.')
  }

  const record = readObject(parsed)
  if (record?.resourceType === 'Bundle') {
    return { patients: parseFhirBundle(record), fhirBundle: record }
  }
  const rows = Array.isArray(parsed) ? parsed : Array.isArray(record?.patients) ? record.patients : null
  if (!rows) throw new Error('JSON must be a patient array or an object with a patients array.')
  return { patients: normalizeRows(rows) }
}

export function isValidSourceId(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(value.trim())
}
