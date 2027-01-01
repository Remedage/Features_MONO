import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { AlertProvider } from "../../../packages/ui-kit/src/components/alert-toast"
import { App } from "./App"
import "../../../packages/ui-kit/src/theme.css"
import "./styles/lab-report.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AlertProvider>
      <App />
    </AlertProvider>
  </StrictMode>,
)
