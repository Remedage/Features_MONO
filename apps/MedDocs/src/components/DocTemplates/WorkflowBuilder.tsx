import { useEffect, useState } from "react"
import { Link } from "react-router"
import { API_BASE_URL, platformFetch } from "../../api-base"
import { useAuth } from "../auth-context"
import { templates } from "./TempMark"

type TemplateSource = {
  key: string
  template_type: "system" | "private"
  template_id: string
  title: string
  category: string
}

type PrivateTemplate = {
  id: string
  title: string
  category: string
}

/** Workflow composer (/workflows): selects, orders, and saves reusable template references. */
export function WorkflowBuilder() {
  const { idToken, setIdToken } = useAuth()
  const [systemTemplates, setSystemTemplates] = useState<TemplateSource[]>(templates.map((template) => ({
    key: `system:${template.id}`,
    template_type: "system",
    template_id: template.id,
    title: template.title,
    category: template.category,
  })))
  const [privateTemplateList, setPrivateTemplateList] = useState<{ token: string; items: TemplateSource[] } | null>(null)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [selectedSourceKey, setSelectedSourceKey] = useState("")
  const [steps, setSteps] = useState<TemplateSource[]>([])
  const [saving, setSaving] = useState(false)
  const [loadedToken, setLoadedToken] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [statusMessage, setStatusMessage] = useState("")

  const privateTemplates = idToken && privateTemplateList?.token === idToken ? privateTemplateList.items : []
  const sources = [...systemTemplates, ...(idToken ? privateTemplates : [])]
  const loading = Boolean(idToken && loadedToken !== idToken)

  useEffect(() => {
    const controller = new AbortController()
    platformFetch(`${API_BASE_URL}/api/templates`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("System templates are unavailable.")
        return response.json() as Promise<{ slug: string; title: string; category: string }[]>
      })
      .then((items) => setSystemTemplates(items.map((item) => ({
        key: `system:${item.slug}`,
        template_type: "system",
        template_id: item.slug,
        title: item.title,
        category: item.category,
      }))))
      .catch(() => {
        if (!controller.signal.aborted) setError("The template catalog is offline. Bundled templates are shown; saving requires the backend.")
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!idToken) return

    const controller = new AbortController()
    platformFetch(`${API_BASE_URL}/api/me/templates`, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    })
      .then(async (templateResponse) => {
        if (templateResponse.status === 401) {
          setIdToken(null)
          throw new Error("Your portal session or hospital access is no longer active. Sign in through the project portal.")
        }
        if (!templateResponse.ok) throw new Error("Could not load your private templates.")
        const savedTemplates = await templateResponse.json() as PrivateTemplate[]
        setPrivateTemplateList({ token: idToken, items: savedTemplates.map((template) => ({
          key: `private:${template.id}`,
          template_type: "private",
          template_id: template.id,
          title: template.title,
          category: template.category,
        })) })
        setLoadedToken(idToken)
        setError("")
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setLoadedToken(idToken)
          setError(reason instanceof Error ? reason.message : "Could not load your private templates.")
        }
      })

    return () => controller.abort()
  }, [idToken, setIdToken])

  /** Appends the chosen source from the system or private library to the workflow draft. */
  function addSelectedTemplate() {
    const source = sources.find((item) => item.key === selectedSourceKey)
    if (!source) return
    setSteps((current) => [...current, source])
  }

  /** Moves one selected template by one position in the workflow sequence. */
  function moveStep(index: number, direction: -1 | 1) {
    setSteps((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
  }

  /** Saves workflow metadata and ordered references; clinical entries are not part of this request. */
  async function saveWorkflow() {
    if (!idToken) {
      setError("Sign in from the top navigation to save a reusable workflow.")
      return
    }
    if (steps.length < 2) {
      setError("Add at least two templates to create a workflow.")
      return
    }

    setSaving(true)
    setError("")
    setStatusMessage("")
    try {
      const response = await platformFetch(`${API_BASE_URL}/api/me/workflows`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title,
          description,
          steps: steps.map(({ template_type, template_id }) => ({ template_type, template_id })),
        }),
      })
      if (response.status === 401) {
        setIdToken(null)
        throw new Error("Your portal session or hospital access is no longer active. Sign in through the project portal.")
      }
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { detail?: string } | null
        throw new Error(result?.detail || "Could not save this workflow.")
      }
      const saved = await response.json() as { title: string }
      setStatusMessage(`“${saved.title}” is saved and ready to use.`)
      setTitle("")
      setDescription("")
      setSteps([])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this workflow.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mx-auto max-w-4xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-3">
          <Link className="text-sm font-medium text-teal-800 hover:underline" to="/my-workflows">&larr; My workflows</Link>
        <p className="pt-3 text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Workflow composer</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Stitch templates into one workflow</h1>
        <p className="max-w-2xl leading-7 text-muted-foreground">Combine system templates and your private templates, arrange their order, and use them together as one continuous document.</p>
        </div>
        <Link to="/my-templates" className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50">Browse my templates</Link>
      </div>

      <section className="space-y-5 rounded-xl border bg-white p-6 shadow-sm" aria-labelledby="create-workflow-title">
        <div>
          <h2 id="create-workflow-title" className="text-xl font-semibold">Create a workflow</h2>
          <p className="mt-1 text-sm text-muted-foreground">Workflow definitions save to your account. Clinical entries and images do not.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm font-medium">Workflow name
            <input className="w-full rounded-lg border px-4 py-3 font-normal outline-none focus:ring-2 focus:ring-teal-600" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Admission and initial assessment" />
          </label>
          <label className="space-y-2 text-sm font-medium">Description (optional)
            <input className="w-full rounded-lg border px-4 py-3 font-normal outline-none focus:ring-2 focus:ring-teal-600" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="When should this workflow be used?" />
          </label>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="workflow-template-select" className="sr-only">Choose a template to add</label>
          <select id="workflow-template-select" className="min-w-0 flex-1 rounded-lg border bg-white px-3 py-3" value={selectedSourceKey} onChange={(event) => setSelectedSourceKey(event.target.value)}>
            <option value="">Choose a template</option>
            <optgroup label="System templates">{systemTemplates.map((source) => <option key={source.key} value={source.key}>{source.title} · {source.category}</option>)}</optgroup>
            {privateTemplates.length > 0 && <optgroup label="My private templates">{privateTemplates.map((source) => <option key={source.key} value={source.key}>{source.title} · {source.category}</option>)}</optgroup>}
          </select>
          <button type="button" disabled={!selectedSourceKey} onClick={addSelectedTemplate} className="rounded-lg border px-4 py-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">Add template</button>
        </div>
        {idToken && loading && <p role="status" className="text-sm text-muted-foreground">Loading your private templates…</p>}

        <ol className="space-y-3">
          {steps.map((step, index) => (
            <li key={`${step.key}-${index}`} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-teal-50 text-sm font-semibold text-teal-800">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{step.title}</p>
                <p className="text-xs text-muted-foreground">{step.template_type === "system" ? "System template" : "Private template"} · {step.category}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" aria-label={`Move ${step.title} up`} disabled={index === 0} onClick={() => moveStep(index, -1)} className="rounded border px-3 py-2 text-sm disabled:opacity-40">↑</button>
                <button type="button" aria-label={`Move ${step.title} down`} disabled={index === steps.length - 1} onClick={() => moveStep(index, 1)} className="rounded border px-3 py-2 text-sm disabled:opacity-40">↓</button>
                <button type="button" onClick={() => setSteps((current) => current.filter((_, stepIndex) => stepIndex !== index))} className="rounded border px-3 py-2 text-sm text-red-700 hover:bg-red-50">Remove</button>
              </div>
            </li>
          ))}
        </ol>
        {steps.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Add at least two templates. You can reorder them before saving.</p>}

        <button type="button" disabled={!idToken || !title.trim() || steps.length < 2 || saving} onClick={saveWorkflow} className="rounded-lg bg-teal-800 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50">{saving ? "Saving workflow…" : "Save workflow"}</button>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {statusMessage && <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-teal-800">
          <p>{statusMessage}</p>
          <Link to="/my-workflows" className="font-semibold underline underline-offset-2">View my workflows</Link>
        </div>}
      </section>

      <aside className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><h2 className="font-semibold">Privacy reminder</h2><p className="mt-2">Only the workflow name, description, order, and template references are stored. Document values and selected images remain in the browser session. Use synthetic data only.</p></aside>
    </section>
  )
}
