import { useCallback, useEffect, useState } from "react"
import { platformApi, PlatformApiError } from "./api/platform"
import { PortalShell } from "./components/PortalShell"
import { StatusMessage } from "./components/StatusMessage"
import { DashboardHeader } from "./features/dashboard/DashboardHeader"
import { ServiceCards } from "./features/dashboard/ServiceCards"
import { TasksBoard } from "./features/dashboard/TasksBoard"
import { EventsList } from "./features/dashboard/EventsList"
import { LoginPage } from "./features/auth/LoginPage"
import type { PortalMessage, PortalSession } from "./types/platform"

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed. Try again."
}

export function App() {
  const [session, setSession] = useState<PortalSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null)
  const [message, setMessage] = useState<PortalMessage | null>(null)

  const loadSession = useCallback(async () => {
    setSession(await platformApi.getSession())
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await loadSession()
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
  }, [loadSession])

  const runAction = useCallback(async (action: () => Promise<unknown>, successMessage: string): Promise<boolean> => {
    setMessage(null)
    try {
      await action()
      await loadSession()
      setMessage({ text: successMessage, tone: "success" })
      return true
    } catch (error) {
      setMessage({ text: getErrorMessage(error), tone: "error" })
      return false
    }
  }, [loadSession])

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

  const body = loading ? (
    <section className="card loading-card" role="status">Loading your portal…</section>
  ) : session ? (
    <>
      <DashboardHeader session={session} onHospitalChange={(id) => void changeHospital(id)} onSignOut={() => void signOut()} />
      <StatusMessage message={message} />
      <ServiceCards session={session} />
      {session.active_hospital && (
        <>
          <EventsList session={session} />
          <TasksBoard session={session} runAction={runAction} />
        </>
      )}
    </>
  ) : unavailableMessage ? (
    <section className="card login-card">
      <p className="eyebrow">Staff portal</p>
      <h1>Portal is unavailable</h1>
      <p className="lead">{unavailableMessage}</p>
      <p className="status">Check that the platform API and database are running.</p>
      <button className="button secondary" type="button" onClick={() => window.location.reload()}>Try again</button>
    </section>
  ) : <LoginPage message={message} />

  return <PortalShell>{body}</PortalShell>
}
