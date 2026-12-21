import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router"

// Bundled read-only preview shown if the API catalog is unavailable.
export const templates = [
  {
    id: "admission",
    title: "Admission sheet",
    category: "Patient intake",
    description: "Capture essential patient, admission, and next of kin details.",
    sections: ["Patient details", "Admission details", "Next of kin", "Initial observations"],
  },
  {
    id: "history-and-physical",
    title: "History & Physical",
    category: "Clinical assessment",
    description: "Organize the patient history, review of systems, and examination findings.",
    sections: ["Chief concern", "History of present illness", "Medical history", "Review of systems", "Physical examination", "Assessment and plan"],
  },
  {
    id: "medication-administration",
    title: "Medication Administration Record",
    category: "Medication safety",
    description: "Document scheduled medications and each administration clearly.",
    sections: ["Patient details", "Medication", "Dose and route", "Scheduled time", "Administration record", "Notes"],
  },
  {
    id: "progress-note",
    title: "Clinical progress note",
    category: "Ongoing care",
    description: "Record a concise update on a patient's condition, care, and follow-up.",
    sections: ["Date and time", "Subjective", "Objective", "Assessment", "Plan"],
  },
]

/** Marketplace: loads published templates, falls back to bundled previews, and filters results. */
export function TEMPMARK() {
  const [templateList, setTemplateList] = useState(templates)
  const [catalogUnavailable, setCatalogUnavailable] = useState(false)
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("All categories")
  useEffect(() => {
    const controller = new AbortController()
    const apiBase = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "")
    fetch(`${apiBase}/api/templates`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Catalog unavailable")
        return response.json()
      })
      .then((items: { slug: string; title: string; category: string; description: string; sections: { title: string; position: number }[] }[]) => {
        setTemplateList(items.map((item) => ({
          id: item.slug,
          title: item.title,
          category: item.category,
          description: item.description,
          sections: [...item.sections].sort((a, b) => a.position - b.position).map((section) => section.title),
        })))
        setCatalogUnavailable(false)
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogUnavailable(true)
      })
    return () => controller.abort()
  }, [])
  const categories = ["All categories", ...new Set(templateList.map((template) => template.category))]
  const matchingTemplates = useMemo(() => templateList.filter((template) =>
    (category === "All categories" || template.category === category) &&
    `${template.title} ${template.category} ${template.description}`.toLowerCase().includes(query.trim().toLowerCase()),
  ), [category, query, templateList])

  return (
    <section aria-labelledby="templates-title" className="space-y-8">
      <div className="max-w-2xl space-y-3">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700">Template library</p>
        <h1 id="templates-title" className="text-4xl font-semibold tracking-tight">Start with a clinical template</h1>
        <p className="text-muted-foreground">Choose a system template to customize and save a reusable structure to your account.</p>
      </div>
      {catalogUnavailable && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">The backend catalog is unavailable. Showing the bundled template preview.</p>}
      <div className="grid max-w-3xl gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
       <div className="flex flex-col gap-2">
        <label htmlFor="template-search" className="text-sm font-medium">Search templates</label>
        <input id="template-search" className="rounded-lg border bg-white px-4 py-3 outline-none transition focus:ring-2 focus:ring-teal-600" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try admission, medication, or assessment" />
       </div>
       <div className="flex flex-col gap-2">
        <label htmlFor="template-category" className="text-sm font-medium">Category</label>
        <select id="template-category" value={category} onChange={(event) => setCategory(event.target.value)} className="rounded-lg border bg-white px-3 py-3 outline-none focus:ring-2 focus:ring-teal-600">
          {categories.map((item) => <option key={item}>{item}</option>)}
        </select>
       </div>
      </div>
      <p className="text-sm text-muted-foreground" aria-live="polite">{matchingTemplates.length} {matchingTemplates.length === 1 ? "template" : "templates"}</p>
      <ul className="grid list-none gap-5 p-0 sm:grid-cols-2">
        {matchingTemplates.map((template) => (
          <li key={template.id}>
            <article className="flex h-full flex-col gap-5 rounded-xl border bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="space-y-3">
                <span className="inline-flex rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">{template.category}</span>
                <h2 className="text-xl font-semibold">{template.title}</h2>
                <p className="text-sm leading-6 text-muted-foreground">{template.description}</p>
              </div>
              <div className="mt-auto flex items-center justify-between border-t pt-4">
                <span className="text-sm text-muted-foreground">{template.sections.length} sections</span>
                <Link className="rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-slate-50" to={`/templates/${template.id}`}>Customize</Link>
              </div>
            </article>
          </li>
        ))}
      </ul>
      {matchingTemplates.length === 0 && <p role="status" className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">No templates match “{query}”. Try another search.</p>}
    </section>
  )
}
