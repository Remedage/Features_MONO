import { useCallback, useEffect, useState, type FormEvent } from "react"
import { platformApi } from "../../api/platform"
import type { PortalSession, StaffTask } from "../../types/platform"

interface TasksBoardProps {
  session: PortalSession
  runAction: (action: () => Promise<unknown>, successMessage: string) => Promise<boolean>
}

function formatDue(value: string | null): string {
  if (!value) return ""
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

export function TasksBoard({ session, runAction }: TasksBoardProps) {
  const [tasks, setTasks] = useState<StaffTask[] | null>(null)
  const [showCompleted, setShowCompleted] = useState(false)
  const [title, setTitle] = useState("")
  const [notes, setNotes] = useState("")
  const [dueAt, setDueAt] = useState("")

  const load = useCallback(async () => {
    try {
      setTasks(await platformApi.getTasks(true))
    } catch {
      setTasks([])
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const rows = await platformApi.getTasks(true)
        if (active) setTasks(rows)
      } catch {
        if (active) setTasks([])
      }
    })()
    return () => { active = false }
  }, [])

  const visible = (tasks ?? []).filter((task) => showCompleted || task.status === "open")

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) return
    const ok = await runAction(
      () => platformApi.createTask(
        { title: title.trim(), notes: notes.trim() || undefined, due_at: dueAt ? new Date(dueAt).toISOString() : undefined },
        session.csrf_token,
      ),
      "Task added.",
    )
    if (ok) {
      setTitle("")
      setNotes("")
      setDueAt("")
      await load()
    }
  }

  const complete = async (task: StaffTask) => {
    const ok = await runAction(
      () => platformApi.updateTask(task.id, { status: "completed" }, session.csrf_token),
      "Task completed.",
    )
    if (ok) await load()
  }

  const reopen = async (task: StaffTask) => {
    const ok = await runAction(
      () => platformApi.updateTask(task.id, { status: "open" }, session.csrf_token),
      "Task reopened.",
    )
    if (ok) await load()
  }

  const remove = async (task: StaffTask) => {
    const ok = await runAction(
      () => platformApi.deleteTask(task.id, session.csrf_token),
      "Task deleted.",
    )
    if (ok) await load()
  }

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>My tasks</h2>
          <p className="section-help">Personal to-dos for {session.active_hospital?.name ?? "your hospital"}. Visible to your hospital administrator.</p>
        </div>
        <label className="checklist" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
          <input type="checkbox" checked={showCompleted} onChange={(e) => setShowCompleted(e.target.checked)} />
          Show completed
        </label>
      </div>
      <form onSubmit={(event) => void submit(event)} className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", marginBottom: 16 }}>
        <input placeholder="Task title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
        <input placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
        <input type="datetime-local" aria-label="Due date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
        <button className="button" type="submit" disabled={!title.trim()}>Add task</button>
      </form>
      {tasks === null ? (
        <div className="empty">Loading tasks…</div>
      ) : visible.length === 0 ? (
        <div className="empty">{tasks.length === 0 ? "No tasks yet — add your first to-do above." : "No open tasks."}</div>
      ) : (
        <ul className="task-list">
          {visible.map((task) => (
            <li key={task.id} className={task.status === "completed" ? "task-item task-done" : "task-item"}>
              <div className="task-body">
                <p className="task-title">{task.title}</p>
                {task.notes && <p className="task-notes">{task.notes}</p>}
                <p className="task-meta">
                  {task.due_at && <>Due {formatDue(task.due_at)}</>}
                  {task.completed_at && <> · Done {formatDue(task.completed_at)}</>}
                </p>
              </div>
              <div className="task-actions">
                {task.status === "open" ? (
                  <button className="button small secondary" type="button" onClick={() => void complete(task)}>Done</button>
                ) : (
                  <button className="button small secondary" type="button" onClick={() => void reopen(task)}>Reopen</button>
                )}
                <button className="button small danger" type="button" onClick={() => void remove(task)}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
