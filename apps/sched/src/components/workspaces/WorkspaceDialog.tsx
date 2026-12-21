import { useEffect, useState, type FormEvent } from 'react'
import { api, type Workspace, type WorkspaceMember } from '../../api/client.ts'

type WorkspaceDialogProps = {
  workspace: Workspace
  onClose: () => void
  onWorkspaceRenamed: (workspace: Workspace) => void
}

export function WorkspaceDialog({ workspace, onClose, onWorkspaceRenamed }: WorkspaceDialogProps) {
  const [name, setName] = useState(workspace.name)
  const [members, setMembers] = useState<WorkspaceMember[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteUrl, setInviteUrl] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [removingMemberId, setRemovingMemberId] = useState('')

  useEffect(() => {
    let active = true
    api.listWorkspaceMembers()
      .then((nextMembers) => { if (active) setMembers(nextMembers) })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Workspace members could not be loaded.') })
    return () => { active = false }
  }, [])

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setIsSaving(true)
    try {
      const updated = await api.renameWorkspace(name.trim())
      setName(updated.name)
      onWorkspaceRenamed(updated)
      setNotice('Workspace name saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Workspace name could not be saved.')
    } finally {
      setIsSaving(false)
    }
  }

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setIsSaving(true)
    try {
      const invitation = await api.createWorkspaceInvitation(inviteEmail.trim())
      setInviteUrl(new URL(`/invite?token=${encodeURIComponent(invitation.token)}`, window.location.origin).toString())
      setInviteEmail('')
      setNotice(`Invitation link created for ${invitation.email}. It expires in seven days.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Invitation could not be created.')
    } finally {
      setIsSaving(false)
    }
  }

  async function copyInvitation() {
    if (!inviteUrl) return
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setNotice('Invitation link copied.')
    } catch {
      setNotice('Select and copy the invitation link below.')
    }
  }

  async function removeMember(member: WorkspaceMember) {
    if (!window.confirm(`Remove ${member.email} from this workspace?`)) return
    setError('')
    setNotice('')
    setRemovingMemberId(member.id)
    try {
      await api.removeWorkspaceMember(member.id)
      setMembers((current) => current.filter((item) => item.id !== member.id))
      setNotice(`${member.email} was removed from the workspace.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Workspace member could not be removed.')
    } finally {
      setRemovingMemberId('')
    }
  }

  return (
    <div className="workspace-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="workspace-dialog" role="dialog" aria-modal="true" aria-labelledby="workspace-dialog-title">
        <header className="workspace-dialog-header">
          <div><span className="modal-eyebrow">SHARED CALENDAR</span><h2 id="workspace-dialog-title">Workspace settings</h2></div>
          <button className="modal-close" aria-label="Close workspace settings" onClick={onClose}>×</button>
        </header>

        {workspace.role === 'owner' ? (
          <form className="workspace-name-form" onSubmit={saveName}>
            <label className="form-field"><span>Calendar name</span><input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <button className="primary-button" type="submit" disabled={isSaving || name.trim() === workspace.name}>{isSaving ? 'Saving…' : 'Save name'}</button>
          </form>
        ) : (
          <p className="workspace-owner-note">Owned by {workspace.ownerEmail}. Ask the owner to invite or remove team members.</p>
        )}

        <div className="workspace-members-heading"><h3>Members</h3><span>{members.length}</span></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <ul className="workspace-member-list">
          {members.map((member) => (
            <li key={member.id}>
              <span>{member.email}</span>
              <span className="workspace-member-actions">
                <span className="workspace-role">{member.role === 'owner' ? 'Owner' : 'Member'}</span>
                {workspace.role === 'owner' && member.role !== 'owner' && <button type="button" className="workspace-remove-button" disabled={Boolean(removingMemberId)} onClick={() => removeMember(member)}>{removingMemberId === member.id ? 'Removing…' : 'Remove'}</button>}
              </span>
            </li>
          ))}
        </ul>

        {workspace.role === 'owner' && (
          <form className="workspace-invite-form" onSubmit={createInvitation}>
            <label className="form-field"><span>Invite a teammate</span><input required type="email" maxLength={320} placeholder="name@example.com" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} /></label>
            <button className="primary-button" type="submit" disabled={isSaving || !inviteEmail.trim()}>{isSaving ? 'Creating…' : 'Create invite link'}</button>
            <p className="workspace-invite-help">The link lets the invited email create an account or join an existing account. Share it through your approved channel.</p>
            {inviteUrl && <div className="workspace-invite-link"><input readOnly aria-label="Workspace invitation link" value={inviteUrl} onFocus={(event) => event.currentTarget.select()} /><button className="text-button" type="button" onClick={copyInvitation}>Copy link</button></div>}
          </form>
        )}
        {notice && <p className="workspace-notice" role="status">{notice}</p>}
      </section>
    </div>
  )
}
