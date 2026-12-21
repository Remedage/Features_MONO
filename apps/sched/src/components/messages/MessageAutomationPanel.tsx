import { useEffect, useState, type FormEvent } from 'react'
import { api, type MessageDelivery, type ReminderSettings } from '../../api/client.ts'

function formatScheduledAt(delivery: MessageDelivery) {
  const zone = delivery.timeZone ?? 'UTC'
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: zone,
      timeZoneName: 'short',
    }).format(new Date(delivery.scheduledAt))
  } catch {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(delivery.scheduledAt))
  }
}

function statusLabel(status: MessageDelivery['status']) {
  return status[0].toUpperCase() + status.slice(1)
}

export function MessageAutomationPanel() {
  const [settings, setSettings] = useState<ReminderSettings | null>(null)
  const [deliveries, setDeliveries] = useState<MessageDelivery[]>([])
  const [automationEnabled, setAutomationEnabled] = useState(false)
  const [leadHours, setLeadHours] = useState(24)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([api.getReminderSettings(), api.listMessageDeliveries()])
      .then(([nextSettings, nextDeliveries]) => {
        if (!active) return
        setSettings(nextSettings)
        setAutomationEnabled(nextSettings.automationEnabled)
        setLeadHours(nextSettings.leadHours)
        setDeliveries(nextDeliveries)
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Messaging settings could not be loaded.')
      })
      .finally(() => { if (active) setIsLoading(false) })
    return () => { active = false }
  }, [])

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setIsSaving(true)
    try {
      const updated = await api.updateReminderSettings({ automationEnabled, leadHours })
      const latestDeliveries = await api.listMessageDeliveries()
      setSettings(updated)
      setAutomationEnabled(updated.automationEnabled)
      setLeadHours(updated.leadHours)
      setDeliveries(latestDeliveries)
      setNotice(updated.automationEnabled ? 'Email reminders are enabled.' : 'Email reminders are paused.')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Messaging settings could not be saved.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className="message-automation-panel" aria-labelledby="message-automation-title">
      <header className="message-automation-heading">
        <div><span className="day-view-eyebrow">AUTOMATED REMINDERS</span><h3 id="message-automation-title">Email delivery</h3></div>
        <span className={settings?.automationEnabled ? 'automation-state enabled' : 'automation-state'}>
          {settings?.automationEnabled ? 'Enabled' : 'Paused'}
        </span>
      </header>
      <p className="message-automation-copy">Send a generic appointment reminder to patients who have an email address and recorded consent. Reminders use each event’s time zone.</p>

      {settings && !settings.deliveryReady && (
        <div className="message-resources-note" role="note">
          <strong>Resources needed to send email</strong>
          <ul>{settings.resourcesNeeded.map((resource) => <li key={resource}>{resource}</li>)}</ul>
          <span>Set these on the backend, then start the reminder worker.</span>
        </div>
      )}

      <form className="message-automation-form" onSubmit={saveSettings}>
        <label className="message-automation-toggle">
          <input
            type="checkbox"
            checked={automationEnabled}
            onChange={(event) => setAutomationEnabled(event.target.checked)}
            disabled={isLoading || isSaving || (!settings?.deliveryReady && !settings?.automationEnabled)}
          />
          <span>Enable email reminders</span>
        </label>
        <label className="message-lead-time">
          <span>Send before appointment</span>
          <div><input type="number" min={1} max={720} value={leadHours} onChange={(event) => setLeadHours(Number(event.target.value))} disabled={isLoading || isSaving} /><span>hours</span></div>
        </label>
        <button className="primary-button" type="submit" disabled={isLoading || isSaving || leadHours < 1 || leadHours > 720}>
          {isSaving ? 'Saving…' : 'Save settings'}
        </button>
      </form>
      {error && <p className="message-automation-error" role="alert">{error}</p>}
      {notice && <p className="message-automation-notice" role="status">{notice}</p>}

      <div className="message-delivery-list">
        <div className="message-delivery-list-heading"><h4>Recent reminders</h4><span>{deliveries.length}</span></div>
        {deliveries.length ? deliveries.slice(0, 8).map((delivery) => (
          <div className="message-delivery-row" key={delivery.id}>
            <span className="message-delivery-recipient">{delivery.patientDisplayName}<small>{delivery.channel} · {formatScheduledAt(delivery)}</small></span>
            <span className={`message-delivery-status status-${delivery.status}`}>{statusLabel(delivery.status)}</span>
          </div>
        )) : <p className="message-delivery-empty">No reminders have been queued.</p>}
      </div>
    </section>
  )
}
