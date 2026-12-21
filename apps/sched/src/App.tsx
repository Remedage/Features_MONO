import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import Home from './pages/home.tsx'
import Login from './pages/login.tsx'
import Invite from './pages/invite.tsx'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/invite" element={<Invite />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
