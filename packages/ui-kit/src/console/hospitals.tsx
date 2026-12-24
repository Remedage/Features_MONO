import { useState, type FormEvent } from "react"
import { allServiceCodes, createUrlSlug, serviceDescriptions, serviceNames } from "./constants"
import { buttonClass, Field, inputClass, SectionCard, secondaryButtonClass } from "./console-frame"
import type { ConsoleContext } from "./console-frame"
import type { Hospital, PlatformUser, ServiceCode } from "./types"

export function HospitalCreateForm({ ctx, onCreated }: { ctx: ConsoleContext; onCreated: () => Promise<void> }) {
  const [name, setName] = useState("")
  const [adminName, setAdminName] = useState("")
  const [adminEmail, setAdminEmail] = useState("")
  const [services, setServices] = useState<ServiceCode[]>([])
  const slug = createUrlSlug(name)

  const toggle = (code: ServiceCode, checked: boolean) =>
    setServices((current) => checked ? [...new Set([...current, code])] : current.filter((item) => item !== code))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !slug || services.length === 0) return
    const created = await ctx.runAction(
      () => ctx.api.createHospital({
        name: name.trim(),
        slug,
        enabled_services: services,
        admin_email: adminEmail.trim() || undefined,
        admin_display_name: adminName.trim() || undefined,
      }, ctx.csrf),
      "Hospital registered.",
    )
    if (created) {
      setName("")
      setAdminName("")
      setAdminEmail("")
      setServices([])
      await onCreated()
    }
  }

  return (
    <SectionCard title="Register a hospital" help="The name generates the URL slug. Pick the services this hospital can use.">
      <form onSubmit={(event) => void submit(event)} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hospital name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={160} required />
          </Field>
          <Field label="Generated slug">
            <div className="rounded-lg border border-dashed border-border bg-muted px-3 py-2 font-mono text-sm text-muted-foreground">
              {slug || "Enter a hospital name"}
            </div>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Administrator name (optional)">
            <input className={inputClass} value={adminName} onChange={(e) => setAdminName(e.target.value)} maxLength={160} />
          </Field>
          <Field label="Administrator email (optional)">
            <input className={inputClass} type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} maxLength={320} placeholder="admin@hospital.com" />
          </Field>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">
          The administrator becomes this hospital's single admin account on first sign-in and manages its staff and services.
        </p>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-muted-foreground">Available services</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {allServiceCodes.map((code) => (
              <label key={code} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm has-checked:border-primary has-checked:bg-primary/5">
                <input type="checkbox" checked={services.includes(code)} onChange={(e) => toggle(code, e.target.checked)} />
                <span className="font-medium">{serviceNames[code]}</span>
                <span className="text-xs text-muted-foreground">{serviceDescriptions[code]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <button className={buttonClass} type="submit" disabled={!name.trim() || !slug || services.length === 0}>
            Register hospital
          </button>
        </div>
      </form>
    </SectionCard>
  )
}

export function HospitalServicesCard({ hospital, ctx, users, onChanged, showActivation = true }: {
  hospital: Hospital
  ctx: ConsoleContext
  users?: PlatformUser[]
  onChanged: () => Promise<void>
  showActivation?: boolean
}) {
  const [signInUserId, setSignInUserId] = useState("")
  const [signingIn, setSigningIn] = useState(false)
  const hospitalStaff = (users ?? []).filter((user) =>
    user.is_active &&
    user.global_role !== "platform_superadmin" &&
    user.memberships[hospital.id]?.is_active)
  const canImpersonate = Boolean(ctx.session.dev_tools) && hospitalStaff.length > 0

  const signInAs = async () => {
    if (!signInUserId) return
    setSigningIn(true)
    try {
      await ctx.api.devSession(signInUserId)
      const session = await ctx.api.getSession()
      const destination = session.hospital_admin && session.hospital_console_url
        ? session.hospital_console_url
        : session.portal_url || "/"
      window.location.assign(destination)
    } catch {
      setSigningIn(false)
    }
  }

  const toggle = async (code: ServiceCode, enabled: boolean) => {
    const ok = await ctx.runAction(
      () => ctx.api.updateHospitalService(hospital.id, code, enabled, ctx.csrf),
      `${serviceNames[code]} ${enabled ? "enabled" : "disabled"} for ${hospital.name}.`,
    )
    if (ok) await onChanged()
  }

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">{hospital.name}</p>
          <p className="font-mono text-xs text-muted-foreground">{hospital.slug}</p>
        </div>
        <div className="flex items-center gap-3">
          {canImpersonate && (
            <span className="flex items-center gap-2">
              <select
                className="rounded-lg border border-border bg-background px-2 py-1 text-sm"
                value={signInUserId}
                onChange={(e) => setSignInUserId(e.target.value)}
                aria-label={`Staff member at ${hospital.name}`}
              >
                <option value="">Staff member…</option>
                {hospitalStaff.map((user) => {
                  const isAdmin = user.memberships[hospital.id]?.is_admin === true
                  return (
                    <option key={user.id} value={user.id}>
                      {user.display_name}{isAdmin ? " (admin)" : ""} · {user.email || "no email"}
                    </option>
                  )
                })}
              </select>
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={!signInUserId || signingIn}
                onClick={() => void signInAs()}
              >Sign in as</button>
            </span>
          )}
          {showActivation && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={hospital.is_active}
                onChange={(e) => void ctx.runAction(() => ctx.api.setHospitalActive(hospital.id, e.target.checked, ctx.csrf), `Hospital ${e.target.checked ? "activated" : "deactivated"}.`).then((ok) => { if (ok) void onChanged() })}
              />
              Active
            </label>
          )}
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {allServiceCodes.map((code) => {
          const current = hospital.services.find((service) => service.service_code === code)
          const enabled = current?.is_enabled ?? false
          return (
            <label key={code} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <span>{serviceNames[code]}</span>
              <input type="checkbox" checked={enabled} onChange={(e) => void toggle(code, e.target.checked)} />
            </label>
          )
        })}
      </div>
    </div>
  )
}

export function HospitalDirectory({ ctx, hospitals, users, onChanged, allowCreate = true, showActivation = true }: {
  ctx: ConsoleContext
  hospitals: Hospital[]
  users?: PlatformUser[]
  onChanged: () => Promise<void>
  allowCreate?: boolean
  showActivation?: boolean
}) {
  return (
    <>
      {allowCreate && <HospitalCreateForm ctx={ctx} onCreated={onChanged} />}
      <SectionCard title="Hospitals" help="Feature availability per hospital. Deactivating a hospital blocks all of its staff sessions.">
        {hospitals.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hospitals registered yet.</p>
        ) : (
          <div className="grid gap-3">
            {hospitals.map((hospital) => (
              <HospitalServicesCard key={hospital.id} hospital={hospital} ctx={ctx} users={users} onChanged={onChanged} showActivation={showActivation} />
            ))}
          </div>
        )}
      </SectionCard>
    </>
  )
}
