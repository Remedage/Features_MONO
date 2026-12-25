import { useEffect, useState } from "react"
import { platformApi } from "../../api/platform"
import type { PortalSession, StaffEvent, StaffTask } from "../../types/platform"

interface EventsListProps {
  session: PortalSession
}

interface TimelineItem {
  kind: "event" | "task"
  title: string
  notes: string | null
  at: string
  end: string | null
}

function formatWhen(value: string): string {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

export function EventsList({ session }: EventsListProps) {
  const [items, setItems] = useState<TimelineItem[] | null>(null)

  useEffect(() => {
    if (!session.active_hospital) return
    let active = true
    void (async () => {
      try {
        const [events, tasks] = await Promise.all([
          platformApi.getEvents(),
          platformApi.getTasks(false),
        ])
        if (!active) return
        const now = Date.now()
        const timeline: TimelineItem[] = [
          ...events.map((event: StaffEvent) => ({
            kind: "event" as const,
            title: event.title,
            notes: event.notes,
            at: event.starts_at,
            end: event.ends_at,
          })),
          ...tasks
            .filter((task: StaffTask) => task.due_at)
            .map((task: StaffTask) => ({
              kind: "task" as const,
              title: `Task due: ${task.title}`,
              notes: task.notes,
              at: task.due_at as string,
              end: null,
            })),
        ]
        setItems(
          timeline
            .filter((item) => new Date(item.at).getTime() >= now - 24 * 60 * 60 * 1000)
            .sort((a, b) => a.at.localeCompare(b.at))
            .slice(0, 20),
        )
      } catch {
        if (active) setItems([])
      }
    })()
    return () => { active = false }
  }, [session.active_hospital])

  if (!session.active_hospital) return null

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>Upcoming</h2>
          <p className="section-help">Hospital events and your task due dates for {session.active_hospital.name}.</p>
        </div>
      </div>
      {items === null ? (
        <div className="empty">Loading…</div>
      ) : items.length === 0 ? (
        <div className="empty">Nothing scheduled — hospital events and task due dates will appear here.</div>
      ) : (
        <ul className="timeline-list">
          {items.map((item, index) => (
            <li key={`${item.kind}-${item.at}-${index}`} className="timeline-item">
              <span className={`timeline-dot timeline-dot-${item.kind}`} aria-hidden="true" />
              <div>
                <p className="timeline-title">{item.title}</p>
                <p className="timeline-meta">
                  {formatWhen(item.at)}{item.end ? ` → ${formatWhen(item.end)}` : ""}
                  {item.notes ? ` · ${item.notes}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
