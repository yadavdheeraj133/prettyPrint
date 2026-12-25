import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/index.css'

// Password reset emails link to /reset-password?token=... (no hash).
// Move that URL into the HashRouter before the app boots.
const { pathname, search } = window.location
if (pathname.includes('reset-password') && !window.location.hash) {
  const token = new URLSearchParams(search).get('token')
  if (token) {
    window.history.replaceState(null, '', '/')
    window.location.hash = `#/reset-password?token=${encodeURIComponent(token)}`
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />)
