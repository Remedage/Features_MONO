import { useState, type FormEvent } from "react"
import type { Invitation } from "../../types/platform"

interface InvitationsSectionProps {
  invitations: Invitation[]
  onInvite: (input: { display_name: string; email: string }) => Promise<boolean>
}

export function InvitationsSection({ invitations, onInvite }: InvitationsSectionProps) {
  const [displayName, setDisplayName] = useState("")
  const [email, setEmail] = useState("")

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (await onInvite({ display_name: displayName, email })) {
      setDisplayName("")
      setEmail("")
    }
  }

  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2>Invite a staff member</h2>
          <p className="section-help">The person signs in with Auth0 using this email. After their first verified sign-in, assign service roles below.</p>
        </div>
      </div>
      <form onSubmit={(event) => void submit(event)} className="form-grid">
        <label>Full name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={160} required /></label>
        <label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" maxLength={320} required /></label>
        <button className="button" type="submit">Create account</button>
      </form>
      <p className="status">Invitations do not create Auth0 accounts or send email. Have the person sign up in Auth0 with this email, then they can sign in here.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Pending invitation</th><th>Expires</th><th>Status</th></tr></thead>
          <tbody>
            {invitations.map((invitation) => (
              <tr key={invitation.id}>
                <td>{invitation.display_name}<small>{invitation.email}</small></td>
                <td>{new Date(invitation.expires_at).toLocaleDateString()}</td>
                <td>Waiting for first sign-in</td>
              </tr>
            ))}
            {invitations.length === 0 && <tr><td colSpan={3} className="user-label">No pending invitations.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}
