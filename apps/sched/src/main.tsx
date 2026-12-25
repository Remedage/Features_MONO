import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AlertProvider } from '../../../packages/ui-kit/src/components/alert-toast'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AlertProvider>
      <App />
    </AlertProvider>
  </StrictMode>,
)
