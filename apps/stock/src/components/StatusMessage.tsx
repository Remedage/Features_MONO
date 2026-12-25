import type { StockMessage } from "../types"

export function StatusMessage({ message }: { message: StockMessage | null }) {
  if (!message) return null
  return <p className={`status status-${message.tone}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>
}
