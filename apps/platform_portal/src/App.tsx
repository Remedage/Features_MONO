import { useCallback, useEffect, useState } from "react"
import { platformApi, PlatformApiError } from "./api/platform"
import { PortalShell } from "./components/PortalShell"
import { StatusMessage } from "./components/StatusMessage"
import { HospitalSetupSection } from "./features/admin/HospitalSetupSection"
import { InvitationsSection } from "./features/admin/InvitationsSection"
import { ServiceRolesSection } from "./features/admin/ServiceRolesSection"
import { DashboardHeader } from "./features/dashboard/DashboardHeader"
import { ServiceCards } from "./features/dashboard/ServiceCards"
import { LoginPage } from "./features/auth/LoginPage"
import type { PortalMessage, PortalState, RoleCode, ServiceCode } from "./types/platform"

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed. Try again."
}

export function App() {
  const [portal, setPortal] = useState<PortalState | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null)
  const [message, setMessage] = useState<PortalMessage | null>(null)
  const allowLocalDevLogin = import.meta.env.DEV

  const loadPortal = useCallback(async () => {
    const session = await platformApi.getSession()
    if (session.user.global_role !== "platform_superadmin") {
      setPortal({ session, hospitals: [], users: [], invitations: [] })
      return
    }
    const [hospitals, users, invitations] = await Promise.all([
      platformApi.getHospitals(),
      platformApi.getUsers(),
      platformApi.getInvitations(),
    ])
    setPortal({ session, hospitals, users, invitations })
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await loadPortal()
        if (active) setUnavailableMessage(null)
      } catch (error) {
        if (active && (!(error instanceof PlatformApiError) || error.status !== 401)) {
          setUnavailableMessage(getErrorMessage(error))
        }
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [loadPortal])

  const runAction = useCallback(async (action: () => Promise<unknown>, successMessage: string): Promise<boolean> => {
    setMessage(null)
    try {
      await action()
      await loadPortal()
      setMessage({ text: successMessage, tone: "success" })
      return true
    } catch (error) {
      setMessage({ text: getErrorMessage(error), tone: "error" })
      return false
    }
  }, [loadPortal])

  const session = portal?.session
  const isSuperadmin = session?.user.global_role === "platform_superadmin"

  const signOut = async () => {
    if (!session) return
    try {
      const result = await platformApi.logout(session.csrf_token)
      window.location.assign(result.logout_url)
    } catch (error) {
      setMessage({ text: getErrorMessage(error), tone: "error" })
    }
  }

  const changeHospital = async (hospitalId: string) => {
    if (!session) return
    await runAction(() => platformApi.setActiveHospital(hospitalId, session.csrf_token), "Active hospital changed.")
  }

  const loginWithLocalDevSession = async () => {
    await runAction(() => platformApi.createLocalDevSession(), "Local development session started.")
  }

  const body = loading ? (
    <section className="card loading-card" role="status">Loading your portal…</section>
  ) : session ? (
    <>
      <DashboardHeader session={session} onHospitalChange={(id) => void changeHospital(id)} onSignOut={() => void signOut()} />
      <StatusMessage message={message} />
      <ServiceCards session={session} />
      {isSuperadmin && portal && <>
        <HospitalSetupSection
          onCreate={(input) => runAction(() => platformApi.createHospital(input, session.csrf_token), "Hospital created.")}
        />
        <InvitationsSection
          invitations={portal.invitations}
          onInvite={(input) => runAction(() => platformApi.inviteUser(input, session.csrf_token), "Staff account prepared.")}
        />
        <ServiceRolesSection
          hospitals={portal.hospitals}
          users={portal.users}
          activeHospitalId={session.active_hospital?.id ?? null}
          onGrant={(input: { hospital_id: string; user_id: string; service_code: ServiceCode; role_code: RoleCode }) => runAction(
            () => platformApi.grantService(input, session.csrf_token),
            "Service role assigned.",
          )}
          onRevoke={(grantId) => runAction(() => platformApi.revokeService(grantId, session.csrf_token), "Service access revoked.")}
        />
      </>}
    </>
  ) : unavailableMessage ? (
    <section className="card login-card">
      <p className="eyebrow">Project portal</p>
      <h1>Portal is unavailable</h1>
      <p className="lead">{unavailableMessage}</p>
      <p className="status">Check that the platform API and database are running.</p>
      <button className="button secondary" type="button" onClick={() => window.location.reload()}>Try again</button>
    </section>
  ) : <LoginPage
    message={message}
    allowLocalDevLogin={allowLocalDevLogin}
    onLocalDevLogin={() => void loginWithLocalDevSession()}
  />

  return <PortalShell>{body}</PortalShell>
}
