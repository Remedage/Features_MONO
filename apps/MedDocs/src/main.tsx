import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { AlertProvider } from "../../../packages/ui-kit/src/components/alert-toast"
import "./index.css"
import App from "./App.tsx"

// Mount the routed application; the shared light theme comes from ui-kit tokens.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AlertProvider>
      <App />
    </AlertProvider>
  </StrictMode>
)
