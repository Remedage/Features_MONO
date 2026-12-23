import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import "../../../packages/ui-kit/src/theme.css"
import "./styles/portal.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
