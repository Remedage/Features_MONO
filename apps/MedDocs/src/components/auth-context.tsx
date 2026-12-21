import { createContext, useContext, useState, type Dispatch, type PropsWithChildren, type SetStateAction } from "react"

type AuthContextValue = {
  idToken: string | null
  setIdToken: Dispatch<SetStateAction<string | null>>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Shares the current Google ID token with navigation and private-library screens. */
export function AuthProvider({ children }: PropsWithChildren) {
  const [idToken, setIdToken] = useState<string | null>(null)

  return <AuthContext.Provider value={{ idToken, setIdToken }}>{children}</AuthContext.Provider>
}

/** Reads app-wide sign-in state; throws when a page is rendered outside its provider. */
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error("useAuth must be used within AuthProvider.")
  return context
}
