import type { Dispatch, SetStateAction } from 'react'
import type { Workspace } from '../../api/client.ts'
import { TIME_ZONES } from '../../api/schedule.ts'

type ScheduleHeaderProps = {
  search: string
  onSearchChange: Dispatch<SetStateAction<string>>
  timeZone: string
  onTimeZoneChange: Dispatch<SetStateAction<string>>
  workspaces: Workspace[]
  activeWorkspaceId: string
  onWorkspaceChange: (workspaceId: string) => void
  onManageWorkspace: () => void
}

export function ScheduleHeader({
  search,
  onSearchChange,
  timeZone,
  onTimeZoneChange,
  workspaces,
  activeWorkspaceId,
  onWorkspaceChange,
  onManageWorkspace,
}: ScheduleHeaderProps) {
  return (
    <header className="topbar">
      <div className="header-workspace">
        <label className="workspace-picker">
          <span>Calendar</span>
          <select aria-label="Active calendar" value={activeWorkspaceId} onChange={(event) => onWorkspaceChange(event.target.value)}>
            {workspaces.map((workspace) => <option value={workspace.id} key={workspace.id}>{workspace.name}</option>)}
          </select>
        </label>
        <button type="button" className="workspace-manage-button" onClick={onManageWorkspace}>Members</button>
      </div>
      <div className="topbar-actions">
        <label className="search-box">
          <span aria-hidden="true">⌕</span>
          <input aria-label="Search schedule" placeholder="Patient or appointment" value={search} onChange={(event) => onSearchChange(event.target.value)} />
        </label>
        <div className="timezone-picker">
          <span aria-hidden="true">◷</span>
          <select aria-label="Display time zone" value={timeZone} onChange={(event) => onTimeZoneChange(event.target.value)}>
            {TIME_ZONES.map((zone) => <option value={zone.value} key={zone.value}>{zone.label}</option>)}
          </select>
        </div>
      </div>
    </header>
  )
}
