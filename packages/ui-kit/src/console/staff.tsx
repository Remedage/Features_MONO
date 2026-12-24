import { useMemo, useState, type FormEvent } from "react"
import { allServiceCodes, roleOptions, serviceNames } from "./constants"
import { buttonClass, dangerButtonClass, Field, inputClass, SectionCard, secondaryButtonClass } from "./console-frame"
import type { ConsoleContext } from "./console-frame"
import type { Hospital, Invitation, PlatformUser, RoleCode, ServiceCode } from "./types"

const selectClass = `${inputClass} w-auto min-w-44`

function AddUserForm({ ctx, hospitals, mode, onChanged }: {
  ctx: ConsoleContext
  hospitals: Hospital[]
  mode: "invite" | "dev"
  onChanged: () => Promise<void>
}) {
  const [displayName, setDisplayName] = useState("")
  const [email, setEmail] = useState("")
  const [hospitalId, setHospitalId] = useState(hospitals[0]?.id ?? "")
  const [serviceCode, setServiceCode] = useState<ServiceCode>("ptmanage")
  const [roleCode, setRoleCode] = useState<RoleCode>("doctor_nurse")
  const [createdUserId, setCreatedUserId] = useState<string | null>(null)

  const hospital = hospitals.find((item) => item.id === hospitalId)
  const availableServices = allServiceCodes.filter((code) =>
    hospital?.services.some((service) => service.service_code === code && service.is_enabled))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (mode === "dev") {
      let createdId: string | null = null
      const ok = await ctx.runAction(async () => {
        const user = await ctx.api.createDevUser({ email: email.trim(), display_name: displayName.trim() })
        createdId = user.id
      }, "Local staff account created.")
      if (ok && createdId) {
        setCreatedUserId(createdId)
        setDisplayName("")
        setEmail("")
        await onChanged()
      }
      return
    }
    const invited = await ctx.runAction(
      () => ctx.api.inviteUser({ email: email.trim(), display_name: displayName.trim() }, ctx.csrf),
      "Invitation recorded. The person signs in with Auth0 using this email, then service roles can be assigned.",
    )
    if (invited) {
      setDisplayName("")
      setEmail("")
      await onChanged()
    }
  }

  // For dev mode, immediately place the new account in a hospital with a role.
  const placeDevUser = async () => {
    if (!createdUserId || !hospitalId || !availableServices.includes(serviceCode)) return
    const ok = await ctx.runAction(
      () => ctx.api.grantService({ hospital_id: hospitalId, user_id: createdUserId, service_code: serviceCode, role_code: roleCode }, ctx.csrf),
      "Hospital assignment and service role saved.",
    )
    if (ok) {
      setCreatedUserId(null)
      await onChanged()
    }
  }

  return (
    <SectionCard
      title={mode === "dev" ? "Create a local staff account" : "Invite a staff member"}
      help={mode === "dev"
        ? "Development only — creates an account that signs in through the local session, no Auth0 needed."
        : "The person signs in with Auth0 using this email. Service roles can be assigned after their first verified sign-in."}
    >
      <form onSubmit={(event) => void submit(event)} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <input className={inputClass} value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={160} required />
          </Field>
          <Field label="Email">
            <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={320} required />
          </Field>
        </div>
        <div>
          <button className={buttonClass} type="submit" disabled={!displayName.trim() || !email.trim()}>
            {mode === "dev" ? "Create account" : "Create invitation"}
          </button>
        </div>
      </form>
      {mode === "dev" && createdUserId && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-800">Account created. Assign a hospital and service role:</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <Field label="Hospital">
              <select className={selectClass} value={hospitalId} onChange={(e) => setHospitalId(e.target.value)}>
                {hospitals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Service">
              <select className={selectClass} value={serviceCode} onChange={(e) => setServiceCode(e.target.value as ServiceCode)}>
                {availableServices.map((code) => <option key={code} value={code}>{serviceNames[code]}</option>)}
              </select>
            </Field>
            <Field label="Role">
              <select className={selectClass} value={roleCode} onChange={(e) => setRoleCode(e.target.value as RoleCode)}>
                {roleOptions.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
              </select>
            </Field>
            <div className="flex items-end">
              <button className={buttonClass} type="button" onClick={() => void placeDevUser()}>Assign</button>
            </div>
          </div>
        </div>
      )}
    </SectionCard>
  )
}

function GrantForm({ ctx, hospitals, users, onChanged }: {
  ctx: ConsoleContext
  hospitals: Hospital[]
  users: PlatformUser[]
  onChanged: () => Promise<void>
}) {
  const [hospitalId, setHospitalId] = useState(hospitals[0]?.id ?? "")
  const [userId, setUserId] = useState("")
  const [serviceCode, setServiceCode] = useState<ServiceCode>("ptmanage")
  const [roleCode, setRoleCode] = useState<RoleCode>("doctor_nurse")

  const hospital = hospitals.find((item) => item.id === hospitalId)
  const availableServices = allServiceCodes.filter((code) =>
    hospital?.services.some((service) => service.service_code === code && service.is_enabled))
  const eligibleUsers = users.filter((user) => user.is_active && user.global_role !== "platform_superadmin")
  // Users already assigned to a different hospital cannot receive a new grant.
  const assignableUsers = eligibleUsers.filter((user) => {
    const active = Object.values(user.memberships).some((membership) => membership.is_active)
    if (!active) return true
    return user.memberships[hospitalId]?.is_active === true
  })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!hospitalId || !userId || !serviceCode) return
    const ok = await ctx.runAction(
      () => ctx.api.grantService({ hospital_id: hospitalId, user_id: userId, service_code: serviceCode, role_code: roleCode }, ctx.csrf),
      "Service role assigned.",
    )
    if (ok) setUserId("")
    await onChanged()
  }

  return (
    <SectionCard title="Assign service roles" help="Each staff member can belong to one hospital. Roles are per service: Doctor/Nurse can edit, Admin is view-only.">
      {hospitals.length === 0 || eligibleUsers.length === 0 || availableServices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {hospitals.length === 0
            ? "Register a hospital first."
            : eligibleUsers.length === 0
              ? "No staff accounts exist yet."
              : "Enable at least one service on the selected hospital first."}
        </p>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="grid gap-3 sm:grid-cols-5">
          <Field label="Hospital">
            <select className={selectClass} value={hospitalId} onChange={(e) => { setHospitalId(e.target.value); setUserId("") }}>
              {hospitals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Field>
          <Field label="Staff member">
            <select className={selectClass} value={userId} onChange={(e) => setUserId(e.target.value)} required>
              <option value="">Select…</option>
              {assignableUsers.map((user) => (
                <option key={user.id} value={user.id}>{user.display_name} · {user.email || "no email"}</option>
              ))}
            </select>
          </Field>
          <Field label="Service">
            <select className={selectClass} value={serviceCode} onChange={(e) => setServiceCode(e.target.value as ServiceCode)}>
              {availableServices.map((code) => <option key={code} value={code}>{serviceNames[code]}</option>)}
            </select>
          </Field>
          <Field label="Role">
            <select className={selectClass} value={roleCode} onChange={(e) => setRoleCode(e.target.value as RoleCode)}>
              {roleOptions.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
            </select>
          </Field>
          <div className="flex items-end">
            <button className={buttonClass} type="submit" disabled={!userId}>Assign</button>
          </div>
        </form>
      )}
      {assignableUsers.length === 0 && eligibleUsers.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">All staff already belong to a hospital — remove a membership below before reassigning.</p>
      )}
    </SectionCard>
  )
}

type BusyState = { busy: string | null; act: (key: string, action: () => Promise<unknown>, done: () => Promise<void>) => Promise<void> }

function MembershipList({ user, hospitalNames, ctx, busyState, onChanged }: {
  user: PlatformUser
  hospitalNames: Map<string, string>
  ctx: ConsoleContext
  busyState: BusyState
  onChanged: () => Promise<void>
}) {
  const memberships = Object.values(user.memberships).filter((m) => m.is_active)
  if (memberships.length === 0) return <span className="text-muted-foreground">No hospital</span>
  return (
    <>
      {memberships.map((m) => (
        <div key={m.hospital_id} className="flex items-center gap-2">
          <span>{hospitalNames.get(m.hospital_id) ?? m.hospital_id}</span>
          {!m.is_admin && (
            <button
              type="button"
              className={dangerButtonClass}
              disabled={busyState.busy === `member-${user.id}`}
              onClick={() => void busyState.act(`member-${user.id}`, () => ctx.api.deactivateMembership(m.hospital_id, user.id, ctx.csrf), onChanged)}
            >Remove</button>
          )}
        </div>
      ))}
    </>
  )
}

function GrantList({ user, ctx, busyState, onChanged }: {
  user: PlatformUser
  ctx: ConsoleContext
  busyState: BusyState
  onChanged: () => Promise<void>
}) {
  const grants = Object.values(user.memberships)
    .flatMap((m) => m.grants.filter((g) => g.is_enabled))
  if (grants.length === 0) return <span className="text-muted-foreground">None</span>
  return (
    <>
      {grants.map((grant) => (
        <div key={grant.id ?? grant.service_code} className="flex items-center gap-2">
          <span>{serviceNames[grant.service_code]} · {grant.role_code.replaceAll("_", " ")}</span>
          {grant.id && (
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={busyState.busy === `grant-${grant.id}`}
              onClick={() => void busyState.act(`grant-${grant.id}`, () => ctx.api.revokeService(grant.id ?? "", ctx.csrf), onChanged)}
            >Revoke</button>
          )}
        </div>
      ))}
    </>
  )
}

function StaffLookup({ ctx, hospitals, users, onChanged }: {
  ctx: ConsoleContext
  hospitals: Hospital[]
  users: PlatformUser[]
  onChanged: () => Promise<void>
}) {
  const [query, setQuery] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const hospitalNames = useMemo(() => new Map(hospitals.map((h) => [h.id, h.name])), [hospitals])
  const staffUsers = users.filter((user) => user.is_active && user.global_role !== "platform_superadmin")
  const term = query.trim().toLowerCase()
  const matches = term
    ? staffUsers.filter((user) =>
        user.display_name.toLowerCase().includes(term) || (user.email ?? "").toLowerCase().includes(term)).slice(0, 10)
    : []

  const act = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key)
    try {
      const ok = await ctx.runAction(action, "Done.")
      if (ok) await onChanged()
    } finally {
      setBusy(null)
    }
  }
  const busyState: BusyState = { busy, act: (key, action) => act(key, action) }

  return (
    <SectionCard title="Look up a staff account" help="Search by name or email to inspect one staff member's hospital and service roles.">
      <input
        className={`${inputClass} max-w-md`}
        type="search"
        placeholder="Search staff by name or email…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {term && matches.length === 0 && (
        <p className="mt-4 text-sm text-muted-foreground">No staff account matches “{query.trim()}”.</p>
      )}
      <div className="mt-4 grid gap-3">
        {matches.map((user) => (
          <div key={user.id} className="rounded-lg border border-border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{user.display_name}</p>
                <p className="text-xs text-muted-foreground">{user.email || "no email"}</p>
              </div>
              <span className="text-xs text-muted-foreground">{user.email_verified ? "Verified email" : "Unverified email"}</span>
            </div>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hospital</dt>
                <dd className="mt-1"><MembershipList user={user} hospitalNames={hospitalNames} ctx={ctx} busyState={busyState} onChanged={onChanged} /></dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Service roles</dt>
                <dd className="mt-1"><GrantList user={user} ctx={ctx} busyState={busyState} onChanged={onChanged} /></dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    </SectionCard>
  )
}

export function StaffDirectory({ ctx, hospitals, users, invitations, mode, showGrants = true, devTools = false, onChanged }: {
  ctx: ConsoleContext
  hospitals: Hospital[]
  users: PlatformUser[]
  invitations: Invitation[]
  mode: "invite" | "dev" | "lookup"
  showGrants?: boolean
  devTools?: boolean
  onChanged: () => Promise<void>
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const hospitalNames = useMemo(() => new Map(hospitals.map((h) => [h.id, h.name])), [hospitals])
  const staffUsers = users.filter((user) => user.is_active && user.global_role !== "platform_superadmin")

  const act = async (key: string, action: () => Promise<unknown>, done: () => Promise<void>) => {
    setBusy(key)
    try {
      const ok = await ctx.runAction(action, "Done.")
      if (ok) await done()
    } finally {
      setBusy(null)
    }
  }

  const devLogin = async (userId: string) => {
    setBusy(`login-${userId}`)
    try {
      await ctx.api.devSession(userId)
      const session = await ctx.api.getSession()
      const destination = session.hospital_admin && session.hospital_console_url
        ? session.hospital_console_url
        : session.portal_url || "/"
      window.location.assign(destination)
    } catch {
      setBusy(null)
    }
  }

  if (mode === "lookup") {
    return <StaffLookup ctx={ctx} hospitals={hospitals} users={users} onChanged={onChanged} />
  }

  const busyState: BusyState = { busy, act: (key, action, done) => act(key, action, done) }

  return (
    <>
      <AddUserForm ctx={ctx} hospitals={hospitals} mode={mode} onChanged={onChanged} />
      {devTools && mode !== "dev" && (
        <AddUserForm ctx={ctx} hospitals={hospitals} mode="dev" onChanged={onChanged} />
      )}
      {mode === "invite" && invitations.length > 0 && (
        <SectionCard title="Pending invitations" help="Waiting for the person's first Auth0 sign-in.">
          <ul className="divide-y divide-border text-sm">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex items-center justify-between py-2">
                <span>{invitation.display_name} <span className="text-muted-foreground">· {invitation.email}</span></span>
                <span className="text-xs text-muted-foreground">expires {new Date(invitation.expires_at).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      {showGrants && <GrantForm ctx={ctx} hospitals={hospitals} users={users} onChanged={onChanged} />}
      <SectionCard title="Staff accounts" help="One hospital per staff member. Removing a hospital membership also disables its service roles.">
        {staffUsers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No staff accounts yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-4">Staff member</th>
                  <th className="py-2 pr-4">Hospital</th>
                  <th className="py-2 pr-4">Service roles</th>
                  <th className="py-2" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {staffUsers.map((user) => (
                  <tr key={user.id} className="border-b border-border align-top last:border-0">
                    <td className="py-3 pr-4">
                      <p className="font-medium">{user.display_name}</p>
                      <p className="text-xs text-muted-foreground">{user.email || "no email"}</p>
                    </td>
                    <td className="py-3 pr-4"><MembershipList user={user} hospitalNames={hospitalNames} ctx={ctx} busyState={busyState} onChanged={onChanged} /></td>
                    <td className="py-3 pr-4"><GrantList user={user} ctx={ctx} busyState={busyState} onChanged={onChanged} /></td>
                    <td className="py-3 text-right">
                      {(mode === "dev" || devTools) && (
                        <button
                          type="button"
                          className={secondaryButtonClass}
                          disabled={busy === `login-${user.id}`}
                          onClick={() => void devLogin(user.id)}
                        >Sign in as</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </>
  )
}
