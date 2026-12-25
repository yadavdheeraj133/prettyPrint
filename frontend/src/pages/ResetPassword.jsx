import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { resetPassword } from '../api/auth'
import Button from '../components/Button'
import Input from '../components/Input'
import { useToast } from '../components/Toast'

const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{8,72}$/

export default function ResetPassword() {
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const token = new URLSearchParams(location.search).get('token') || ''

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const redirectTimer = useRef(null)

  useEffect(
    () => () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current)
    },
    []
  )

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitting) return
    if (!PASSWORD_RE.test(password)) {
      setError(
        'Password must be 8–72 characters with an uppercase letter, a lowercase letter and a number.'
      )
      return
    }
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const res = await resetPassword(token, password)
      toast(res?.message || 'Password reset successfully')
      setDone(true)
      redirectTimer.current = setTimeout(() => {
        navigate('/login', { replace: true })
      }, 1400)
    } catch (err) {
      const message = err.message || 'Could not reset the password.'
      setError(message)
      toast(message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!token) {
    return (
      <div
        className="wrap"
        style={{ maxWidth: 480, paddingTop: 56, paddingBottom: 'var(--s6)' }}
      >
        <div className="card f">
          <div style={{ fontSize: '2.4rem', lineHeight: 1 }} aria-hidden="true">
            🔗
          </div>
          <h2>This reset link is incomplete</h2>
          <p className="mut">
            The link is missing its token. Request a fresh reset email and open
            the newest link.
          </p>
          <Button variant="violet" to="/forgot-password">
            Request a new link
          </Button>
          <Link to="/login" className="mut" style={{ fontWeight: 500 }}>
            Back to log in
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div
      className="wrap"
      style={{ maxWidth: 480, paddingTop: 56, paddingBottom: 'var(--s6)' }}
    >
      {done ? (
        <div className="card f">
          <div style={{ fontSize: '2.4rem', lineHeight: 1 }} aria-hidden="true">
            ✅
          </div>
          <h2>Password updated</h2>
          <p className="mut">
            You can now log in with your new password. Taking you to the login
            page…
          </p>
          <Button variant="violet" to="/login">
            Go to log in
          </Button>
        </div>
      ) : (
        <form className="card f" onSubmit={handleSubmit} noValidate>
          <h2>Set a new password</h2>
          <p className="mut">
            Choose something strong. You will use it the next time you log in.
          </p>

          <Input
            id="rp-pw"
            label="New password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              if (error) setError('')
            }}
            hint="8+ characters with an uppercase letter, a lowercase letter and a number."
            required
          />

          <Input
            id="rp-confirm"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => {
              setConfirm(e.target.value)
              if (error) setError('')
            }}
            required
          />

          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}

          <Button variant="violet" type="submit" disabled={submitting}>
            {submitting ? 'Updating password…' : 'Reset password'}
          </Button>

          <Link to="/login" className="mut" style={{ fontWeight: 500 }}>
            Back to log in
          </Link>
        </form>
      )}
    </div>
  )
}
