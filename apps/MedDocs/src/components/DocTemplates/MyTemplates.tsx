import { useEffect, useState } from "react"
import { Link } from "react-router"
import { useAlert } from "../../../../../packages/ui-kit/src/components/alert-toast"
import { API_BASE_URL, platformFetch } from "../../api-base"
import { useAuth } from "../auth-context"

type SavedTemplate = {
  id: string
  title: string
  category: string
  description: string
  sections: { title: string }[]
  based_on_template_id: string
}

type SystemTemplate = {
  id: string
  slug: string
  title: string
}

type TemplateListState = { token: string; requestId: number } & (
  | { status: "error"; message: string }
  | { status: "ready"; items: SavedTemplate[]; sourceTemplates: Map<string, SystemTemplate> }
)

/** My Templates page: fetches the signed-in user's saved structures and links them to their source templates. */
export function MyTemplates() {
  const alert = useAlert()
  const { idToken, setIdToken } = useAuth()
  const [listState, setListState] = useState<TemplateListState | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!idToken) return
    const token = idToken

    const controller = new AbortController()

    // Load private structures and the public catalog together so each saved item can link to its source.
    async function loadTemplates() {
      try {
        const [privateResponse, catalogResponse] = await Promise.all([
          platformFetch(`${API_BASE_URL}/api/me/templates`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }),
          platformFetch(`${API_BASE_URL}/api/templates`, { signal: controller.signal }),
        ])

        if (privateResponse.status === 401) {
          setIdToken(null)
          throw new Error("Your sign-in expired. Sign in again from the navigation.")
        }
        if (!privateResponse.ok) throw new Error("Could not load your templates.")
        if (!catalogResponse.ok) throw new Error("Could not load the source template catalog.")

        const [items, catalog] = await Promise.all([
          privateResponse.json() as Promise<SavedTemplate[]>,
          catalogResponse.json() as Promise<SystemTemplate[]>,
        ])
        if (!controller.signal.aborted) {
          setListState({
            token,
            requestId: reloadKey,
            status: "ready",
            items,
            sourceTemplates: new Map(catalog.map((template) => [template.id, template])),
          })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof TypeError
            ? "Could not reach the backend. Check the connection and try again."
            : error instanceof Error ? error.message : "Could not load your templates."
          alert.error(message)
          setListState({
            token,
            requestId: reloadKey,
            status: "error",
            message,
          })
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
    <section className="space-y-8" aria-labelledby="my-templates-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Your library</p>
          <h1 id="my-templates-title" className="text-4xl font-semibold tracking-tight">My templates</h1>
          <p className="max-w-2xl text-muted-foreground">Start a document from a template structure you’ve customized and saved.</p>
        </div>
        <Link to="/market" className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50">Browse template library</Link>
      </div>

      {!idToken && <p role="status" className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">Sign in from the top navigation to view your saved templates.</p>}
      {idToken && !currentListState && <p role="status" className="text-sm text-muted-foreground">Loading your templates…</p>}
      {idToken && currentListState?.status === "error" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          <p>Templates could not be loaded.</p>
          <button type="button" onClick={() => setReloadKey((current) => current + 1)} className="rounded-lg border px-3 py-2 font-medium hover:bg-slate-50">Try again</button>
        </div>
      )}
      {idToken && currentListState?.status === "ready" && currentListState.items.length === 0 && (
        <div className="rounded-xl border border-dashed bg-white p-8 text-center">
          <h2 className="font-semibold">No saved templates yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">Choose a system template and customize its sections to create your first saved template.</p>
          <Link to="/market" className="mt-4 inline-flex rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900">Explore templates</Link>
        </div>
      )}
      {idToken && currentListState?.status === "ready" && currentListState.items.length > 0 && (
        <ul className="grid list-none gap-5 p-0 sm:grid-cols-2">
          {currentListState.items.map((template) => {
            const sourceTemplate = currentListState.sourceTemplates.get(template.based_on_template_id)
            return (
              <li key={template.id}>
                <article className="flex h-full flex-col gap-5 rounded-xl border bg-white p-6 shadow-sm">
                  <div className="space-y-3">
                    <span className="inline-flex rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">{template.category}</span>
                    <h2 className="text-xl font-semibold">{template.title}</h2>
                    <p className="text-sm leading-6 text-muted-foreground">{template.description}</p>
                    <p className="text-sm text-muted-foreground">{template.sections.length} sections{sourceTemplate ? ` · Based on ${sourceTemplate.title}` : ""}</p>
                  </div>
                  <div className="mt-auto border-t pt-4">
                    {sourceTemplate
                      ? <Link
                          to={`/documents/new/${encodeURIComponent(sourceTemplate.slug)}?template=${encodeURIComponent(template.id)}`}
                          className="inline-flex rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
                        >Use this template</Link>
                      : <p className="text-sm text-muted-foreground">The source system template is no longer available.</p>}
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
