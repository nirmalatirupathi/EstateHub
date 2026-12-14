import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ArrowRight, CalendarDays, Check, ChevronRight, Clock3, Home, MapPin, Pencil, Phone, Plus, RefreshCw, UserRound } from 'lucide-react'
import { useAuth } from '../auth'
import { Seo } from '../components/Seo'
import { apiRequest } from '../lib/api'
import { propertyPath } from '../lib/propertyUrl'
import './appointments.css'

type PropertySummary = {
  _id: string
  title: string
  listingType: 'sale' | 'rent'
  price: number
  location: { city: string; locality: string; state: string }
  updatedAt?: string
  images?: { url: string }[]
}

type AppointmentEntry = {
  _id: string
  status: 'pending' | 'confirmed' | 'cancelled'
  scheduledAt: string
  visitorName: string
  visitorEmail: string
  visitorPhone: string
  property?: PropertySummary | null
}

type DashboardPayload = {
  stats: {
    totalProperties: number
    activeProperties: number
    totalAppointmentsReceived: number
    upcomingAppointments: number
    myBookedAppointments: number
  }
  recentProperties: PropertySummary[]
  upcomingAppointments: AppointmentEntry[]
}

type DashboardPageData = {
  summary: DashboardPayload
  properties: PropertySummary[]
  received: AppointmentEntry[]
  mine: AppointmentEntry[]
}

function localDateInIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

function visitDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(value))
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value))
}

function currency(value: number, listingType: 'sale' | 'rent') {
  const price = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value)
  return listingType === 'rent' ? `${price} / month` : price
}

function StatusBadge({ status }: { status: AppointmentEntry['status'] }) {
  const label = status.charAt(0).toUpperCase() + status.slice(1)
  return <span className={`appointment-status appointment-status-${status}`}>{label}</span>
}

export function AppointmentBooking({ propertyId, propertyTitle }: { propertyId: string; propertyTitle: string }) {
  const { user } = useAuth()
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [scheduledAt, setScheduledAt] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const form = new FormData(event.currentTarget)
    try {
      const result = await apiRequest<{ appointment: { scheduledAt: string } }>('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          propertyId,
          visitorName: form.get('visitorName'),
          email: form.get('email'),
          phone: form.get('phone'),
          date: form.get('date'),
          time: form.get('time'),
        }),
      })
      setScheduledAt(result.appointment.scheduledAt)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your visit request could not be sent.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="visit-booking">
      {!expanded && !scheduledAt && <button className="book-visit-button" type="button" onClick={() => setExpanded(true)}><CalendarDays size={16} /> Book a visit</button>}
      {expanded && !scheduledAt && <form className="visit-form" onSubmit={submit}>
        <div className="visit-form-heading"><span className="market-eyebrow">SEE IT FOR YOURSELF</span><h4>Request a visit</h4><p>Choose a convenient time. All times are India Standard Time.</p></div>
        <label>Your name<input name="visitorName" autoComplete="name" minLength={2} maxLength={80} defaultValue={user?.name ?? ''} required /></label>
        <label>Email address<input name="email" type="email" autoComplete="email" maxLength={254} defaultValue={user?.email ?? ''} required /></label>
        <label>Phone number<input name="phone" type="tel" autoComplete="tel" pattern="^\+?[0-9\s]{10,16}$" defaultValue={user?.phone ?? ''} required /></label>
        <div className="visit-datetime">
          <label>Preferred date<input name="date" type="date" min={localDateInIndia()} required /></label>
          <label>Preferred time<input name="time" type="time" step="1800" required /></label>
        </div>
        {error && <p className="appointment-alert" role="alert">{error}</p>}
        <div className="visit-form-actions"><button type="button" className="appointment-text-button" onClick={() => { setExpanded(false); setError('') }}>Not now</button><button type="submit" className="appointment-primary-button" disabled={busy}>{busy ? 'Sending request…' : 'Request a visit'} <ArrowRight size={14} /></button></div>
      </form>}
      {scheduledAt && <div className="visit-success" role="status"><span className="visit-success-mark"><Check size={17} /></span><div><strong>Visit request sent</strong><p>Your request for <b>{propertyTitle}</b> on {visitDate(scheduledAt)} is pending owner confirmation.</p>{user && <Link to="/my-appointments">View my appointments <ChevronRight size={14} /></Link>}</div></div>}
    </div>
  )
}

function AppointmentCard({ appointment, ownerRequest, busy, onCancel, onStatus }: {
  appointment: AppointmentEntry
  ownerRequest?: boolean
  busy?: boolean
  onCancel?: (id: string) => void
  onStatus?: (id: string, status: 'confirmed' | 'cancelled') => void
}) {
  return <article className="appointment-card">
    <div className="appointment-card-main">
      <div className="appointment-card-heading"><StatusBadge status={appointment.status} /><span>{visitDate(appointment.scheduledAt)}</span></div>
      <h3>{appointment.property?.title ?? 'Property no longer available'}</h3>
      {appointment.property && <p className="appointment-location"><MapPin size={14} />{appointment.property.location.locality}, {appointment.property.location.city}</p>}
      {ownerRequest
        ? <div className="visitor-contact"><span><UserRound size={14} />{appointment.visitorName}</span><a href={`mailto:${appointment.visitorEmail}`}>{appointment.visitorEmail}</a><a href={`tel:${appointment.visitorPhone}` }><Phone size={13} />{appointment.visitorPhone}</a></div>
        : <p className="appointment-visitor">Visit request for {appointment.visitorName}</p>}
    </div>
    <div className="appointment-card-actions">
      {ownerRequest && appointment.status === 'pending' && <>
        <button className="appointment-secondary-button" type="button" disabled={busy} onClick={() => onStatus?.(appointment._id, 'cancelled')}>Decline</button>
        <button className="appointment-primary-button" type="button" disabled={busy} onClick={() => onStatus?.(appointment._id, 'confirmed')}>{busy ? 'Saving…' : 'Confirm visit'} <Check size={14} /></button>
      </>}
      {ownerRequest && appointment.status === 'confirmed' && <button className="appointment-secondary-button" type="button" disabled={busy} onClick={() => onStatus?.(appointment._id, 'cancelled')}>{busy ? 'Saving…' : 'Cancel visit'}</button>}
      {!ownerRequest && appointment.status !== 'cancelled' && <button className="appointment-secondary-button" type="button" disabled={busy} onClick={() => onCancel?.(appointment._id)}>{busy ? 'Cancelling…' : 'Cancel request'}</button>}
    </div>
  </article>
}

function DashboardLoading() {
  return <div className="dashboard-loading" role="status"><span className="spinner" />Preparing your dashboard…</div>
}

export function DashboardPage() {
  const { user, loading: authLoading } = useAuth()
  const [data, setData] = useState<DashboardPageData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyAppointment, setBusyAppointment] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [summary, properties, received, mine] = await Promise.all([
        apiRequest<DashboardPayload>('/appointments/dashboard'),
        apiRequest<{ items: PropertySummary[] }>('/properties/mine'),
        apiRequest<{ items: AppointmentEntry[] }>('/appointments/received'),
        apiRequest<{ items: AppointmentEntry[] }>('/appointments/mine'),
      ])
      setData({ summary, properties: properties.items, received: received.items, mine: mine.items })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your dashboard could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { if (!authLoading && user) void load() }, [authLoading, user, load])

  async function updateRequest(id: string, status: 'confirmed' | 'cancelled') {
    if (status === 'cancelled' && !window.confirm('Cancel this visit request? The visitor will no longer see it as active.')) return
    setBusyAppointment(id)
    setError('')
    setNotice('')
    try {
      await apiRequest(`/appointments/received/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      setNotice(status === 'confirmed' ? 'The visit has been confirmed.' : 'The visit request has been cancelled.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The visit request could not be updated.')
    } finally {
      setBusyAppointment('')
    }
  }

  async function cancelBooking(id: string) {
    if (!window.confirm('Cancel this appointment request?')) return
    setBusyAppointment(id)
    setError('')
    setNotice('')
    try {
      await apiRequest(`/appointments/${id}/cancel`, { method: 'PATCH' })
      setNotice('Your appointment request has been cancelled.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your appointment could not be cancelled.')
    } finally {
      setBusyAppointment('')
    }
  }

  if (authLoading) return <DashboardLoading />
  if (!user) return <Navigate to="/login" replace />
  if (loading) return <main className="dashboard-page"><DashboardLoading /></main>
  if (error && !data) return <div className="dashboard-page"><DashboardError message={error} onRetry={() => void load()} /></div>
  if (!data) return null

  const { stats } = data.summary
  return <div className="dashboard-page">
    <Seo title="Your dashboard | EstateHub" description="Your property listings, visit requests, and upcoming home appointments in one place." canonicalPath="/dashboard" robots="noindex,nofollow" />
    <header className="dashboard-welcome"><div><span className="market-eyebrow">YOUR ESTATEHUB</span><h1>Welcome back, {user.name.split(' ')[0]}.</h1><p>Your homes and upcoming visits, gathered in one place.</p></div><Link className="appointment-primary-button" to="/properties/new"><Plus size={15} /> List a property</Link></header>
    {error && <p className="appointment-alert" role="alert">{error}</p>}
    {notice && <p className="appointment-notice" role="status"><Check size={15} />{notice}</p>}

    <section className="dashboard-stats" aria-label="Account overview">
      <article><span>Total properties listed</span><strong>{stats.totalProperties}</strong><Link to="/my-properties">View properties <ChevronRight size={13} /></Link></article>
      <article><span>Active listings</span><strong>{stats.activeProperties}</strong><small>Currently available on EstateHub</small></article>
      <article><span>Appointments received</span><strong>{stats.totalAppointmentsReceived}</strong><Link to="#property-requests">Manage requests <ChevronRight size={13} /></Link></article>
      <article><span>Upcoming visits</span><strong>{stats.upcomingAppointments}</strong><small>{stats.myBookedAppointments} visits booked by you</small></article>
    </section>

    <div className="dashboard-content-grid">
      <section className="dashboard-section recent-activity">
        <div className="dashboard-section-heading"><div><span className="market-eyebrow">YOUR LATEST UPDATES</span><h2>Recent property activity</h2></div><Link to="/my-properties">All properties <ArrowRight size={14} /></Link></div>
        {data.summary.recentProperties.length
          ? <ul className="activity-list">{data.summary.recentProperties.map((property) => <li key={property._id}><span className="activity-icon"><Home size={17} /></span><div><Link to={propertyPath(property)}>{property.title}</Link><p>{property.location.locality}, {property.location.city} · Updated {property.updatedAt ? shortDate(property.updatedAt) : 'recently'}</p></div><Link className="activity-edit" to={`/properties/${property._id}/edit`} aria-label={`Edit ${property.title}`}><Pencil size={15} /></Link></li>)}</ul>
          : <EmptyState title="No property activity yet" detail="Create a listing to start introducing your property to future residents." action={<Link className="appointment-primary-button" to="/properties/new"><Plus size={14} /> Create a listing</Link>} />}
      </section>

      <section className="dashboard-section upcoming-section">
        <div className="dashboard-section-heading"><div><span className="market-eyebrow">ON THE CALENDAR</span><h2>Upcoming appointments</h2></div></div>
        {data.summary.upcomingAppointments.length
          ? <div className="upcoming-list">{data.summary.upcomingAppointments.slice(0, 4).map((appointment) => <article key={appointment._id}><span className="upcoming-date"><CalendarDays size={16} /></span><div><strong>{appointment.property?.title ?? 'Property visit'}</strong><p>{visitDate(appointment.scheduledAt)}</p></div><StatusBadge status={appointment.status} /></article>)}</div>
          : <EmptyState title="Nothing scheduled just yet" detail="New visit requests and confirmed appointments will appear here." />}
      </section>
    </div>

    <section className="dashboard-section dashboard-bookings">
      <div className="dashboard-section-heading"><div><span className="market-eyebrow">YOUR PLANS</span><h2>My booked appointments</h2></div><Link to="/my-appointments">All appointments <ArrowRight size={14} /></Link></div>
      {data.mine.filter((appointment) => appointment.status !== 'cancelled').length
        ? <div className="appointment-list">{data.mine.filter((appointment) => appointment.status !== 'cancelled').slice(0, 3).map((appointment) => <AppointmentCard key={appointment._id} appointment={appointment} busy={busyAppointment === appointment._id} onCancel={cancelBooking} />)}</div>
        : <EmptyState title="No visits booked yet" detail="Found a home you love? Request a visit from its property page." action={<Link className="appointment-text-link" to="/properties">Explore homes <ArrowRight size={14} /></Link>} />}
    </section>

    <section id="property-requests" className="dashboard-section property-management">
      <div className="dashboard-section-heading"><div><span className="market-eyebrow">YOUR PORTFOLIO</span><h2>Properties & visit requests</h2><p>Manage your listings and respond to people interested in visiting.</p></div><Link to="/my-properties">My properties <ArrowRight size={14} /></Link></div>
      {data.properties.length ? <div className="managed-properties">{data.properties.map((property) => {
        const requests = data.received.filter((appointment) => appointment.property?._id === property._id)
        return <article className="managed-property" key={property._id}>
          <header><div>{property.images?.[0]?.url && <img src={property.images[0].url} alt="" />}<div><span className="market-eyebrow">{property.listingType === 'sale' ? 'FOR SALE' : 'FOR RENT'}</span><h3><Link to={propertyPath(property)}>{property.title}</Link></h3><p><MapPin size={13} />{property.location.locality}, {property.location.city} · {currency(property.price, property.listingType)}</p></div></div><div className="managed-property-actions"><Link to={propertyPath(property)}>View</Link><Link to={`/properties/${property._id}/edit`}>Edit</Link></div></header>
          <div className="property-requests"><h4>Visit requests <span>{requests.length}</span></h4>
            {requests.length ? <div className="appointment-list">{requests.map((appointment) => <AppointmentCard key={appointment._id} appointment={appointment} ownerRequest busy={busyAppointment === appointment._id} onStatus={updateRequest} />)}</div>
              : <p className="no-requests">New requests to visit this home will appear here.</p>}
          </div>
        </article>
      })}</div> : <EmptyState title="Your listings will appear here" detail="Publish a property to manage its details and appointment requests." action={<Link className="appointment-primary-button" to="/properties/new"><Plus size={14} /> List a property</Link>} />}
    </section>
  </div>
}

export function MyAppointmentsPage() {
  const { user, loading: authLoading } = useAuth()
  const [items, setItems] = useState<AppointmentEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyAppointment, setBusyAppointment] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<{ items: AppointmentEntry[] }>('/appointments/mine')
      setItems(result.items)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your appointments could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { if (!authLoading && user) void load() }, [authLoading, user, load])

  async function cancelBooking(id: string) {
    if (!window.confirm('Cancel this appointment request?')) return
    setBusyAppointment(id)
    setError('')
    setNotice('')
    try {
      await apiRequest(`/appointments/${id}/cancel`, { method: 'PATCH' })
      setNotice('Your appointment request has been cancelled.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your appointment could not be cancelled.')
    } finally {
      setBusyAppointment('')
    }
  }

  if (authLoading) return <DashboardLoading />
  if (!user) return <Navigate to="/login" replace />
  return <div className="dashboard-page appointments-page">
    <Seo title="My appointments | EstateHub" description="Review your upcoming and past requests to visit homes." canonicalPath="/my-appointments" robots="noindex,nofollow" />
    <header className="dashboard-welcome"><div><span className="market-eyebrow">YOUR VISITS</span><h1>My appointments</h1><p>Keep track of the homes you’ve asked to visit.</p></div><Link className="appointment-secondary-button" to="/dashboard">Back to dashboard</Link></header>
    {error && items.length > 0 && <p className="appointment-alert" role="alert">{error}</p>}
    {notice && <p className="appointment-notice" role="status"><Check size={15} />{notice}</p>}
    {loading ? <DashboardLoading /> : error && items.length === 0
      ? <DashboardError title="Your appointments couldn’t be loaded" message={error} onRetry={() => void load()} />
      : items.length
        ? <div className="appointment-list">{items.map((appointment) => <AppointmentCard key={appointment._id} appointment={appointment} busy={busyAppointment === appointment._id} onCancel={cancelBooking} />)}</div>
        : <EmptyState title="No appointments yet" detail="Request a visit from any property page and it will be listed here." action={<Link className="appointment-primary-button" to="/properties">Browse homes <ArrowRight size={14} /></Link>} />}
  </div>
}

function EmptyState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="dashboard-empty"><span><Clock3 size={18} /></span><strong>{title}</strong><p>{detail}</p>{action}</div>
}

function DashboardError({ title = 'Your dashboard couldn’t be loaded', message, onRetry }: { title?: string; message: string; onRetry: () => void }) {
  return <div className="dashboard-empty dashboard-error"><strong>{title}</strong><p>{message}</p><button className="appointment-secondary-button" type="button" onClick={onRetry}><RefreshCw size={14} /> Try again</button></div>
}
