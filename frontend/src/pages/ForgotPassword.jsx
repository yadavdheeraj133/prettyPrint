import { useState } from 'react'
import { Link } from 'react-router-dom'
import { forgotPassword } from '../api/auth'
import Button from '../components/Button'
import Input from '../components/Input'
import { useToast } from '../components/Toast'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ForgotPassword() {
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitting) return
    const clean = email.trim()
    if (!EMAIL_RE.test(clean)) {
      setError('Enter the email you signed up with.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const res = await forgotPassword(clean)
      toast(res?.message || 'Reset link sent if the email exists')
      setSent(true)
    } catch (err) {
      const message = err.message || 'Could not send the reset link.'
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
      {sent ? (
        <div className="card f">
          <div style={{ fontSize: '2.4rem', lineHeight: 1 }} aria-hidden="true">
            📬
          </div>
          <h2>Check your email</h2>
          <p className="mut">
            If an account exists for <b>{email.trim()}</b>, a reset link is on
            its way. The link expires in 15 minutes.
          </p>
          <Button variant="violet" to="/login">
            Back to log in
          </Button>
          <Button variant="white" onClick={() => setSent(false)}>
            Use another email
          </Button>
        </div>
      ) : (
        <form className="card f" onSubmit={handleSubmit} noValidate>
          <h2>Forgot your password?</h2>
          <p className="mut">
            Enter your email and we will send you a link to set a new password.
          </p>

          <Input
            id="fp-email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            error={error}
            onChange={(e) => {
              setEmail(e.target.value)
              if (error) setError('')
            }}
            required
          />

          <Button variant="violet" type="submit" disabled={submitting}>
            {submitting ? 'Sending link…' : 'Send reset link'}
          </Button>

          <Link to="/login" className="mut" style={{ fontWeight: 500 }}>
            Back to log in
          </Link>
        </form>
      )}
    </div>
  )
}
