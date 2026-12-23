import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react"
import { api, type AuthUser } from "@/api"

type AuthContextValue = {
  user: AuthUser | null
  loading: boolean
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Shares the platform-session user and sign-out action with the app shell. */
export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // Load the central portal session once so protected routes can choose login or content.
    let active = true
    api.authStatus()
      .then((status) => {
        if (!active) return
        setUser(status.authenticated ? status.user : null)
      })
      .catch(() => {
        if (!active) return
        setUser(null)
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    // Clear client auth state when the API reports an expired or missing session.
    function handleUnauthorized() {
      setUser(null)
    }
    window.addEventListener("ptmanage:unauthorized", handleUnauthorized)
    return () => window.removeEventListener("ptmanage:unauthorized", handleUnauthorized)
  }, [])

  /** Ends the portal session and clears the shared signed-in user. */
  const logout = async () => {
    await api.logout()
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, logout }}>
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
