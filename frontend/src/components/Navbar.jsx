import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { roleLabel } from '../lib/format'
import Button from './Button'
import Chip from './Chip'
import { useToast } from './Toast'

const GUEST_LINKS = [
  { to: '/shops', label: 'Find shops', hide: true },
  { to: '/order', label: 'Send a file', hide: true },
  { to: '/owner', label: 'For shops', hide: true },
]

const CUSTOMER_LINKS = [
  { to: '/shops', label: 'Find shops', hide: true },
  { to: '/order', label: 'Send a file', hide: true },
  { to: '/orders', label: 'My orders', hide: true },
]

const OWNER_LINKS = [
  { to: '/owner', label: 'Owner board', hide: true },
]

export default function Navbar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()

  const links =
    user?.role === 'owner'
      ? OWNER_LINKS
      : user
      ? CUSTOMER_LINKS
      : GUEST_LINKS

  const handleLogout = async () => {
    await logout()
    toast('Logged out')
    navigate('/')
  }

  return (
    <nav className="nav" aria-label="Main">
      <div className="wrap">
        <Link className="logo" to="/">
          <span className="mark" aria-hidden="true">
            🖨
          </span>
          PrettyPrint
        </Link>

        <div className="links">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) =>
                `${link.hide ? 'h' : ''} ${isActive ? 'on' : ''}`.trim()
              }
            >
              {link.label}
            </NavLink>
          ))}

          {user ? (
            <>
              <Chip color="v" className="user-chip" title={roleLabel(user.role)}>
                {user.name}
              </Chip>
              <Button variant="white" size="small" onClick={handleLogout}>
                Log out
              </Button>
            </>
          ) : (
            <Button size="small" to="/login">
              Log in
            </Button>
          )}
        </div>
      </div>
    </nav>
  )
}
