import { useState, type FormEvent } from "react"
import { roleOptions, serviceNames } from "./constants"
import type { Hospital, PlatformUser, RoleCode, ServiceCode } from "../../types/platform"

interface ServiceRolesSectionProps {
  hospitals: Hospital[]
  users: PlatformUser[]
  activeHospitalId: string | null
  onGrant: (input: { hospital_id: string; user_id: string; service_code: ServiceCode; role_code: RoleCode }) => Promise<boolean>
  onRevoke: (grantId: string) => Promise<boolean>
}

export function ServiceRolesSection({ hospitals, users, activeHospitalId, onGrant, onRevoke }: ServiceRolesSectionProps) {
  const [hospitalId, setHospitalId] = useState(activeHospitalId ?? hospitals[0]?.id ?? "")
  const [userId, setUserId] = useState("")
  const [serviceCode, setServiceCode] = useState<ServiceCode>("meddocs")
  const [roleCode, setRoleCode] = useState<RoleCode>("doctor_nurse")
  const [revokingGrant, setRevokingGrant] = useState<string | null>(null)
  const selectedHospitalId = hospitalId || activeHospitalId || hospitals[0]?.id || ""
  const selectedHospital = hospitals.find((hospital) => hospital.id === selectedHospitalId)
  const availableServices = (Object.entries(serviceNames) as Array<[ServiceCode, string]>)
    .filter(([code]) => selectedHospital?.services.some((service) => service.service_code === code && service.is_enabled))
  const selectedServiceCode = availableServices.some(([code]) => code === serviceCode)
    ? serviceCode
    : availableServices[0]?.[0] ?? ""

  const eligibleUsers = users.filter((user) => user.is_active && user.global_role !== "platform_superadmin")
  const visibleGrants = eligibleUsers.flatMap((user) => (user.memberships[selectedHospitalId]?.grants ?? [])
    .filter((grant) => grant.is_enabled)
    .map((grant) => ({ user, grant })))

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedHospitalId || !userId || !selectedServiceCode) return
    if (await onGrant({ hospital_id: selectedHospitalId, user_id: userId, service_code: selectedServiceCode, role_code: roleCode })) {
      setUserId("")
    }
  }

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>Assign service roles</h2>
          <p className="section-help">Staff need an OIDC account before they appear here. Assign a role for each service in this hospital.</p>
        </div>
      </div>
      {hospitals.length > 0 && eligibleUsers.length > 0 && availableServices.length > 0 ? (
        <form onSubmit={(event) => void submit(event)} className="form-grid">
          <label>Hospital
            <select value={selectedHospitalId} onChange={(event) => setHospitalId(event.target.value)} required>
              {hospitals.map((hospital) => <option value={hospital.id} key={hospital.id}>{hospital.name}</option>)}
            </select>
          </label>
          <label>Staff member
            <select value={userId} onChange={(event) => setUserId(event.target.value)} required>
              <option value="">Select a staff member</option>
              {eligibleUsers.map((user) => <option value={user.id} key={user.id}>{user.display_name} · {user.email || "No email"}</option>)}
            </select>
          </label>
          <label>Service
            <select value={selectedServiceCode} onChange={(event) => setServiceCode(event.target.value as ServiceCode)}>
              {availableServices.map(([code, name]) => <option value={code} key={code}>{name}</option>)}
            </select>
          </label>
          <label>Role
            <select value={roleCode} onChange={(event) => setRoleCode(event.target.value as RoleCode)}>
              {roleOptions.map((role) => <option value={role.value} key={role.value}>{role.label}</option>)}
            </select>
          </label>
          <button className="button" type="submit">Assign service role</button>
        </form>
      ) : (
        <div className="empty">
          {hospitals.length === 0
            ? "Add a hospital before assigning service roles."
            : eligibleUsers.length === 0
              ? "Staff need an active portal account before a service role can be assigned."
              : "Choose at least one service for this hospital before assigning service roles."}
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Staff member</th><th>Service</th><th>Role</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {visibleGrants.map(({ user, grant }) => (
              <tr key={grant.id ?? `${user.id}-${grant.service_code}`}>
                <td>{user.display_name}<small>{user.email || ""}</small></td>
                <td>{serviceNames[grant.service_code]}</td>
                <td className="capitalize">{grant.role_code.replaceAll("_", " ")}</td>
                <td>
                  {grant.id && <button
                    className="button danger small"
                    disabled={revokingGrant === grant.id}
                    onClick={async () => {
                      setRevokingGrant(grant.id ?? null)
                      await onRevoke(grant.id ?? "")
                      setRevokingGrant(null)
                    }}
                  >Revoke</button>}
                </td>
              </tr>
            ))}
            {visibleGrants.length === 0 && <tr><td colSpan={4} className="user-label">No staff service grants for this hospital.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}
