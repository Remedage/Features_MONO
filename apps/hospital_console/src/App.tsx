import { useCallback, useEffect, useState } from "react"
import { ConsoleFrame, type ConsoleContext } from "../../../packages/ui-kit/src/console/console-frame"
import { createHospitalConsoleApi, type HospitalConsoleApi } from "../../../packages/ui-kit/src/console/api"
import { HospitalDirectory } from "../../../packages/ui-kit/src/console/hospitals"
import { StaffDirectory } from "../../../packages/ui-kit/src/console/staff"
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
  const { data, reload } = useConsoleData(ctx.api as HospitalConsoleApi)

  if (!data) {
    return <section className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">Loading console data…</section>
  }

  return (
    <>
      <HospitalDirectory
        ctx={ctx}
        hospitals={data.hospitals}
        onChanged={reload}
        allowCreate={false}
        showActivation={false}
      />
      <StaffDirectory
        ctx={ctx}
        hospitals={data.hospitals}
        users={data.users}
        invitations={data.invitations}
        mode="invite"
        onChanged={reload}
      />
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
