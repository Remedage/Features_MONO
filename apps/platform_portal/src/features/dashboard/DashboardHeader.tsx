import type { ChangeEvent } from "react"
import type { PortalSession } from "../../types/platform"

interface DashboardHeaderProps {
  session: PortalSession
  onHospitalChange: (hospitalId: string) => void
  onSignOut: () => void
}

export function DashboardHeader({ session, onHospitalChange, onSignOut }: DashboardHeaderProps) {
  const isSuperadmin = session.user.global_role === "platform_superadmin"
  const changeHospital = (event: ChangeEvent<HTMLSelectElement>) => onHospitalChange(event.target.value)

  return (
    <section className="dashboard-heading">
      <div>
        <p className="eyebrow">{isSuperadmin ? "Platform administration" : "Hospital workspace"}</p>
        <h1>{session.active_hospital ? `${session.active_hospital.name} staff portal` : "Staff portal"}</h1>
        <p className="lead">{session.user.display_name} · Choose an enabled service to continue.</p>
      </div>
      <div className="heading-actions">
        {session.hospitals.length > 1 && <>
          <label className="visually-hidden" htmlFor="active-hospital">Active hospital</label>
          <select id="active-hospital" value={session.active_hospital?.id ?? ""} onChange={changeHospital} aria-label="Active hospital">
            {session.hospitals.map((hospital) => <option value={hospital.id} key={hospital.id}>{hospital.name}</option>)}
          </select>
        </>}
        <button className="button secondary" type="button" onClick={onSignOut}>Sign out</button>
      </div>
    </section>
  )
}
