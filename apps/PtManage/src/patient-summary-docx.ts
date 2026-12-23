import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx"
import type { Patient, PatientDocument, Treatment } from "@/api"

function field(label: string, value: string | null | undefined) {
  return new Paragraph({
    children: [
      new TextRun({ text: `${label}: `, bold: true }),
      new TextRun(value?.trim() || "Not recorded"),
    ],
    spacing: { after: 100 },
  })
}

function readableDate(value: string) {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return dateOnly ? `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}` : value
}

/** Builds and downloads a Word copy locally from the authenticated summary response. */
export async function downloadPatientSummaryDocx(
  patient: Patient,
  treatments: Treatment[],
  documents: PatientDocument[],
  generatedAt: string,
) {
  const patientName = `${patient.first_name} ${patient.last_name}`.trim()
  const children = [
    new Paragraph({ text: "Patient treatment summary", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: `Generated: ${new Date(generatedAt).toLocaleString()}` }),
    new Paragraph({ text: "Patient details", heading: HeadingLevel.HEADING_1 }),
    field("Patient", patientName),
    field("Date of birth", patient.date_of_birth ? readableDate(patient.date_of_birth) : null),
    field("Phone", patient.phone),
    field("Email", patient.email),
    field("Address", patient.address),
    field("Emergency contact", patient.emergency_contact),
    field("Reason for visit", patient.reason_for_visit),
    field("Medical history", patient.medical_history),
    field("Allergies", patient.allergies),
    field("Workflow stage", patient.workflow_stage.replaceAll("_", " ")),
    field("Reception notes", patient.reception_notes),
    field("Assessment notes", patient.assessment_notes),
    field("Treatment plan", patient.treatment_plan),
    field("Follow-up notes", patient.follow_up_notes),
    field("Completion notes", patient.completion_notes),
    new Paragraph({ text: "Treatment history", heading: HeadingLevel.HEADING_1 }),
  ]

  if (treatments.length === 0) {
    children.push(new Paragraph({ text: "No treatment records yet." }))
  } else {
    for (const [index, treatment] of treatments.entries()) {
      children.push(
        new Paragraph({
          text: `${readableDate(treatment.treatment_date)} · ${treatment.diagnosis}`,
          heading: HeadingLevel.HEADING_2,
        }),
        field("Procedures", treatment.procedures),
        field("Treatment plan", treatment.treatment_plan),
        field("Medications", treatment.medications),
        field("Response", treatment.response),
        field("Notes", treatment.notes),
      )
      if (index < treatments.length - 1) children.push(new Paragraph({ text: "" }))
    }
  }

  children.push(new Paragraph({ text: "Saved documents", heading: HeadingLevel.HEADING_1 }))
  if (documents.length === 0) {
    children.push(new Paragraph({ text: "No patient documents saved." }))
  } else {
    for (const document of documents) {
      const snapshot = document.content_snapshot as { workflow?: { title?: string } } | undefined
      children.push(
        new Paragraph({
          text: `${snapshot?.workflow?.title || "Patient document"} · v${document.version} · ${document.status}`,
          heading: HeadingLevel.HEADING_2,
        }),
        field("MedDocs flow", `v${document.meddocs_flow_version}`),
        field("Last updated", new Date(document.updated_at).toLocaleString()),
      )
    }
  }

  const document = new Document({ sections: [{ children }] })
  const blob = await Packer.toBlob(document)
  const safeId = patient.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || "record"
  const objectUrl = URL.createObjectURL(blob)
  const link = window.document.createElement("a")
  link.href = objectUrl
  link.download = `patient-treatment-summary-${safeId}.docx`
  window.document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
}
