import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { roleLabel } from '../lib/format'
import Button from './Button'
import { useToast } from './Toast'

const ROLE_PLURAL = {
  customer: 'customers',
  owner: 'shop owners',
  admin: 'admins',
}

export default function ProtectedRoute({ roles, children }) {
  const { user, loading, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()

  if (loading) {
    return (
      <div className="wrap" style={{ padding: 'var(--s6) 0' }}>
        <div className="card" aria-busy="true" aria-label="Checking your session">
          <div className="sk" style={{ height: 24, width: '40%' }} />
          <div className="sk" style={{ height: 16, width: '70%', marginTop: 16 }} />
          <div className="sk" style={{ height: 16, width: '55%', marginTop: 8 }} />
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    )
  }

  if (roles && !roles.includes(user.role)) {
    if (user.role === 'owner' && roles.includes('customer')) {
      return <Navigate to="/owner" replace />
    }
    if (user.role === 'customer' && roles.includes('owner')) {
      return <Navigate to="/shops" replace />
    }

    const needed = roles.map((r) => ROLE_PLURAL[r] || r).join(' or ')

    const switchAccount = async () => {
      await logout()
      toast('Logged out')
      navigate('/login', { state: { from: location.pathname } })
    }

    return (
      <div className="wrap" style={{ padding: 'var(--s6) 0', maxWidth: 640 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '2.4rem', lineHeight: 1 }} aria-hidden="true">
            🔒
          </div>
          <h2 style={{ marginTop: 'var(--s2)' }}>This area is for {needed}</h2>
          <p className="mut" style={{ marginTop: 'var(--s2)' }}>
            You are signed in as {user.name} ({roleLabel(user.role)}). Switch
            accounts to continue.
          </p>
          <div
            className="row"
            style={{ justifyContent: 'center', marginTop: 'var(--s3)' }}
          >
            <Button variant="violet" onClick={switchAccount}>
              Switch account
            </Button>
            <Button variant="white" to="/shops">
              Find shops
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return children
}
