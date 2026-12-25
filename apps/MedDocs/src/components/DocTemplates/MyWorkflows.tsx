import { useEffect, useState } from "react"
import { Link } from "react-router"
import { useAlert } from "../../../../../packages/ui-kit/src/components/alert-toast"
import { API_BASE_URL, platformFetch } from "../../api-base"
import { useAuth } from "../auth-context"
import { WorkflowPreview } from "./WorkflowPreview"

type WorkflowStep = {
  template_type: "system" | "private"
  template_id: string
}

type SavedWorkflow = {
  id: string
  title: string
  description: string
  steps: WorkflowStep[]
}

type TemplateReference = {
  id: string
  title: string
}

type WorkflowListState = { token: string; requestId: number } & (
  | { status: "error"; message: string }
  | {
      status: "ready"
      workflows: SavedWorkflow[]
      systemTemplates: Map<string, TemplateReference>
      privateTemplates: Map<string, TemplateReference>
    }
)

/** My Workflows page: lists owner-scoped workflows and resolves their template names for display. */
export function MyWorkflows() {
  const alert = useAlert()
  const { idToken, setIdToken } = useAuth()
  const [listState, setListState] = useState<WorkflowListState | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [previewWorkflowId, setPreviewWorkflowId] = useState<string | null>(null)

  useEffect(() => {
    if (!idToken) return
    const token = idToken
    const controller = new AbortController()

    // Fetch the user's workflows and both template libraries used to render their ordered steps.
    async function loadWorkflows() {
      try {
        const [workflowResponse, privateTemplateResponse, systemTemplateResponse] = await Promise.all([
          platformFetch(`${API_BASE_URL}/api/me/workflows`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }),
          platformFetch(`${API_BASE_URL}/api/me/templates`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }),
          platformFetch(`${API_BASE_URL}/api/templates`, { signal: controller.signal }),
        ])

        if (workflowResponse.status === 401 || privateTemplateResponse.status === 401) {
          setIdToken(null)
          throw new Error("Your sign-in expired. Sign in again from the navigation.")
        }
        if (!workflowResponse.ok) throw new Error("Could not load your workflows.")
        if (!privateTemplateResponse.ok) throw new Error("Could not load your private templates.")
        if (!systemTemplateResponse.ok) throw new Error("Could not load the system template catalog.")

        const [workflows, privateTemplates, systemTemplates] = await Promise.all([
          workflowResponse.json() as Promise<SavedWorkflow[]>,
          privateTemplateResponse.json() as Promise<{ id: string; title: string }[]>,
          systemTemplateResponse.json() as Promise<{ slug: string; title: string }[]>,
        ])

        if (!controller.signal.aborted) {
          setListState({
            token,
            requestId: reloadKey,
            status: "ready",
            workflows,
            systemTemplates: new Map(systemTemplates.map((template) => [template.slug, { id: template.slug, title: template.title }])),
            privateTemplates: new Map(privateTemplates.map((template) => [template.id, { id: template.id, title: template.title }])),
          })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof TypeError
            ? "Could not reach the backend. Check the connection and try again."
            : error instanceof Error ? error.message : "Could not load your workflows."
          alert.error(message)
          setListState({ token, requestId: reloadKey, status: "error", message })
        }
      }
    }

    void loadWorkflows()
    return () => controller.abort()
  }, [alert, idToken, reloadKey, setIdToken])

  const currentListState = idToken && listState?.token === idToken && listState.requestId === reloadKey
    ? listState
    : null

  return (
    <section className="space-y-8" aria-labelledby="my-workflows-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Your library</p>
          <h1 id="my-workflows-title" className="text-4xl font-semibold tracking-tight">My workflows</h1>
          <p className="max-w-2xl text-muted-foreground">Open a saved workflow to prepare one continuous document from its ordered templates.</p>
        </div>
        <Link to="/workflows" className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900">Create workflow</Link>
      </div>

      {!idToken && <p role="status" className="rounded-xl border bg-white p-6 text-sm text-muted-foreground">Sign in from the top navigation to view your saved workflows.</p>}
      {idToken && !currentListState && <p role="status" className="text-sm text-muted-foreground">Loading your workflows…</p>}
      {idToken && currentListState?.status === "error" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-5 text-sm text-muted-foreground">
          <p>Workflows could not be loaded.</p>
          <button type="button" onClick={() => setReloadKey((current) => current + 1)} className="rounded-lg border px-3 py-2 font-medium hover:bg-slate-50">Try again</button>
        </div>
      )}
      {idToken && currentListState?.status === "ready" && currentListState.workflows.length === 0 && (
        <div className="rounded-xl border border-dashed bg-white p-8 text-center">
          <h2 className="font-semibold">No saved workflows yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">Combine at least two system or private templates to create your first workflow.</p>
          <Link to="/workflows" className="mt-4 inline-flex rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900">Build a workflow</Link>
        </div>
      )}
      {idToken && currentListState?.status === "ready" && currentListState.workflows.length > 0 && (
        <ul className="grid list-none gap-5 p-0 sm:grid-cols-2">
          {currentListState.workflows.map((workflow) => (
            <li key={workflow.id}>
              <article className="flex h-full flex-col gap-5 rounded-xl border bg-white p-6 shadow-sm">
                <div className="space-y-3">
                  <span className="inline-flex rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">{workflow.steps.length} templates</span>
                  <h2 className="text-xl font-semibold">{workflow.title}</h2>
                  <p className="text-sm leading-6 text-muted-foreground">{workflow.description || "No description"}</p>
                  <ol className="space-y-2 border-t pt-3">
                    {workflow.steps.map((step, index) => {
                      const source = step.template_type === "system"
                        ? currentListState.systemTemplates.get(step.template_id)
                        : currentListState.privateTemplates.get(step.template_id)
                      return (
                        <li key={`${step.template_type}:${step.template_id}:${index}`} className="flex items-center gap-3 text-sm">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">{index + 1}</span>
                          <span>{source?.title ?? "Template unavailable"}</span>
                        </li>
                      )
                    })}
                  </ol>
                </div>
                <div className="mt-auto flex flex-wrap gap-2 border-t pt-4">
                  <button type="button" onClick={() => setPreviewWorkflowId(workflow.id)} className="rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-slate-50">Preview</button>
                  <Link
                    to={`/workflows/${encodeURIComponent(workflow.id)}/use`}
                    className="inline-flex rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
                  >Use workflow</Link>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
      {idToken && previewWorkflowId && (
        <WorkflowPreview workflowId={previewWorkflowId} token={idToken} onClose={() => setPreviewWorkflowId(null)} />
      )}
    </section>
  )
}
