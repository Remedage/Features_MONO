import { useEffect, useState } from "react"
import { Link } from "react-router"
import { useAlert } from "../../../../../packages/ui-kit/src/components/alert-toast"
import { API_BASE_URL, platformFetch } from "../../api-base"
import { useAuth } from "../auth-context"
import { makeDraftSections, TemplatePreview, type SavedTemplate } from "./TemplateBuilder"

type LabTemplateState = { token: string; requestId: number } & (
  | { status: "error"; message: string }
  | { status: "ready"; items: SavedTemplate[] }
)

/** Lab test templates page: lists the hospital's lab-test drafts and links to the builder. */
export function LabTemplates() {
  const alert = useAlert()
  const { idToken, setIdToken } = useAuth()
  const [listState, setListState] = useState<LabTemplateState | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [previewedId, setPreviewedId] = useState("")

  useEffect(() => {
    if (!idToken) return
    const token = idToken
    const controller = new AbortController()

    async function loadTemplates() {
      try {
        const response = await platformFetch(`${API_BASE_URL}/api/me/lab-templates`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
        if (response.status === 401) {
          setIdToken(null)
          throw new Error("Your sign-in expired. Sign in again from the navigation.")
        }
        if (!response.ok) throw new Error("Could not load your lab test templates.")
        const items = await response.json() as SavedTemplate[]
        if (!controller.signal.aborted) {
          setListState({ token, requestId: reloadKey, status: "ready", items })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof TypeError
            ? "Could not reach the backend. Check the connection and try again."
            : error instanceof Error ? error.message : "Could not load your lab test templates."
          alert.error(message)
          setListState({ token, requestId: reloadKey, status: "error", message })
        }
      }
    }

    void loadTemplates()
    return () => controller.abort()
  }, [alert, idToken, reloadKey, setIdToken])

  const currentListState = idToken && listState?.token === idToken && listState.requestId === reloadKey
    ? listState
    : null

  return (
    <section className="space-y-8" aria-labelledby="lab-templates-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Test section</p>
          <h1 id="lab-templates-title" className="text-4xl font-semibold tracking-tight">Lab test templates</h1>
          <p className="max-w-2xl text-muted-foreground">
            Create draft templates for laboratory tests. The base “Laboratory report” template and these
            hospital drafts are available when composing reports in LabReport.
          </p>
        </div>
        <Link to="/lab-tests/new" className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900">
          New lab test template
        </Link>
      </div>

      {!idToken && <p role="status" className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">Sign in from the top navigation to view your lab test templates.</p>}
      {idToken && !currentListState && <p role="status" className="text-sm text-muted-foreground">Loading your lab test templates…</p>}
      {idToken && currentListState?.status === "error" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          <p>Lab test templates could not be loaded.</p>
          <button type="button" onClick={() => setReloadKey((current) => current + 1)} className="rounded-lg border px-3 py-2 font-medium hover:bg-slate-50">Try again</button>
        </div>
      )}
      {idToken && currentListState?.status === "ready" && currentListState.items.length === 0 && (
        <div className="rounded-xl border border-dashed bg-white p-8 text-center">
          <h2 className="font-semibold">No lab test templates yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">Start from the base Laboratory report template to create your hospital's first lab test draft.</p>
          <Link to="/lab-tests/new" className="mt-4 inline-flex rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900">Create a lab test template</Link>
        </div>
      )}
      {idToken && currentListState?.status === "ready" && currentListState.items.length > 0 && (
        <ul className="grid list-none gap-5 p-0 sm:grid-cols-2">
          {currentListState.items.map((template) => (
            <li key={template.id}>
              <article className="flex h-full flex-col gap-5 rounded-xl border bg-white p-6 shadow-sm">
                <div className="space-y-3">
                  <span className="inline-flex rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">{template.category}</span>
                  <h2 className="text-xl font-semibold">{template.title}</h2>
                  <p className="text-sm leading-6 text-muted-foreground">{template.description}</p>
                  <p className="text-sm text-muted-foreground">
                    {template.sections.length} sections · Draft · Available in LabReport
                  </p>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-2 border-t pt-4">
                  <button
                    type="button"
                    aria-expanded={previewedId === template.id}
                    onClick={() => setPreviewedId((current) => current === template.id ? "" : template.id)}
                    className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50"
                  >
                    {previewedId === template.id ? "Hide preview" : "Preview"}
                  </button>
                  <Link to="/lab-tests/new" className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900">
                    New draft
                  </Link>
                </div>
                {previewedId === template.id && (
                  <div className="border-t pt-4">
                    <TemplatePreview title={template.title} sections={makeDraftSections(template)} />
                  </div>
                )}
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
