import { useCallback, useEffect, useState, type FormEvent } from "react"
import { buttonClass, dangerButtonClass, Field, inputClass, SectionCard } from "./console-frame"
import type { ConsoleContext } from "./console-frame"
import type { ConsoleApi, HospitalConsoleApi } from "./api"
import type { StaffEvent, StaffTask } from "./types"

const selectClass = `${inputClass} w-auto min-w-44`

function formatDateTime(value: string | null): string {
  if (!value) return "—"
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

export function StaffTaskBoard({ api }: { api: HospitalConsoleApi }) {
  const [tasks, setTasks] = useState<StaffTask[] | null>(null)
  const [filter, setFilter] = useState("")

  const load = useCallback(async () => {
    setTasks(await api.getStaffTasks(filter || undefined))
  }, [api, filter])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await load()
      } catch {
        if (active) setTasks([])
      }
    })()
    return () => { active = false }
  }, [load])

  return (
    <SectionCard title="Staff tasks" help="To-dos created by staff in the staff portal. Read-only oversight.">
      <div className="mb-3">
        <select className={selectClass} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter tasks by status">
          <option value="">All tasks</option>
          <option value="open">Open</option>
          <option value="completed">Completed</option>
        </select>
      </div>
      {tasks === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">No staff tasks yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-4">Staff member</th>
                <th className="py-2 pr-4">Task</th>
                <th className="py-2 pr-4">Due</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Completed</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id} className="border-b border-border align-top last:border-0">
                  <td className="py-3 pr-4">
                    <p className="font-medium">{task.staff_name}</p>
                    <p className="text-xs text-muted-foreground">{task.staff_email || "no email"}</p>
                  </td>
                  <td className="py-3 pr-4">
                    <p className="font-medium">{task.title}</p>
                    {task.notes && <p className="text-xs text-muted-foreground">{task.notes}</p>}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">{formatDateTime(task.due_at)}</td>
                  <td className="py-3 pr-4">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${task.status === "completed" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                      {task.status}
                    </span>
                  </td>
                  <td className="py-3 whitespace-nowrap">{formatDateTime(task.completed_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  )
}

export function AdminTaskFeed({ api }: { api: ConsoleApi }) {
  const [tasks, setTasks] = useState<StaffTask[] | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const rows = await api.getAllStaffTasks()
        if (active) setTasks(rows)
      } catch {
        if (active) setTasks([])
      }
    })()
    return () => { active = false }
  }, [api])

  return (
    <SectionCard title="Staff activity" help="Latest to-dos created by staff across all hospitals.">
      {tasks === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">No staff tasks yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-4">Hospital</th>
                <th className="py-2 pr-4">Staff member</th>
                <th className="py-2 pr-4">Task</th>
                <th className="py-2 pr-4">Due</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id} className="border-b border-border align-top last:border-0">
                  <td className="py-3 pr-4 font-medium">{task.hospital_name}</td>
                  <td className="py-3 pr-4">
                    <p>{task.staff_name}</p>
                    <p className="text-xs text-muted-foreground">{task.staff_email || "no email"}</p>
                  </td>
                  <td className="py-3 pr-4">
                    <p className="font-medium">{task.title}</p>
                    {task.notes && <p className="text-xs text-muted-foreground">{task.notes}</p>}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">{formatDateTime(task.due_at)}</td>
                  <td className="py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${task.status === "completed" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                      {task.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  )
}

export function EventManager({ ctx, api }: { ctx: ConsoleContext; api: HospitalConsoleApi }) {
  const [events, setEvents] = useState<StaffEvent[] | null>(null)
  const [title, setTitle] = useState("")
  const [notes, setNotes] = useState("")
  const [startsAt, setStartsAt] = useState("")
  const [endsAt, setEndsAt] = useState("")

  const load = useCallback(async () => {
    setEvents(await api.getEvents())
  }, [api])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        await load()
      } catch {
        if (active) setEvents([])
      }
    })()
    return () => { active = false }
  }, [load])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim() || !startsAt) return
    const ok = await ctx.runAction(
      () => api.createEvent({
        title: title.trim(),
        notes: notes.trim() || undefined,
        starts_at: new Date(startsAt).toISOString(),
        ends_at: endsAt ? new Date(endsAt).toISOString() : undefined,
      }, ctx.csrf),
      "Event created.",
    )
    if (ok) {
      setTitle("")
      setNotes("")
      setStartsAt("")
      setEndsAt("")
      await load()
    }
  }

  const remove = async (eventId: string) => {
    const ok = await ctx.runAction(() => api.deleteEvent(eventId, ctx.csrf), "Event deleted.")
    if (ok) await load()
  }

  return (
    <SectionCard title="Hospital events" help="Events appear in the staff portal's upcoming list for everyone in this hospital.">
      <form onSubmit={(event) => void submit(event)} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
          </Field>
          <Field label="Notes (optional)">
            <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
          </Field>
          <Field label="Starts">
            <input className={inputClass} type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
          </Field>
          <Field label="Ends (optional)">
            <input className={inputClass} type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </Field>
        </div>
        <div>
          <button className={buttonClass} type="submit" disabled={!title.trim() || !startsAt}>Add event</button>
        </div>
      </form>
      <div className="mt-5">
        {events === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : events.length === 0 ? (
          <p className="text-sm text-muted-foreground">No events scheduled.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {[...events].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map((event) => (
              <li key={event.id} className="flex items-start justify-between gap-3 py-2.5">
                <div>
                  <p className="font-medium">{event.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(event.starts_at)}{event.ends_at ? ` → ${formatDateTime(event.ends_at)}` : ""}
                    {event.notes ? ` · ${event.notes}` : ""}
                  </p>
                </div>
                <button type="button" className={dangerButtonClass} onClick={() => void remove(event.id)}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  )
}

