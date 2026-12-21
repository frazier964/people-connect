import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Leaf, LoaderCircle, LockKeyhole,
} from 'lucide-react'
import { isValidUsername, normalizeUsername } from '../lib/profileValues'
import { firebaseSetupMessage } from '../firebase/firebase'

const COPYRIGHT_YEAR = new Date().getFullYear()
const INITIAL_FORM = {
  fullName: '',
  username: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
  termsAccepted: false,
}

export default function AuthPage({ configured, mode, onSubmit, notify }) {
  const navigate = useNavigate()
  const [form, setForm] = useState(INITIAL_FORM)
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [submissionError, setSubmissionError] = useState('')
  const isRegister = mode === 'register'
  const isForgot = mode === 'forgot'
  const loginPath = '/login'
  const signupPath = '/signup'

  const update = (event) => {
    const { name, value, checked, type } = event.target
    setSubmissionError('')
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  async function submit(event) {
    event.preventDefault()
    setSubmissionError('')
    if (!configured) {
      notify(firebaseSetupMessage, 'error')
      return
    }

    let values = form
    if (isRegister) {
      const username = normalizeUsername(form.username)
      if (!isValidUsername(username)) {
        setSubmissionError('Use a username with 3–100 letters, numbers, dots, underscores, or hyphens.')
        return
      }
      if (form.password !== form.confirmPassword) {
        setSubmissionError('Your passwords do not match.')
        return
      }
      if (!form.termsAccepted) {
        setSubmissionError('Accept the Terms and Conditions to create your account.')
        return
      }
      values = {
        ...form,
        fullName: form.fullName.trim(),
        username,
        email: form.email.trim(),
        phone: form.phone.trim(),
      }
    }

    setBusy(true)
    try {
      const result = await onSubmit(mode, values)
      if (isRegister) {
        notify(
          result?.verificationSent === false
            ? 'Your account was created, but the verification email could not be sent. Resend it from the verification screen.'
            : 'Check your email for a verification link to finish creating your account.',
          result?.verificationSent === false ? 'error' : 'success',
        )
        navigate('/verify-email')
      } else if (mode === 'login') {
        if (result?.user?.emailVerified === false) {
          notify('Verify your email before accessing your account.', 'error')
          navigate('/verify-email')
        } else {
          notify('Welcome back.')
          navigate('/account')
        }
      } else if (isForgot) {
        notify('Password reset link sent. Check your inbox.')
        navigate(loginPath)
      }
    } catch (error) {
      const messages = {
        'auth/email-already-in-use': 'An account already uses this email.',
        'auth/invalid-credential': 'That email and password combination was not recognized.',
        'auth/invalid-email': 'Enter a valid email address.',
        'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
        'auth/weak-password': 'Choose a password with at least 6 characters.',
        'auth/user-not-found': 'No account was found for that email.',
        'username/already-exists': 'That username is taken. Please choose another.',
      }
      const message = messages[error.code] || error.message || 'We could not complete that request.'
      setSubmissionError(message)
      notify(message, 'error')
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
        <div className={`auth-page-layout ${isRegister ? 'auth-page-layout-register' : ''}`}>
          <section className="auth-story">
            <p className="eyebrow"><span className="eyebrow-dot" /> A LITTLE MORE CONNECTED</p>
            <h1>{isRegister ? <>Your people<br /><em>are out there.</em></> : isForgot ? <>Let’s get you<br /><em>back in.</em></> : <>Good things<br /><em>start with hello.</em></>}</h1>
            <p className="auth-story-copy">Meet people who share your curiosity. Build thoughtful connections, at your pace.</p>
            <div className="auth-story-note"><span><LockKeyhole size={17} /></span><div><strong>Your privacy stays yours.</strong><small>Phone, email, and availability are private by default.</small></div></div>
            <div className="auth-story-decoration" aria-hidden="true"><div /><Leaf size={82} strokeWidth={1} /></div>
          </section>
          <section className="auth-panel" aria-labelledby="auth-title">
            <div className="auth-panel-heading">
              <p className="eyebrow">{isRegister ? 'JOIN THE COMMUNITY' : isForgot ? 'ACCOUNT RECOVERY' : 'WELCOME BACK'}</p>
              <h2 id="auth-title">
                {isRegister ? 'Create your personal account' : isForgot ? 'Reset your password' : 'Sign in to your account'}
              </h2>
              <p>
                {isRegister
                  ? 'Create one personal profile and verify your email. Membership access starts after account approval.'
                  : isForgot ? 'We’ll send a secure reset link to your email.' : 'Pick up right where you left off.'}
              </p>
            </div>
            {!configured && (
              <div className="config-notice">
                <strong>Firebase setup needed</strong>
                <span>{firebaseSetupMessage}</span>
              </div>
            )}
            {!isForgot && (
              <div className="auth-tabs" role="tablist" aria-label="Account options">
                <Link aria-selected={!isRegister} className={!isRegister ? 'active' : ''} role="tab" to={loginPath}>Sign in</Link>
                <Link aria-selected={isRegister} className={isRegister ? 'active' : ''} role="tab" to={signupPath}>Create account</Link>
              </div>
            )}
            <form className={`auth-form ${isRegister ? 'auth-register-fields' : ''}`} onSubmit={submit}>
              {isRegister && (
                <>
                  <label>
                    Full name
                    <input autoComplete="name" maxLength="80" name="fullName" onChange={update} placeholder="e.g. Maya Chen" required value={form.fullName} />
                  </label>
                  <label>
                    Username
                    <span className="auth-username-input"><span>@</span><input autoComplete="username" maxLength="100" minLength="3" name="username" onChange={update} pattern="[A-Za-z0-9](?:[A-Za-z0-9._]|-){2,99}" placeholder="yourname" required value={form.username} /></span>
                  </label>
                </>
              )}
              <label>
                Email address
                <input autoComplete="email" name="email" onChange={update} placeholder="you@example.com" required type="email" value={form.email} />
              </label>
              {isRegister && (
                <label>
                  Phone number <span className="auth-field-hint">Optional · private by default</span>
                  <input autoComplete="tel" maxLength="40" name="phone" onChange={update} placeholder="Your number" type="tel" value={form.phone} />
                </label>
              )}
              {!isForgot && (
                <>
                  <label>
                    Password
                    <span className="password-wrap">
                      <input autoComplete={isRegister ? 'new-password' : 'current-password'} minLength="6" name="password" onChange={update} placeholder="At least 6 characters" required type={showPassword ? 'text' : 'password'} value={form.password} />
                      <button aria-label={showPassword ? 'Hide password' : 'Show password'} className="password-toggle" onClick={() => setShowPassword(!showPassword)} type="button">
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </span>
                  </label>
                  {isRegister && (
                    <label>
                      Confirm password
                      <input autoComplete="new-password" minLength="6" name="confirmPassword" onChange={update} placeholder="Enter your password again" required type={showPassword ? 'text' : 'password'} value={form.confirmPassword} />
                    </label>
                  )}
                  {isRegister && (
                    <label className="terms-acceptance">
                      <input checked={form.termsAccepted} name="termsAccepted" onChange={update} required type="checkbox" />
                      <span>I agree to the Terms and Conditions and Privacy Policy.</span>
                    </label>
                  )}
                </>
              )}
              {mode === 'login' && <Link className="text-button forgot-link" to="/forgot-password">Forgot password?</Link>}
              {submissionError && <p className="auth-error-notice" role="alert">{submissionError}</p>}
              <button className="button button-primary auth-submit" disabled={busy || !configured} type="submit">
                {busy ? <LoaderCircle className="spin" size={18} /> : isForgot ? 'Send reset link' : isRegister ? 'Create my account' : 'Sign in'}
                {!busy && !isForgot && <ArrowRight size={15} />}
              </button>
              {isForgot && <Link className="text-button back-link" to={loginPath}><ArrowLeft size={15} /> Back to sign in</Link>}
            </form>
            <div className="auth-assurance"><CheckCircle2 size={15} /> Email, phone, and your schedule stay private by default.</div>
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
