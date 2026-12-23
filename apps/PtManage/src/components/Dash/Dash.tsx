import { useEffect, useState } from "react"
import { Activity, ArrowRight, CalendarDays, CheckCircle2, ClipboardList, Users, UserRoundSearch } from "lucide-react"
import { Link } from "react-router"
import { api, type Patient } from "@/api"
import { useAuth } from "@/components/AuthContext"

const capabilityCards = [
  {
    title: "Patient management",
    status: "Available now",
    statusClass: "dashboard-status-available",
    description:
      "Create and search patient records, capture intake details, and track care from reception through completion.",
    icon: Users,
    action: true,
  },
  {
    title: "Scheduling Capabilities",
    status: "To be built",
    statusClass: "dashboard-status-planned",
    description:
      "Appointment planning and follow-up scheduling will make it easier to see what is coming up for each client.",
    icon: CalendarDays,
    action: false,
  },
  {
    title: "Patient record view",
    status: "To be implemented",
    statusClass: "dashboard-status-planned",
    description:
      "A richer patient view is planned to bring personal details, care progress, and treatment history together at a glance.",
    icon: UserRoundSearch,
    action: false,
  },
] as const

/** Shows workspace totals, available features, and shortcuts into client records. */
export function DASH() {
  const { user } = useAuth()
  const [clients, setClients] = useState<Patient[] | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    // Patient records supply the total, active, and completed dashboard counters.
    let active = true
    api.patients()
      .then((records) => {
        if (active) setClients(records)
      })
      .catch(() => {
        if (active) setError("Client totals are unavailable. Check that the local API is running.")
      })
    return () => { active = false }
  }, [])

  const totalClients = clients?.length
  const activeCare = clients?.filter((client) => client.workflow_stage !== "completed").length
  const completedCare = clients?.filter((client) => client.workflow_stage === "completed").length
  const stats = [
    { label: "Total patients", value: totalClients, icon: Users, note: "All patient records" },
    { label: "Active care journeys", value: activeCare, icon: Activity, note: "In progress" },
    { label: "Completed journeys", value: completedCare, icon: CheckCircle2, note: "Marked complete" },
  ] as const

  return (
    <div className="dashboard-page space-y-8 pb-10 sm:space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-teal-700">Administration</p>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Workspace overview</h1>
          <p className="mt-2 max-w-2xl text-slate-600">Manage patient care and see what’s available now and what’s planned next.</p>
        </div>
        {user?.can_write && <Link to="/patients?create=true" className="dashboard-primary-action inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold">
          Create Patient <ArrowRight aria-hidden="true" size={17} />
        </Link>}
        <Link to="/patients" className="dashboard-primary-action inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold">
          Manage patients <ArrowRight aria-hidden="true" size={17} />
        </Link>
      </header>

      <section aria-label="Client and care workflow totals" className="grid gap-4 sm:grid-cols-3">
        {stats.map(({ label, value, icon: Icon, note }) => (
          <article key={label} className="dashboard-card rounded-2xl p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-600">{label}</p>
                <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950" aria-live="polite">{value ?? "—"}</p>
                <p className="mt-1 text-xs text-slate-500">{note}</p>
              </div>
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><Icon aria-hidden="true" size={21} /></span>
            </div>
          </article>
        ))}
      </section>

      {error && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</p>}

      <div className="grid items-start gap-6 lg:grid-cols-[1.55fr_0.85fr]">
        <section aria-labelledby="capabilities-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="mb-1 text-xs font-bold uppercase tracking-[0.16em] text-teal-700">Feature capabilities</p>
              <h2 id="capabilities-heading" className="text-2xl font-semibold tracking-tight text-slate-950">Your care workspace</h2>
            </div>
            <p className="text-sm text-slate-500">Available now and on the roadmap</p>
          </div>
          <div className="grid gap-4">
            {capabilityCards.map(({ title, status, statusClass, description, icon: Icon, action }) => (
              <article key={title} className="dashboard-card flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-start sm:p-6">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><Icon aria-hidden="true" size={21} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h3 className="text-base font-semibold text-slate-900">{title}</h3>
                    <span className={`dashboard-status ${statusClass}`}>{status}</span>
                  </div>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">{description}</p>
                </div>
                {action && <Link to="/patients" className="dashboard-text-action inline-flex shrink-0 items-center gap-1 self-start text-sm font-semibold sm:mt-1">Open records <ArrowRight aria-hidden="true" size={15} /></Link>}
              </article>
            ))}
          </div>
        </section>

        <aside className="dashboard-side-panel rounded-2xl p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-100 text-teal-800"><ClipboardList aria-hidden="true" size={20} /></span>
            <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-teal-800">Patient management</p>
              <h2 className="font-semibold text-slate-900">Available now</h2>
            </div>
          </div>
          <p className="mt-4 text-sm leading-6 text-slate-600">Keep each patient’s care moving through the stages your team works with every day.</p>
          <ol className="mt-5 space-y-2">
            {["Reception", "Assessment", "Treatment", "Follow-up", "Completion"].map((stage, index) => (
              <li key={stage} className="flex items-center gap-3 rounded-xl bg-white/80 px-3 py-2.5 text-sm font-medium text-slate-700">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 text-[10px] font-bold text-white">{index + 1}</span>
                {stage}
              </li>
            ))}
          </ol>
          <Link to="/patients" className="dashboard-primary-action mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold">
            Go to patient records <ArrowRight aria-hidden="true" size={16} />
          </Link>
        </aside>
      </div>
    </div>
  )
}
