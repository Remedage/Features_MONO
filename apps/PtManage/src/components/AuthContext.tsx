import { createContext, useCallback, useContext, useEffect, useState, type PropsWithChildren } from "react"
import { api, type AuthCredentials, type AuthSetupInput, type AuthUser } from "@/api"

type AuthContextValue = {
  user: AuthUser | null
  setupRequired: boolean | null
  loading: boolean
  error: string
  refresh: () => Promise<void>
  login: (credentials: AuthCredentials) => Promise<void>
  setupAccount: (data: AuthSetupInput) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Shares sign-in state and session actions with the app shell and protected pages. */
export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const fetchStatus = useCallback(() => api.authStatus(), [])

  /** Rechecks server session state, used when the sign-in page offers a retry. */
  const refresh = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const status = await fetchStatus()
      setUser(status.authenticated ? status.user : null)
      setSetupRequired(status.setup_required)
    } catch {
      setUser(null)
      setSetupRequired(null)
      setError("Can't reach the authentication service. Check that the local API is running.")
    } finally {
      setLoading(false)
    }
  }, [fetchStatus])

  useEffect(() => {
    // Load the existing session once so protected routes can choose login or content.
    let active = true
    fetchStatus()
      .then((status) => {
        if (!active) return
        setUser(status.authenticated ? status.user : null)
        setSetupRequired(status.setup_required)
      })
      .catch(() => {
        if (!active) return
        setUser(null)
        setSetupRequired(null)
        setError("Can't reach the authentication service. Check that the local API is running.")
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [fetchStatus])

  useEffect(() => {
    // Clear client auth state when the API reports an expired or missing session.
    function handleUnauthorized() {
      setUser(null)
      setSetupRequired(false)
    }
    window.addEventListener("ptmanage:unauthorized", handleUnauthorized)
    return () => window.removeEventListener("ptmanage:unauthorized", handleUnauthorized)
  }, [])

  /** Signs in through the API and updates the shared state for protected routes. */
  const login = useCallback(async (credentials: AuthCredentials) => {
    const signedInUser = await api.login(credentials)
    setUser(signedInUser)
    setSetupRequired(false)
    setError("")
  }, [])

  /** Creates the first administrator and immediately authenticates the new account. */
  const setupAccount = useCallback(async (data: AuthSetupInput) => {
    const firstUser = await api.setupAccount(data)
    setUser(firstUser)
    setSetupRequired(false)
    setError("")
  }, [])

  /** Invalidates the API session and clears the shared signed-in user. */
  const logout = useCallback(async () => {
    await api.logout()
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider value={{ user, setupRequired, loading, error, refresh, login, setupAccount, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

/** Reads the shared authentication state in the app shell and page components. */
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error("useAuth must be used inside AuthProvider")
  return context
}
