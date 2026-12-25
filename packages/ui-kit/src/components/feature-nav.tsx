import { useEffect, useState } from "react"

export type FeatureServiceCode = "meddocs" | "ptmanage" | "scheduler" | "stock"

const SERVICE_LABELS: Record<FeatureServiceCode, string> = {
  meddocs: "MedDocs",
  ptmanage: "PtManage",
  scheduler: "Scheduler",
  stock: "StockManager",
}

type SessionNav = {
  portal_url?: string | null
  user?: { global_role?: string }
  active_hospital?: {
    services?: { service_code: string; is_enabled: boolean }[]
  } | null
  services?: Partial<Record<FeatureServiceCode, string>>
}

type NavLink = { code: FeatureServiceCode; label: string; url: string }

/**
 * Slim cross-feature banner shown at the top of each feature app. Loads the
 * platform session once, links back to the portal dashboard, and lists the
 * services enabled for the active hospital (all services for superadmins).
 */
export function FeatureNav({
  platformApiUrl,
  current,
}: {
  platformApiUrl: string
  current?: FeatureServiceCode
}) {
  const [nav, setNav] = useState<{ portal: string; services: NavLink[] } | null>(null)

  useEffect(() => {
    let active = true
    fetch(`${platformApiUrl}/api/session`, { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((session: SessionNav | null) => {
        if (!active || !session) return
        const portal = (session.portal_url || platformApiUrl).replace(/\/+$/, "")
        const granted = new Set(
          (session.active_hospital?.services ?? [])
            .filter((grant) => grant.is_enabled)
            .map((grant) => grant.service_code),
        )
        const isSuperadmin = session.user?.global_role === "platform_superadmin"
        const services = (Object.keys(SERVICE_LABELS) as FeatureServiceCode[])
          .map((code) => ({ code, label: SERVICE_LABELS[code], url: session.services?.[code] }))
          .filter((item): item is NavLink => Boolean(item.url) && (isSuperadmin || granted.has(item.code)))
        setNav({ portal, services })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [platformApiUrl])

  if (!nav) return null

  return (
    <nav
      aria-label="Feature navigation"
      className="flex flex-wrap items-center gap-5 border-b border-border bg-card px-4 py-2 text-sm sm:px-6"
    >
      <a href={nav.portal} className="font-bold tracking-tight text-primary">
        Remedage
      </a>
      <a
        href={nav.portal}
        className="font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        Dashboard
      </a>
      <span aria-hidden="true" className="text-border">|</span>
      {nav.services.map((service) => (
        <a
          key={service.code}
          href={service.url}
          aria-current={service.code === current ? "page" : undefined}
          className={
            service.code === current
              ? "font-semibold text-primary"
              : "font-medium text-muted-foreground transition-colors hover:text-foreground"
          }
        >
          {service.label}
        </a>
      ))}
    </nav>
  )
}
