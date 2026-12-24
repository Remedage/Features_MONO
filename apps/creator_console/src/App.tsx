import { useCallback, useEffect, useState } from "react"
import { ConsoleFrame, type ConsoleContext } from "../../../packages/ui-kit/src/console/console-frame"
import { HospitalDirectory } from "../../../packages/ui-kit/src/console/hospitals"
import { StaffDirectory } from "../../../packages/ui-kit/src/console/staff"
import type { AnyConsoleApi } from "../../../packages/ui-kit/src/console/api"
import type { Hospital, Invitation, PlatformUser } from "../../../packages/ui-kit/src/console/types"

const API_BASE = (import.meta.env.VITE_PLATFORM_API_URL ?? "").replace(/\/+$/, "")

const loginLinks = [
  { label: "Hospital administrator? Open the hospital console", href: import.meta.env.VITE_HOSPITAL_CONSOLE_URL as string | undefined },
  { label: "Hospital staff? Open the staff portal", href: import.meta.env.VITE_STAFF_PORTAL_URL as string | undefined },
].filter((link): link is { label: string; href: string } => Boolean(link.href))

interface AdminData {
  hospitals: Hospital[]
  users: PlatformUser[]
  invitations: Invitation[]
}

function useAdminData(api: AnyConsoleApi) {
  const [data, setData] = useState<AdminData | null>(null)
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

function ConsoleSections({ ctx }: { ctx: ConsoleContext }) {
  const { data, reload } = useAdminData(ctx.api)

  if (!data) {
    return <section className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">Loading administration data…</section>
  }

  return (
    <>
      <HospitalDirectory ctx={ctx} hospitals={data.hospitals} users={data.users} onChanged={reload} />
      <StaffDirectory
        ctx={ctx}
        hospitals={data.hospitals}
        users={data.users}
        invitations={[]}
        mode="lookup"
        onChanged={reload}
      />
    </>
  )
}

export function App() {
  return (
    <ConsoleFrame apiBaseUrl={API_BASE} eyebrow="Creator console" title="Platform management" showStaffPortalLink={false} requireSuperadmin loginLinks={loginLinks}>
      {(ctx) => <ConsoleSections ctx={ctx} />}
    </ConsoleFrame>
  )
}
