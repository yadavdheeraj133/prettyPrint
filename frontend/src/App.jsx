import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Lenis from 'lenis'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Cursor from './components/Cursor'
import Footer from './components/Footer'
import MobileTabs from './components/MobileTabs'
import Navbar from './components/Navbar'
import Preloader from './components/Preloader'
import ProtectedRoute from './components/ProtectedRoute'
import { ToastProvider } from './components/Toast'
import { AuthProvider, useAuth } from './context/AuthContext'
import { OrderDraftProvider } from './context/OrderDraftContext'
import { prefersReducedMotion } from './lib/motion'
import { scrollToTop, setLenis } from './lib/scroll'
import ForgotPassword from './pages/ForgotPassword'
import Landing from './pages/Landing'
import Login from './pages/Login'
import MyOrders from './pages/MyOrders'
import NotFound from './pages/NotFound'
import Order from './pages/Order'
import OwnerBoard from './pages/OwnerBoard'
import ResetPassword from './pages/ResetPassword'
import Shops from './pages/Shops'

gsap.registerPlugin(ScrollTrigger)

function SmoothScroll() {
  useEffect(() => {
    if (prefersReducedMotion()) return undefined

    const lenis = new Lenis({
      duration: 1.1,
      smoothWheel: true,
      wheelMultiplier: 1,
    })
    setLenis(lenis)

    const onScroll = () => ScrollTrigger.update()
    lenis.on('scroll', onScroll)

    const onTick = (time) => {
      lenis.raf(time * 1000)
    }
    gsap.ticker.add(onTick)
    gsap.ticker.lagSmoothing(0)

    let alive = true
    const refresh = () => {
      if (alive) ScrollTrigger.refresh()
    }

    if (document.fonts?.ready) {
      document.fonts.ready.then(refresh).catch(() => {})
    }
    window.addEventListener('load', refresh)
    const images = Array.from(document.images || [])
    Promise.all(
      images.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
              img.addEventListener('load', resolve, { once: true })
              img.addEventListener('error', resolve, { once: true })
            })
      )
    ).then(refresh)

    return () => {
      alive = false
      window.removeEventListener('load', refresh)
      gsap.ticker.remove(onTick)
      lenis.off('scroll', onScroll)
      lenis.destroy()
      setLenis(null)
    }
  }, [])

  return null
}

function ScrollManager() {
  const { pathname } = useLocation()

  useEffect(() => {
    scrollToTop(true)
    const timer = window.setTimeout(() => ScrollTrigger.refresh(), 140)
    return () => window.clearTimeout(timer)
  }, [pathname])

  return null
}

function ShopsRoute() {
  const { user, loading } = useAuth()
  if (loading) {
    return <div className="wrap" style={{ padding: 'var(--s6) 0' }} aria-busy="true" />
  }
  if (user?.role === 'owner') {
    return <Navigate to="/owner" replace />
  }
  return <Shops />
}

function AppRoutes() {
  const location = useLocation()

  return (
    <div id="app">
      <ScrollManager />
      <div key={location.pathname} className="pg">
        <Routes location={location}>
          <Route path="/" element={<Landing />} />
          <Route path="/shops" element={<ShopsRoute />} />
          <Route
            path="/order"
            element={
              <ProtectedRoute roles={['customer']}>
                <Order />
              </ProtectedRoute>
            }
          />
          <Route
            path="/orders"
            element={
              <ProtectedRoute roles={['customer']}>
                <MyOrders />
              </ProtectedRoute>
            }
          />
          <Route
            path="/owner"
            element={
              <ProtectedRoute roles={['owner']}>
                <OwnerBoard />
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <ToastProvider>
          <OrderDraftProvider>
            <SmoothScroll />
            <Preloader />
            <Cursor />
            <Navbar />
            <main style={{ minHeight: '62vh' }}>
              <AppRoutes />
            </main>
            <MobileTabs />
            <Footer />
          </OrderDraftProvider>
        </ToastProvider>
      </AuthProvider>
    </HashRouter>
  )
}
