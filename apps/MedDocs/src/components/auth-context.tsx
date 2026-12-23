import { createContext, useContext, useEffect, useState, type Dispatch, type PropsWithChildren, type SetStateAction } from "react"
import { PLATFORM_API_URL, setPlatformCsrfToken } from "../api-base"

type AuthContextValue = {
  idToken: string | null
  setIdToken: Dispatch<SetStateAction<string | null>>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Loads central portal state for navigation and hospital-private library screens. */
export function AuthProvider({ children }: PropsWithChildren) {
  const [idToken, setIdToken] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetch(`${PLATFORM_API_URL}/api/session`, { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Portal session is unavailable.")
        return response.json() as Promise<{ user: { id: string }; csrf_token: string }>
      })
      .then((session) => {
        if (!active) return
        setPlatformCsrfToken(session.csrf_token)
        setIdToken(session.user.id)
      })
      .catch(() => {
        if (!active) return
        setPlatformCsrfToken("")
        setIdToken(null)
      })
    return () => { active = false }
  }, [])

  return <AuthContext.Provider value={{ idToken, setIdToken }}>{children}</AuthContext.Provider>
}

/** Reads app-wide sign-in state; throws when a page is rendered outside its provider. */
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error("useAuth must be used within AuthProvider.")
  return context
}
