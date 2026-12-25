import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

const CUSTOMER_TABS = [
  { to: '/shops', label: 'Shops', icon: '📍' },
  { to: '/order', label: 'Send', icon: '📤' },
  { to: '/orders', label: 'Orders', icon: '🎟' },
]

const OWNER_TABS = [
  { to: '/owner', label: 'Board', icon: '🏪' },
]

export default function MobileTabs() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const tabs = user?.role === 'owner' ? OWNER_TABS : CUSTOMER_TABS

  return (
    <nav
      className="tabs"
      aria-label="Mobile navigation"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}
    >
      {tabs.map((tab) => {
        const active =
          pathname === tab.to ||
          (tab.to !== '/' && pathname.startsWith(`${tab.to}/`))
        return (
          <Link
            key={tab.to}
            to={tab.to}
            className={active ? 'on' : ''}
            aria-current={active ? 'page' : undefined}
          >
            <span aria-hidden="true">{tab.icon}</span>
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
