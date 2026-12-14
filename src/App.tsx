import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, Check, Eye, EyeOff, LockKeyhole, Mail, MapPin, Phone, ShieldCheck, UserRound } from 'lucide-react'
import './App.css'
import { AuthProvider, useAuth, type User } from './auth'
import { apiRequest } from './lib/api'
import { Seo } from './components/Seo'
import { MarketplaceLayout, MyPropertiesPage, PropertyDetailsPage, PropertyFormPage, PropertyListPage } from './pages/Properties'
import { DashboardPage, MyAppointmentsPage } from './pages/Appointments'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/profile" element={<ProfilePage />} />
          </Route>
          <Route element={<MarketplaceLayout />}>
            <Route path="/" element={<Navigate to="/properties" replace />} />
            <Route path="/properties" element={<PropertyListPage />} />
            <Route path="/properties/new" element={<PropertyFormPage />} />
            <Route path="/properties/:slug/:id" element={<PropertyDetailsPage />} />
            <Route path="/properties/:id" element={<PropertyDetailsPage />} />
            <Route path="/properties/:id/edit" element={<PropertyFormPage />} />
            <Route path="/my-properties" element={<MyPropertiesPage />} />
            <Route path="/my-appointments" element={<MyAppointmentsPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/properties" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

function AuthLayout() {
  const { pathname } = useLocation()
  const { user } = useAuth()
  const isRecovery = pathname === '/forgot-password' || pathname === '/reset-password'
  const pageTitle = pathname === '/login' ? 'Sign in'
    : pathname === '/register' ? 'Create an account'
      : pathname === '/profile' ? 'Your profile'
        : pathname === '/reset-password' ? 'Reset your password'
          : 'Recover your account'
  return (
    <div className="app-shell">
      <Seo title={`${pageTitle} | EstateHub`} description="Manage your EstateHub account securely." canonicalPath={pathname} robots="noindex,nofollow" />
      <header className="site-header">
        <Link className="brand" to="/properties" aria-label="EstateHub home">
          <span className="brand-mark"><Building2 size={21} strokeWidth={1.8} /></span>
          <span>estate<span className="brand-light">hub</span></span>
        </Link>
        <nav className="header-nav" aria-label="Main navigation">
          {user ? <><Link to="/properties">Browse homes</Link><Link to="/profile">My profile</Link></> : <><Link to="/login">Sign in</Link><Link className="nav-cta" to="/register">Get started <ArrowRight size={14} /></Link></>}
        </nav>
        <Link className="mobile-header-cta" to={user ? '/profile' : '/login'}>{user ? 'Profile' : 'Sign in'}</Link>
      </header>
      <main className={`auth-main ${isRecovery ? 'auth-main-recovery' : ''}`}>
        <section className="visual-panel">
          <div className="visual-image" role="img" aria-label="A contemporary Indian home framed by a quiet garden" />
          <div className="visual-shade" />
          <div className="visual-copy">
            <span className="eyebrow"><span className="eyebrow-dot" /> A better way home</span>
            <h1>Find a place<br />that feels like <em>you.</em></h1>
            <p>Thoughtful homes, trusted guidance, and a smoother move from search to keys.</p>
            <div className="location-note"><MapPin size={16} /><span>Made for the way India lives</span></div>
          </div>
          <div className="image-caption"><span>THE ART OF COMING HOME</span><span>01 — 03</span></div>
        </section>
        <section className="form-panel">
          <div className="form-wrap"><Outlet /></div>
          <footer className="form-footer"><span>© 2026 EstateHub</span><span>Built around your next move</span></footer>
        </section>
      </main>
    </div>
  )
}

function FormHeading({ eyebrow, title, description, back }: { eyebrow: string; title: string; description: string; back?: string }) {
  return <div className="form-heading">
    {back && <Link className="back-link" to={back}><ArrowLeft size={15} /> Back</Link>}
    <p className="form-eyebrow">{eyebrow}</p><h2>{title}</h2><p className="form-description">{description}</p>
  </div>
}

function Field({ label, icon: Icon, trailing, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; icon: typeof Mail; trailing?: ReactNode }) {
  return <label className="field-label">{label}<span className="input-shell"><Icon size={17} className="input-icon" /><input {...props} />{trailing}</span></label>
}

function PasswordField({ label = 'Password', name = 'password', autoComplete = 'current-password', minLength }: { label?: string; name?: string; autoComplete?: string; minLength?: number }) {
  const [visible, setVisible] = useState(false)
  return <Field label={label} icon={LockKeyhole} name={name} type={visible ? 'text' : 'password'} required minLength={minLength} autoComplete={autoComplete} trailing={
    <button className="password-toggle" type="button" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
  } />
}

function FormAlert({ message }: { message: string }) {
  return message ? <p className="form-alert" role="alert">{message}</p> : null
}

function SubmitButton({ children, busy }: { children: ReactNode; busy: boolean }) {
  return <button className="submit-button" type="submit" disabled={busy}>{busy ? <><span className="spinner" /> Please wait</> : <>{children}<ArrowRight size={16} /></>}</button>
}

function LoginPage() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { user, setUser, loading, sessionExpired } = useAuth()
  const navigate = useNavigate()
  if (loading) return <LoadingState />
  if (user) return <Navigate to="/profile" replace />
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true)
    const form = new FormData(event.currentTarget)
    try {
      const result = await apiRequest<{ user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ email: form.get('email'), password: form.get('password'), remember: form.get('remember') === 'on' }) })
      setUser(result.user); navigate('/profile')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to sign in.') }
    finally { setBusy(false) }
  }
  return <>
    <FormHeading eyebrow="WELCOME BACK" title="Good to see you." description="Sign in to pick up where your home search left off." />
    <form className="auth-form" onSubmit={submit}>
      <Field label="Email address" icon={Mail} name="email" type="email" placeholder="you@example.com" autoComplete="email" required />
      <PasswordField />
      <div className="form-options"><label className="checkbox-label"><input type="checkbox" name="remember" /> Keep me signed in</label><Link to="/forgot-password">Forgot password?</Link></div>
      <FormAlert message={error || (sessionExpired ? 'Your session has expired. Sign in again to continue.' : '')} /><SubmitButton busy={busy}>Sign in</SubmitButton>
    </form>
    <p className="switch-form">New to EstateHub? <Link to="/register">Create an account</Link></p>
    <div className="trust-note"><ShieldCheck size={16} /> Your details are protected with secure encryption.</div>
  </>
}

function RegisterPage() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { user, setUser, loading } = useAuth()
  const navigate = useNavigate()
  if (loading) return <LoadingState />
  if (user) return <Navigate to="/profile" replace />
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true)
    const form = new FormData(event.currentTarget)
    if (form.get('password') !== form.get('confirmPassword')) { setError('The passwords do not match.'); setBusy(false); return }
    try {
      const result = await apiRequest<{ user: User }>('/auth/register', { method: 'POST', body: JSON.stringify({ name: form.get('name'), email: form.get('email'), phone: form.get('phone'), password: form.get('password') }) })
      setUser(result.user); navigate('/profile')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to create account.') }
    finally { setBusy(false) }
  }
  return <>
    <FormHeading eyebrow="YOUR NEXT CHAPTER" title="Make yourself at home." description="Create an account to save your details and make your search simpler." />
    <form className="auth-form register-form" onSubmit={submit}>
      <Field label="Full name" icon={UserRound} name="name" type="text" placeholder="As it appears on your ID" autoComplete="name" minLength={2} maxLength={80} required />
      <Field label="Email address" icon={Mail} name="email" type="email" placeholder="you@example.com" autoComplete="email" required />
      <Field label="Phone number" icon={Phone} name="phone" type="tel" placeholder="+91 98765 43210" autoComplete="tel" pattern="^\+?[0-9\s]{10,16}$" />
      <PasswordField label="Create password" autoComplete="new-password" minLength={8} />
      <PasswordField label="Confirm password" name="confirmPassword" autoComplete="new-password" minLength={8} />
      <p className="password-hint">Use at least 8 characters, including a number and a symbol.</p>
      <FormAlert message={error} /><SubmitButton busy={busy}>Create account</SubmitButton>
    </form>
    <p className="switch-form">Already have an account? <Link to="/login">Sign in</Link></p>
  </>
}

function ForgotPasswordPage() {
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true)
    const email = new FormData(event.currentTarget).get('email')
    try { await apiRequest('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }); setSent(true) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to send a reset email.') }
    finally { setBusy(false) }
  }
  return <>
    <FormHeading eyebrow="ACCOUNT RECOVERY" title="A fresh start." description="Enter the email linked to your account and we’ll send you a secure password reset link." back="/login" />
    {sent ? <div className="success-panel" role="status"><span className="success-icon"><Check size={18} /></span><div><strong>Check your inbox</strong><p>If an account exists for that email, a reset link is on its way. It expires in 30 minutes.</p></div></div> :
      <form className="auth-form recovery-form" onSubmit={submit}><Field label="Email address" icon={Mail} name="email" type="email" placeholder="you@example.com" autoComplete="email" required /><FormAlert message={error} /><SubmitButton busy={busy}>Send reset link</SubmitButton></form>}
    <p className="switch-form recovery-switch"><Link to="/login">Return to sign in</Link></p>
  </>
}

function ResetPasswordPage() {
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const { setUser } = useAuth()
  const navigate = useNavigate()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true)
    const form = new FormData(event.currentTarget)
    if (form.get('password') !== form.get('confirmPassword')) { setError('The passwords do not match.'); setBusy(false); return }
    const token = new URLSearchParams(window.location.search).get('token')
    if (!token) { setError('This reset link is incomplete. Request a new one to continue.'); setBusy(false); return }
    try {
      await apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password: form.get('password') }) })
      setUser(null)
      setDone(true)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to reset your password.') }
    finally { setBusy(false) }
  }
  return <>
    <FormHeading eyebrow="SECURE YOUR ACCOUNT" title="Choose a new password." description="Create a strong password you haven’t used on EstateHub before." back="/forgot-password" />
    {done ? <div className="success-panel" role="status"><span className="success-icon"><Check size={18} /></span><div><strong>Password updated</strong><p>Your password has been changed. Sign in with your new details.</p><button className="inline-action" onClick={() => navigate('/login')}>Continue to sign in <ArrowRight size={14} /></button></div></div> :
      <form className="auth-form recovery-form" onSubmit={submit}><PasswordField label="New password" autoComplete="new-password" minLength={8} /><PasswordField label="Confirm new password" name="confirmPassword" autoComplete="new-password" minLength={8} /><FormAlert message={error} /><SubmitButton busy={busy}>Set new password</SubmitButton></form>}
  </>
}

function ProfilePage() {
  const { user, setUser, loading } = useAuth()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  if (loading) return <LoadingState />
  if (!user) return <Navigate to="/login" replace />
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage(''); setError(''); setBusy(true)
    const form = new FormData(event.currentTarget)
    try {
      const result = await apiRequest<{ user: User }>('/auth/me', { method: 'PATCH', body: JSON.stringify({ name: form.get('name'), phone: form.get('phone') }) })
      setUser(result.user); setMessage('Your profile has been updated.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update your profile.') }
    finally { setBusy(false) }
  }
  async function logout() {
    try { await apiRequest('/auth/logout', { method: 'POST' }); setUser(null); navigate('/login') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to sign out.') }
  }
  return <>
    <FormHeading eyebrow="YOUR ESTATEHUB" title="Your profile." description="Keep your contact details current for a more personal home search." />
    <div className="profile-summary"><div className="avatar">{user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div><div><strong>{user.name}</strong><span>EstateHub member</span></div></div>
    <form className="auth-form profile-form" onSubmit={save}>
      <Field label="Full name" icon={UserRound} name="name" type="text" defaultValue={user.name} minLength={2} maxLength={80} required />
      <Field label="Email address" icon={Mail} name="email" type="email" value={user.email} disabled />
      <Field label="Phone number" icon={Phone} name="phone" type="tel" defaultValue={user.phone ?? ''} placeholder="+91 98765 43210" pattern="^\+?[0-9\s]{10,16}$" />
      <FormAlert message={error} />
      {message && <p className="form-success" role="status"><Check size={15} /> {message}</p>}
      <SubmitButton busy={busy}>Save changes</SubmitButton>
    </form>
    <button className="signout-button" onClick={() => void logout()}>Sign out of your account</button>
  </>
}

function LoadingState() {
  return <div className="loading-state" role="status"><span className="spinner" /> Loading your account…</div>
}

export default App
