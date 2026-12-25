import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from "react-router"
import { useEffect } from "react"
import type { ReactNode } from "react"
import { AuthProvider, useAuth } from "@/components/AuthContext"
import { PLATFORM_API } from "@/api"
import { useAlert } from "../../../packages/ui-kit/src/components/alert-toast"
import { FeatureNav } from "../../../packages/ui-kit/src/components/feature-nav.tsx"
import { DASH } from "@/components/Dash/Dash"
import { Patients } from "@/components/pages/Patients"
import { PatientRecord } from "@/components/pages/PatientRecord"

/** Protects dashboard and patient routes until the browser session is verified. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="py-20 text-center text-sm text-slate-500" role="status">Loading workspace...</div>
  if (!user) return <Navigate to="/login" replace />
  return children
}

function PortalLoginRedirect() {
  useEffect(() => {
    const platformApi = import.meta.env.VITE_PLATFORM_API_URL ?? "http://127.0.0.1:8003"
    const returnTo = `${window.location.origin}/`
    window.location.replace(`${platformApi}/auth/login?return_to=${encodeURIComponent(returnTo)}`)
  }, [])
  return <p className="py-20 text-center text-sm text-slate-500">Opening the project portal…</p>
}

/** Defines the shared navigation, sign-out action, and route-to-page mapping. */
function AppRoutes() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const alert = useAlert()

  /** Ends the session and returns the staff member to the sign-in page. */
  async function signOut() {
    try {
      await logout()
      navigate("/login", { replace: true })
    } catch {
      alert.error("Could not sign out. Check the API connection and try again.")
    }
  }

  return <div className="min-h-screen bg-[#f7faf9] text-slate-900">
    <FeatureNav platformApiUrl={PLATFORM_API} current="ptmanage" />
    <header className="border-b border-slate-200/80 bg-white/90">
      <nav aria-label="Main navigation" className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
        <Link to="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900">
          <span aria-hidden="true" className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-sm text-white">P</span>
          PtManage
        </Link>
        {user && <div className="flex items-center gap-4 sm:gap-6">
          <Link to="/patients" className="text-sm font-semibold text-slate-600 transition-colors hover:text-slate-900">Patients</Link>
          <span className="hidden border-l border-slate-200 pl-5 text-sm text-slate-600 sm:inline">{user.display_name}</span>
          <button type="button" onClick={() => void signOut()} className="rounded-full border border-slate-200 px-3.5 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50">Sign out</button>
        </div>}
      </nav>
    </header>
    <main className="mx-auto min-h-[calc(100vh-73px)] max-w-7xl px-4 py-8 sm:px-8 sm:py-10">
      <Routes>
        <Route path="/login" element={<PortalLoginRedirect />} />
        <Route path="/" element={<RequireAuth><DASH /></RequireAuth>} />
        <Route path="/patients" element={<RequireAuth><Patients /></RequireAuth>} />
        <Route path="/patients/:patientId" element={<RequireAuth><PatientRecord /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <span>PtManage · Patient records and care workflows</span>
        <span>Powered by Remedage</span>
      </div>
    </footer>
  </div>
}

/** Wraps all routes in browser navigation and shared authentication state. */
export function App() {
  return <BrowserRouter>
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  </BrowserRouter>
}

export default App
