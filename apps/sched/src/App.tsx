import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { FeatureNav } from '../../../packages/ui-kit/src/components/feature-nav.tsx'
import { PLATFORM_API_URL } from './api/client.ts'
import Home from './pages/home.tsx'
import Login from './pages/login.tsx'

function App() {
  return (
    <BrowserRouter>
      <FeatureNav platformApiUrl={PLATFORM_API_URL} current="scheduler" />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
