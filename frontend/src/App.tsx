import { lazy } from 'react'
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'
import Layout from './components/Layout'
import { STANDALONE } from './lib/api'
import { useTheme } from './lib/theme'
import { useProfile } from './lib/profile'
import SignIn from './components/SignIn'

// Hash routes work on any static host (e.g. a shared link) with no server rewrites.
const Router = STANDALONE ? HashRouter : BrowserRouter
// Each page is its own chunk, downloaded the first time it is opened.
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Dataset = lazy(() => import('./pages/Dataset'))
const Explorer = lazy(() => import('./pages/Explorer'))
const Performance = lazy(() => import('./pages/Performance'))
const Predict = lazy(() => import('./pages/Predict'))
const Settings = lazy(() => import('./pages/Settings'))

export default function App() {
  const { theme } = useTheme()
  const profile = useProfile()
  const toaster = <Toaster theme={theme} position="bottom-right" richColors closeButton toastOptions={{ style: { fontFamily: 'Inter, sans-serif', borderRadius: 14 } }} />
  if (!profile.signedIn) return <>{<SignIn />}{toaster}</>
  return (
    <Router>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="sessions" element={<Explorer />} />
          <Route path="predict" element={<Predict />} />
          <Route path="performance" element={<Performance />} />
          <Route path="misclassified" element={<MisclassifiedRedirect />} />
          <Route path="dataset" element={<Dataset />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      {toaster}
    </Router>
  )
}

function MisclassifiedRedirect() {
  const { search } = useLocation()
  const p = new URLSearchParams(search); p.set('tab', 'misclassified')
  return <Navigate to={`/performance?${p}`} replace />
}
