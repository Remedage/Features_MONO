import type {
  LabOrderDetail,
  LabOrderItem,
  ReportContent,
  ReportEntry,
  ReportTableContent,
  ReportTemplate,
  ReportTemplateField,
} from "../types"

export interface ReportContext {
  patientName: string
  patientReference: string
  orderDate: string
  reportDate: string
  resultedDate: string
  priority: string
  clinician: string
  clinicalNotes: string
  reportedBy: string
}

function isoDate(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : ""
}

/** Derives the order/patient values that pre-fill template fields in the composer. */
export function reportContext(detail: LabOrderDetail): ReportContext {
  const { order, items } = detail
  const latest = items
    .filter((item) => item.resulted_at)
    .sort((left, right) => (right.resulted_at ?? "").localeCompare(left.resulted_at ?? ""))[0]
  return {
    patientName: order.patient_display_name,
    patientReference: order.patient_id,
    orderDate: isoDate(order.created_at),
    reportDate: isoDate(new Date().toISOString()),
    resultedDate: isoDate(latest?.resulted_at ?? null),
    priority: order.priority,
    clinician: order.ordered_by_name ?? "",
    clinicalNotes: order.clinical_notes ?? "",
    reportedBy: latest?.resulted_by_name ?? order.ordered_by_name ?? "",
  }
}

function guessValue(field: ReportTemplateField, context: ReportContext): string {
  const label = `${field.key} ${field.title}`.toLowerCase()
  if (field.type === "date") {
    if (/report|result/.test(label)) return context.reportDate
    if (/request|order|collect/.test(label)) return context.orderDate
    return ""
  }
  if (field.type === "time" || field.type === "image" || /signature/.test(label)) return ""
  if (/reported|resulted|pathologist|authoriz|sign/.test(label)) return context.reportedBy
  if (/clinician|physician|doctor|requesting|provider/.test(label)) return context.clinician
  if (/priority|urgent|stat/.test(label)) return context.priority
  if (/clinical|notes|history|indication/.test(label)) return context.clinicalNotes
  if (/patient/.test(label)) {
    if (/reference|id|mrn|file|number|code/.test(label)) return context.patientReference
    return context.patientName
  }
  return ""
}

function isResultsTable(field: ReportTemplateField): boolean {
  return field.type === "table" && /result|test|analyte|panel|investigation/.test(`${field.key} ${field.title}`.toLowerCase())
}

function referenceRange(item: LabOrderItem): string {
  if (item.reference_low === null && item.reference_high === null) return ""
  return `${item.reference_low ?? "…"} – ${item.reference_high ?? "…"}`
}

function tableCellValue(columnHeader: string, item: LabOrderItem): string {
  const header = columnHeader.toLowerCase()
  if (/flag|abnormal/.test(header)) {
    if (item.is_abnormal === true) return "Abnormal"
    if (item.is_abnormal === false) return "Normal"
    return ""
  }
  if (/reference|range|normal/.test(header)) return referenceRange(item)
  if (/result|value|finding/.test(header)) return item.result_value ?? ""
  if (/unit/.test(header)) return item.test_unit ?? ""
  if (/status/.test(header)) return item.status
  if (/code/.test(header)) return item.test_code
  if (/note/.test(header)) return item.note ?? ""
  if (/date|time/.test(header)) return isoDate(item.resulted_at)
  if (/test|name|analyte|investigation/.test(header)) return item.test_name
  return ""
}

function tableContent(field: ReportTemplateField, detail: LabOrderDetail): ReportTableContent {
  const columns = field.columns.length > 0 ? [...field.columns] : ["Column 1"]
  const templateRows = field.row_labels.length
  const rows = isResultsTable(field)
    ? Math.max(templateRows, detail.items.length, 1)
    : Math.max(templateRows, 1)
  const rowLabels = Array.from({ length: rows }, (_, index) => field.row_labels[index] ?? "")
  const cells = Array.from({ length: rows }, (_, rowIndex) => {
    if (isResultsTable(field)) {
      const item = detail.items[rowIndex]
      return item ? columns.map((column) => tableCellValue(column, item)) : columns.map(() => "")
    }
    return columns.map(() => "")
  })
  return { columns, row_labels: rowLabels, cells }
}

/** Builds the initial report content snapshot, pre-filling fields from the lab order. */
export function buildReportContent(template: ReportTemplate, detail: LabOrderDetail): ReportContent {
  const context = reportContext(detail)
  return {
    sections: [...template.sections]
      .sort((left, right) => left.position - right.position)
      .map((section) => ({
        key: section.key,
        title: section.title,
        position: section.position,
        entries: [...section.fields]
          .sort((left, right) => left.position - right.position)
          .map((field) => {
            const entry: ReportEntry = {
              key: field.key,
              title: field.title,
              type: field.type,
              position: field.position,
            }
            if (field.type === "table") {
              entry.table = tableContent(field, detail)
            } else {
              entry.value = guessValue(field, context)
            }
            return entry
          }),
      })),
  }
}
