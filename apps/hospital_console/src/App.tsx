import { useCallback, useEffect, useState } from "react"
import { ConsoleFrame, type ConsoleContext } from "../../../packages/ui-kit/src/console/console-frame"
import { createHospitalConsoleApi, type HospitalConsoleApi } from "../../../packages/ui-kit/src/console/api"
import { SectionCard } from "../../../packages/ui-kit/src/console/console-frame"
import { serviceNames } from "../../../packages/ui-kit/src/console/constants"
import { StaffDirectory } from "../../../packages/ui-kit/src/console/staff"
import { EventManager, StaffTaskBoard } from "../../../packages/ui-kit/src/console/activity"
import type { Hospital, PlatformUser } from "../../../packages/ui-kit/src/console/types"

const API_BASE = (import.meta.env.VITE_PLATFORM_API_URL ?? "").replace(/\/+$/, "")

const loginLinks = [
  { label: "Hospital staff? Open the staff portal", href: import.meta.env.VITE_STAFF_PORTAL_URL as string | undefined },
].filter((link): link is { label: string; href: string } => Boolean(link.href))

interface ConsoleData {
  hospitals: Hospital[]
  users: PlatformUser[]
  invitations: { id: string; display_name: string; email: string; expires_at: string }[]
}

function useConsoleData(api: HospitalConsoleApi) {
  const [data, setData] = useState<ConsoleData | null>(null)
  const reload = useCallback(async () => {
    const [hospitals, users, invitations] = await Promise.all([
      api.getHospitals(),
      api.getUsers(),
      api.getInvitations(),
    ])
    setData({ hospitals, users, invitations })
  }, [api])
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await reload()
      } catch {
        if (active) setData({ hospitals: [], users: [], invitations: [] })
      }
    })()
    return () => { active = false }
  }, [reload])
  return { data, reload }
}

function HospitalSections({ ctx }: { ctx: ConsoleContext }) {
  const api = ctx.api as HospitalConsoleApi
  const { data, reload } = useConsoleData(api)

  if (!data) {
    return <section className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">Loading console data…</section>
  }

  const hospital = data.hospitals[0]
  const enabledServices = hospital?.services.filter((service) => service.is_enabled) ?? []

  return (
    <>
      <SectionCard title="Enabled services" help="Services are assigned by the platform team. Contact them to change feature availability.">
        {enabledServices.length === 0 ? (
          <p className="text-sm text-muted-foreground">No services are enabled for this hospital yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {enabledServices.map((service) => (
              <span key={service.service_code} className="rounded-lg border border-border bg-muted px-3 py-1.5 text-sm font-medium">
                {serviceNames[service.service_code]}
              </span>
            ))}
          </div>
        )}
      </SectionCard>
      <StaffDirectory
        ctx={ctx}
        hospitals={data.hospitals}
        users={data.users}
        invitations={data.invitations}
        mode="invite"
        onChanged={reload}
      />
      <StaffTaskBoard api={api} />
      <EventManager ctx={ctx} api={api} />
    </>
  )
}

export function App() {
  return (
    <ConsoleFrame
      apiBaseUrl={API_BASE}
      eyebrow="Hospital console"
      title="Hospital administration"
      requireHospitalAdmin
      createApi={(base) => createHospitalConsoleApi(base)}
      loginLinks={loginLinks}
    >
      {(ctx) => <HospitalSections ctx={ctx} />}
    </ConsoleFrame>
  )
}
