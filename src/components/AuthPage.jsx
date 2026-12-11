import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Leaf, LoaderCircle, LockKeyhole } from 'lucide-react'

const COPYRIGHT_YEAR = new Date().getFullYear()

export default function AuthPage({ configured, mode, onSubmit, notify }) {
  const navigate = useNavigate()
  const [form, setForm] = useState({ fullName: '', email: '', password: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const isRegister = mode === 'register'
  const isForgot = mode === 'forgot'
  const loginPath = '/login'
  const signupPath = '/signup'

  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))

  async function submit(event) {
    event.preventDefault()
    if (!configured) {
      notify('Firebase is not configured. Check the frontend .env.local settings.', 'error')
      return
    }
    if (isRegister && !form.fullName.trim()) {
      notify('Enter your full name to create an account.', 'error')
      return
    }
    if (isRegister && form.password.length < 6) {
      notify('Choose a password with at least 6 characters.', 'error')
      return
    }
    setBusy(true)
    try {
      await onSubmit(mode, form)
      if (isRegister) notify('Your account is ready. Check your email to verify it.')
      if (mode === 'login') notify('Welcome back.')
      if (isForgot) {
        notify('Password reset link sent. Check your inbox.')
        navigate(loginPath)
      } else {
        navigate('/account')
      }
    } catch (error) {
      const messages = {
        'auth/email-already-in-use': 'An account already uses this email.',
        'auth/invalid-credential': 'That email and password combination was not recognized.',
        'auth/invalid-email': 'Enter a valid email address.',
        'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
        'auth/weak-password': 'Choose a stronger password with at least 6 characters.',
        'auth/user-not-found': 'No account was found for that email.',
      }
      notify(messages[error.code] || error.message || 'We could not complete that request.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-page-shell">
        <header className="auth-page-header">
          <Link aria-label="People Connect home" className="brand" to="/">
            <span className="brand-mark"><Leaf size={18} /></span>
            <span>people<span className="brand-accent">connect</span></span>
          </Link>
          <Link className="auth-back-home" to="/"><ArrowLeft size={15} /> Back to discovery</Link>
        </header>
        <div className="auth-page-layout">
          <section className="auth-story">
            <p className="eyebrow"><span className="eyebrow-dot" /> A LITTLE MORE CONNECTED</p>
            <h1>{isRegister ? <>Your people<br /><em>are out there.</em></> : isForgot ? <>Let’s get you<br /><em>back in.</em></> : <>Good things<br /><em>start with hello.</em></>}</h1>
            <p className="auth-story-copy">Meet people who share your curiosity. Build thoughtful connections, at your pace.</p>
            <div className="auth-story-note"><span><LockKeyhole size={17} /></span><div><strong>Your privacy stays yours.</strong><small>Choose what you share and when.</small></div></div>
            <div className="auth-story-decoration" aria-hidden="true"><div /><Leaf size={82} strokeWidth={1} /></div>
          </section>
          <section className="auth-panel" aria-labelledby="auth-title">
            <div className="auth-panel-heading">
              <p className="eyebrow">{isRegister ? 'JOIN THE COMMUNITY' : isForgot ? 'ACCOUNT RECOVERY' : 'WELCOME BACK'}</p>
              <h2 id="auth-title">{isRegister ? 'Create your account' : isForgot ? 'Reset your password' : 'Sign in to your account'}</h2>
              <p>{isRegister ? 'It takes just a moment to get started.' : isForgot ? 'We’ll send a secure reset link to your email.' : 'Pick up right where you left off.'}</p>
            </div>
            {!configured && (
              <div className="config-notice">
                <strong>Firebase setup needed</strong>
                <span>Check the Firebase values in the frontend .env.local file.</span>
              </div>
            )}
            {!isForgot && (
              <div className="auth-tabs" role="tablist" aria-label="Account options">
                <Link aria-selected={!isRegister} className={!isRegister ? 'active' : ''} role="tab" to={loginPath}>Sign in</Link>
                <Link aria-selected={isRegister} className={isRegister ? 'active' : ''} role="tab" to={signupPath}>Create account</Link>
              </div>
            )}
            <form className="auth-form" onSubmit={submit}>
              {isRegister && (
                <label>
                  Full name
                  <input autoComplete="name" maxLength="80" name="fullName" onChange={update} placeholder="e.g. Maya Chen" required value={form.fullName} />
                </label>
              )}
              <label>
                Email address
                <input autoComplete="email" name="email" onChange={update} placeholder="you@example.com" required type="email" value={form.email} />
              </label>
              {!isForgot && (
                <label>
                  Password
                  <span className="password-wrap">
                    <input autoComplete={isRegister ? 'new-password' : 'current-password'} minLength="6" name="password" onChange={update} placeholder="At least 6 characters" required type={showPassword ? 'text' : 'password'} value={form.password} />
                    <button aria-label={showPassword ? 'Hide password' : 'Show password'} className="password-toggle" onClick={() => setShowPassword(!showPassword)} type="button">
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </span>
                </label>
              )}
              {mode === 'login' && <Link className="text-button forgot-link" to="/forgot-password">Forgot password?</Link>}
              <button className="button button-primary auth-submit" disabled={busy} type="submit">
                {busy ? <LoaderCircle className="spin" size={18} /> : isForgot ? 'Send reset link' : isRegister ? 'Create my account' : 'Sign in'}
                {!busy && !isForgot && <ArrowRight size={15} />}
              </button>
              {isForgot && <Link className="text-button back-link" to={loginPath}><ArrowLeft size={15} /> Back to sign in</Link>}
            </form>
            <div className="auth-assurance"><CheckCircle2 size={15} /> Your contact details stay private until you choose to share them.</div>
            <p className="auth-switch">
              {isRegister ? <>Already a member? <Link to={loginPath}>Sign in</Link></> : <>New to People Connect? <Link to={signupPath}>Create an account</Link></>}
            </p>
          </section>
        </div>
        <footer className="auth-page-footer">© {COPYRIGHT_YEAR} People Connect <span>Thoughtful connections, made simple.</span></footer>
      </div>
    </main>
  )
}
