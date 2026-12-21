import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { firebaseSetupMessage } from '../firebase/firebase'
import { fetchSuperadminSession } from '../lib/superadmin'

export default function SuperadminSignIn({ configured, login, notify, user, logout }) {
  const navigate = useNavigate()
  const [email, setEmail] = useState('officialmablaryyvisuals@gmail.com')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    let signedIn = false
    try {
      const credential = await login(email, password)
      signedIn = true
      await credential.user.getIdToken(true)
      await fetchSuperadminSession()
      notify('Superadmin authentication verified.')
      navigate('/superadmin/dashboard', { replace: true })
    } catch (requestError) {
      setError(requestError.message || 'Superadmin sign-in failed.')
      if (signedIn) {
        try {
          await logout()
        } catch (logoutError) {
          console.error('Unable to clear an unauthorized Superadmin session.', logoutError)
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="superadmin-auth-page">
      <section className="superadmin-auth-card">
        <ShieldCheck size={30} />
        <p className="eyebrow">RESTRICTED ACCESS</p>
        <h1>Superadmin sign in</h1>
        <p>Only the provisioned, verified platform Superadmin can continue.</p>
        {!configured && <p className="superadmin-error">{firebaseSetupMessage}</p>}
        {error && <p className="superadmin-error" role="alert">{error}</p>}
        {user ? (
          <button className="button button-outline" disabled={busy} onClick={logout} type="button">Sign out to switch account</button>
        ) : (
          <form onSubmit={submit}>
            <label>Email<input autoComplete="username" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></label>
            <label>Password<input autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label>
            <button className="button button-primary" disabled={!configured || busy} type="submit">{busy ? 'Checking access…' : 'Sign in securely'}</button>
          </form>
        )}
        <Link to="/">Return to People Connect</Link>
      </section>
    </main>
  )
}
