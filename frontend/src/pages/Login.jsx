import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import Button from '../components/Button'
import Input from '../components/Input'
import Seg from '../components/Seg'
import Select from '../components/Select'
import { useToast } from '../components/Toast'
import { useAuth } from '../context/AuthContext'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{8,72}$/

function homeFor(role) {
  return role === 'owner' ? '/owner' : '/shops'
}

function destinationFor(user, from) {
  if (from) {
    if (from.startsWith('/owner') && user.role === 'owner') return from
    if (
      (from.startsWith('/order') || from.startsWith('/orders')) &&
      user.role === 'customer'
    ) {
      return from
    }
  }
  return homeFor(user.role)
}

export default function Login() {
  const { user, loading, login, signup } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()

  const [tab, setTab] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('customer')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!loading && user) {
      navigate(destinationFor(user, location.state?.from), { replace: true })
    }
  }, [user, loading, navigate, location.state])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitting) return
    setError('')

    const cleanEmail = email.trim()
    if (!EMAIL_RE.test(cleanEmail)) {
      setError('Enter a valid email address.')
      return
    }
    if (!password) {
      setError('Enter your password.')
      return
    }

    if (tab === 'signup') {
      if (!name.trim()) {
        setError('Tell us your name.')
        return
      }
      if (!PASSWORD_RE.test(password)) {
        setError(
          'Password must be 8–72 characters with an uppercase letter, a lowercase letter and a number.'
        )
        return
      }
    }

    setSubmitting(true)
    try {
      if (tab === 'login') {
        const nextUser = await login(cleanEmail, password)
        toast(`Welcome, ${nextUser.name}`)
        navigate(destinationFor(nextUser, location.state?.from), { replace: true })
      } else {
        const nextUser = await signup({
          name: name.trim(),
          email: cleanEmail,
          password,
          role,
        })
        toast(`Welcome, ${nextUser.name}`)
        navigate(homeFor(nextUser.role), { replace: true })
      }
    } catch (err) {
      const message = err.message || 'Something went wrong. Try again.'
      setError(message)
      toast(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="wrap"
      style={{ maxWidth: 480, paddingTop: 56, paddingBottom: 'var(--s6)' }}
    >
      <form className="card f" onSubmit={handleSubmit} noValidate>
        <h2>{tab === 'login' ? 'Welcome back' : 'Create your account'}</h2>

        <Seg
          label="Account action"
          value={tab}
          onChange={(value) => {
            setTab(value)
            setError('')
          }}
          options={[
            { value: 'login', label: 'Log in' },
            { value: 'signup', label: 'Sign up' },
          ]}
        />

        {tab === 'signup' && (
          <Input
            id="nm"
            label="Name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        )}

        <Input
          id="em"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <Input
          id="pw"
          label="Password"
          type="password"
          autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={
            tab === 'signup'
              ? '8+ characters with an uppercase letter, a lowercase letter and a number.'
              : undefined
          }
          required
        />

        {tab === 'signup' && (
          <Select
            id="rl"
            label="I am a"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            options={[
              { value: 'customer', label: 'Customer' },
              { value: 'owner', label: 'Shop owner' },
            ]}
            hint="Shop owners get a shop created automatically."
          />
        )}

        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}

        <Button variant="violet" type="submit" disabled={submitting}>
          {submitting
            ? tab === 'login'
              ? 'Logging in…'
              : 'Creating account…'
            : tab === 'login'
            ? 'Log in'
            : 'Create account'}
        </Button>

        {tab === 'login' && (
          <Link to="/forgot-password" className="mut" style={{ fontWeight: 500 }}>
            Forgot your password?
          </Link>
        )}
      </form>
    </div>
  )
}
