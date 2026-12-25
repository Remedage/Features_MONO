import { useCallback, useEffect, useState } from "react"
import { ConsoleFrame, type ConsoleContext } from "../../../packages/ui-kit/src/console/console-frame"
import { HospitalDirectory } from "../../../packages/ui-kit/src/console/hospitals"
import { StaffDirectory } from "../../../packages/ui-kit/src/console/staff"
import { AdminTaskFeed } from "../../../packages/ui-kit/src/console/activity"
import type { AnyConsoleApi, ConsoleApi } from "../../../packages/ui-kit/src/console/api"
import type { Hospital, Invitation, PlatformUser } from "../../../packages/ui-kit/src/console/types"

const API_BASE = (import.meta.env.VITE_PLATFORM_API_URL ?? "").replace(/\/+$/, "")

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
      <HospitalDirectory ctx={ctx} hospitals={data.hospitals} onChanged={reload} />
      <StaffDirectory
        ctx={ctx}
        hospitals={data.hospitals}
        users={data.users}
        invitations={[]}
        mode="lookup"
        onChanged={reload}
      />
      <AdminTaskFeed api={ctx.api as ConsoleApi} />
    </>
  )
}

export function App() {
  return (
    <ConsoleFrame apiBaseUrl={API_BASE} eyebrow="Creator console" title="Platform management" showStaffPortalLink={false} requireSuperadmin brandMark>
      {(ctx) => <ConsoleSections ctx={ctx} />}
    </ConsoleFrame>
  )
}
