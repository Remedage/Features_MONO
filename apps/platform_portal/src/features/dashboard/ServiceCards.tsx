import type { PortalSession, ServiceCode } from "../../types/platform"

const serviceNames: Record<ServiceCode, string> = {
  meddocs: "MedDocs",
  ptmanage: "PtManage",
  scheduler: "Scheduler",
  stock: "StockManager",
  lab_report: "LabReport",
}

const serviceDescriptions: Record<ServiceCode, string> = {
  meddocs: "Create and reuse private documentation flows for your practice.",
  ptmanage: "Manage patient records and patient-specific documentation.",
  scheduler: "Manage appointments and workspace schedules.",
  stock: "Track products, drugs, and equipment stock levels and movements.",
  lab_report: "Manage the lab test catalog, orders, and results for your hospital.",
}

interface ServiceCardsProps {
  session: PortalSession
}

export function ServiceCards({ session }: ServiceCardsProps) {
  const hospital = session.hospitals.find((item) => item.id === session.active_hospital?.id)
  const enabledServices = hospital?.services.filter((service) => service.is_enabled) ?? []

  if (!hospital) {
    return <div className="empty">Choose a hospital to see its available services.</div>
  }
  if (enabledServices.length === 0) {
    return <div className="empty">No services are assigned to your account yet. Contact your hospital administrator.</div>
  }

  return (
    <div className="grid service-grid">
      {enabledServices.map((grant) => {
        const service = grant.service_code
        const url = session.services?.[service]
        if (!url) return null
        return (
          <a className="card service-card" href={url} key={service}>
            <div>
              <h2 className="service-name">{serviceNames[service] ?? service}</h2>
              <p className="service-description">{serviceDescriptions[service] ?? "Open this service."}</p>
            </div>
            <span className="service-role">{(grant.role_code ?? "Assigned").replaceAll("_", " ")} · Open service →</span>
          </a>
        )
      })}
    </div>
  )
}
