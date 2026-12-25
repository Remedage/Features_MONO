import { useEffect, useState } from "react"
import { useAlert } from "../../../../../packages/ui-kit/src/components/alert-toast"
import { API_BASE_URL, platformFetch } from "../../api-base"

type PreviewField = {
  key: string
  title: string
  type: string
  position?: number
  columns?: string[]
  row_labels?: string[]
}

type PreviewSection = {
  key: string
  title: string
  position?: number
  fields?: PreviewField[]
}

type PreviewTemplate = {
  id?: string
  title: string
  sections: PreviewSection[]
}

type ExpandedWorkflow = {
  workflow: { id: string; title: string; description: string; version: number }
  templates: PreviewTemplate[]
}

function byPosition<T extends { position?: number }>(left: T, right: T) {
  return (left.position ?? 0) - (right.position ?? 0)
}

/** Read-only preview of a saved workflow's ordered templates and document fields. */
export function WorkflowPreview({ workflowId, token, onClose }: {
  workflowId: string
  token: string
  onClose: () => void
}) {
  const alert = useAlert()
  const [state, setState] = useState<{ status: "loading" | "error" | "ready"; data?: ExpandedWorkflow; message?: string }>(
    { status: "loading" },
  )

  useEffect(() => {
    const controller = new AbortController()
    platformFetch(`${API_BASE_URL}/api/me/workflows/${encodeURIComponent(workflowId)}/expanded`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 404 ? "This workflow is no longer available." : "Could not load the workflow preview.")
        return response.json() as Promise<ExpandedWorkflow>
      })
      .then((data) => { if (!controller.signal.aborted) setState({ status: "ready", data }) })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          const message = reason instanceof Error ? reason.message : "Could not load the workflow preview."
          alert.error(message)
          setState({ status: "error", message })
        }
      })
    return () => controller.abort()
  }, [alert, token, workflowId])

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Workflow preview">
      <div className="my-8 w-full max-w-4xl rounded-2xl border bg-white p-6 shadow-xl sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Workflow preview</h2>
          <button type="button" onClick={onClose} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">Close</button>
        </div>
        {state.status === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading workflow preview…</p>}
        {state.status === "error" && <p role="status" className="text-sm text-muted-foreground">Preview unavailable. Close and try again.</p>}
        {state.status === "ready" && state.data && (
          <div className="space-y-6">
            <header className="space-y-1 border-b pb-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Saved workflow · v{state.data.workflow.version}</p>
              <h3 className="text-2xl font-semibold">{state.data.workflow.title}</h3>
              {state.data.workflow.description && <p className="text-sm text-muted-foreground">{state.data.workflow.description}</p>}
            </header>
            {state.data.templates.map((template, templateIndex) => (
              <section key={template.id ?? templateIndex} className="space-y-4">
                <div className="flex items-baseline gap-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">{String(templateIndex + 1).padStart(2, "0")}</span>
                  <h4 className="text-lg font-semibold">{template.title}</h4>
                </div>
                {[...(template.sections ?? [])].sort(byPosition).map((section) => (
                  <div key={section.key} className="space-y-3 rounded-xl border p-4">
                    <h5 className="text-sm font-semibold">{section.title}</h5>
                    {(section.fields ?? []).length === 0
                      ? <p className="text-sm text-muted-foreground">Free-text notes section</p>
                      : [...(section.fields ?? [])].sort(byPosition).map((field) => (
                        <div key={field.key} className="space-y-1">
                          <p className="text-sm font-medium">{field.title}</p>
                          <p className="text-sm capitalize text-muted-foreground">
                            {field.type}{field.type === "table" && field.columns?.length ? ` · ${field.columns.length} columns` : ""}
                          </p>
                        </div>
                      ))}
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
