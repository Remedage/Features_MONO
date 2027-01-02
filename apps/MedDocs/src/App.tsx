import { BrowserRouter, Link, Route, Routes } from "react-router"

import { PLATFORM_API_URL, portalLoginUrl } from "./api-base"
import { FeatureNav } from "../../../packages/ui-kit/src/components/feature-nav.tsx"
import { AuthProvider, useAuth } from "./components/auth-context"
import { DocumentEntry } from "./components/DocTemplates/DocumentEntry"
import { LabTemplates } from "./components/DocTemplates/LabTemplates"
import { LabTemplateBuilder } from "./components/DocTemplates/LabTemplateBuilder"
import { TEMPMARK } from "./components/DocTemplates/TempMark"
import { MyTemplates } from "./components/DocTemplates/MyTemplates"
import { MyWorkflows } from "./components/DocTemplates/MyWorkflows"
import { TemplateBuilder } from "./components/DocTemplates/TemplateBuilder"
import { WorkflowBuilder } from "./components/DocTemplates/WorkflowBuilder"
import { WorkflowEntry } from "./components/DocTemplates/WorkflowEntry"
import { HERO } from "./components/pages/hero"

/** Renders Google sign-in and sign-out controls in the shared site navigation. */
function NavigationAuthControl() {
  const { idToken, setIdToken } = useAuth()

  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
      {idToken
        ? <>
            <span className="text-sm font-medium text-teal-800">Signed in through the portal</span>
            <button type="button" onClick={async () => {
              try {
                await fetch(`${PLATFORM_API_URL}/api/auth/logout`, { method: "POST", credentials: "include", headers: { "X-Platform-CSRF": (await (await fetch(`${PLATFORM_API_URL}/api/session`, { credentials: "include" })).json()).csrf_token } })
              } finally {
                setIdToken(null)
                window.location.assign(`${PLATFORM_API_URL}/`)
              }
            }} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">Sign out</button>
          </>
        : <a className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50" href={portalLoginUrl()}>Sign in through portal</a>}
    </div>
  )
}

/** Maps the site header and each URL to its home, library, editor, or workflow screen. */
function AppRoutes() {
  return (
    <BrowserRouter>
      <FeatureNav platformApiUrl={PLATFORM_API_URL} current="meddocs" />
      <header className="border-b border-slate-200 bg-white/95">
        <nav
          aria-label="Main navigation"
          className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-4 sm:gap-8"
        >
          <Link to="/" className="text-xl font-bold tracking-tight text-teal-950">MedDocs<span className="text-teal-600">.</span></Link>
          <Link className="text-sm font-medium text-slate-600 hover:text-teal-800" to="/market">Template library</Link>
          <Link className="text-sm font-medium text-slate-600 hover:text-teal-800" to="/my-templates">My templates</Link>
          <Link className="text-sm font-medium text-slate-600 hover:text-teal-800" to="/my-workflows">My workflows</Link>
          <Link className="text-sm font-medium text-slate-600 hover:text-teal-800" to="/lab-tests">Lab tests</Link>
          <NavigationAuthControl />
        </nav>
      </header>
      <main className="mx-auto max-w-6xl space-y-10 px-6 py-12">
        <Routes>
          <Route path="/" element={<HERO />} />
          <Route path="/market" element={<TEMPMARK />} />
          <Route path="/my-templates" element={<MyTemplates />} />
          <Route path="/my-workflows" element={<MyWorkflows />} />
          <Route path="/lab-tests" element={<LabTemplates />} />
          <Route path="/lab-tests/new" element={<LabTemplateBuilder />} />
          <Route path="/documents/new/:templateId" element={<DocumentEntry />} />
          <Route path="/workflows" element={<WorkflowBuilder />} />
          <Route path="/workflows/:workflowId/use" element={<WorkflowEntry />} />
          <Route path="/templates/:templateId" element={<TemplateBuilder />} />
          <Route
            path="*"
            element={
              <section className="space-y-4">
                <h1 className="text-3xl">Page not found</h1>
                <Link to="/">Return home</Link>
              </section>
            }
          />
        </Routes>
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>MedDocs · Medical documentation composer</span>
          <span>Powered by Remedage</span>
        </div>
      </footer>
    </BrowserRouter>
  )
}

/** Provides app-wide auth state and configures Google OAuth when its client ID exists. */
export function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}

export default App
