import type { PortalMessage } from "../types/platform"

interface StatusMessageProps {
  message: PortalMessage | null
}

export function StatusMessage({ message }: StatusMessageProps) {
  if (!message) return null
  return <p className={`status status-${message.tone}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>
}
