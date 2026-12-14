import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Bath, BedDouble, Building2, Check, ChevronLeft, ChevronRight, MapPin, Menu, Pencil, Plus, Ruler, Search, Trash2, Upload, X } from 'lucide-react'
import { useAuth } from '../auth'
import { Seo } from '../components/Seo'
import { apiRequest } from '../lib/api'
import { propertyPath } from '../lib/propertyUrl'
import { AppointmentBooking } from './Appointments'
import './properties.css'

type PropertyImage = { fileId: string; url: string }
type PropertyOwner = string | { _id?: string; id?: string; name?: string }
type Property = {
  _id: string
  title: string
  description: string
  price: number
  listingType: 'sale' | 'rent'
  propertyType: string
  location: { city: string; state: string; locality: string; pincode?: string }
  bedrooms: number
  bathrooms: number
  areaSqFt: number
  amenities: string[]
  images: PropertyImage[]
  owner: PropertyOwner
}
type PropertyFilters = {
  q: string
  city: string
  location: string
  propertyType: string
  listingType: string
  priceMin: string
  priceMax: string
  bedrooms: string
  areaMin: string
  areaMax: string
}
type ListingResponse = {
  items: Property[]
  pagination: { page: number; limit: number; total: number; pages: number }
}
type PropertyInput = Omit<Property, '_id' | 'images' | 'owner' | 'amenities' | 'location'> & {
  amenities: string[]
  city: string
  state: string
  locality: string
  pincode: string
}

const EMPTY_FILTERS: PropertyFilters = {
  q: '', city: '', location: '', propertyType: '', listingType: '',
  priceMin: '', priceMax: '', bedrooms: '', areaMin: '', areaMax: '',
}
const PROPERTY_TYPES = [
  ['apartment', 'Apartment'], ['independent-house', 'Independent house'],
  ['villa', 'Villa'], ['plot', 'Plot'], ['commercial', 'Commercial'],
]
const AMENITY_OPTIONS = ['Parking', 'Lift', '24-hour security', 'Power backup', 'Gym', 'Swimming pool', 'Garden', 'Clubhouse', 'Balcony', 'Children’s play area']
const INDIA_STATES = ['Andhra Pradesh', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Punjab', 'Rajasthan', 'Tamil Nadu', 'Telangana', 'Uttar Pradesh', 'West Bengal']

function money(value: number, listingType: Property['listingType']) {
  const formatted = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value)
  return listingType === 'rent' ? `${formatted} / month` : formatted
}

function ownerId(owner: PropertyOwner) {
  return typeof owner === 'string' ? owner : owner.id ?? owner._id ?? ''
}

function typeLabel(value: string) {
  return PROPERTY_TYPES.find(([key]) => key === value)?.[1] ?? value
}

function MarketplaceLayout() {
  const { user, loading } = useAuth()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  return (
    <div className="market-shell">
      <header className="market-header">
        <Link className="brand market-brand" to="/properties" aria-label="EstateHub home">
          <span className="brand-mark"><Building2 size={21} strokeWidth={1.8} /></span>
          <span>estate<span className="brand-light">hub</span></span>
        </Link>
        <nav id="market-navigation" className={`market-nav ${mobileMenuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
          <Link to="/properties" onClick={() => setMobileMenuOpen(false)}>Buy & rent</Link>
          {user && <Link to="/dashboard" onClick={() => setMobileMenuOpen(false)}>Dashboard</Link>}
          {user && <Link to="/my-properties" onClick={() => setMobileMenuOpen(false)}>My Properties</Link>}
          {user && <Link to="/my-appointments" onClick={() => setMobileMenuOpen(false)}>My Appointments</Link>}
          {user && <Link to="/properties/new" className="market-list-link" onClick={() => setMobileMenuOpen(false)}><Plus size={15} /> List a property</Link>}
          {!loading && (user
            ? <Link to="/profile" className="market-account" onClick={() => setMobileMenuOpen(false)}>{user.name.split(' ')[0]}</Link>
            : <Link to="/login" className="market-account" onClick={() => setMobileMenuOpen(false)}>Sign in</Link>)}
        </nav>
        <button className="market-menu-toggle" type="button" aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={mobileMenuOpen} aria-controls="market-navigation" onClick={() => setMobileMenuOpen((open) => !open)}>{mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}</button>
      </header>
      <main className="market-main"><Outlet /></main>
      <footer className="market-footer"><Link to="/properties" className="brand market-brand"><span className="brand-mark"><Building2 size={18} /></span><span>estate<span className="brand-light">hub</span></span></Link><span>For home seekers and property owners across India.</span></footer>
    </div>
  )
}

function StatePanel({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <section className="property-state"><span className="state-mark"><Building2 size={20} /></span><h2>{title}</h2><p>{detail}</p>{action}</section>
}

function PropertyCard({ property, manage = false, onDelete }: { property: Property; manage?: boolean; onDelete?: (property: Property) => void }) {
  return (
    <article className="property-card">
      <Link to={propertyPath(property)} className="property-card-image">
        {property.images[0]?.url
          ? <img src={property.images[0].url} alt={property.title} loading="lazy" />
          : <span className="no-image"><Building2 size={27} /> Photos coming soon</span>}
        <span className={`listing-pill ${property.listingType}`}>{property.listingType === 'sale' ? 'For sale' : 'For rent'}</span>
        {property.images.length > 1 && <span className="photo-count">{property.images.length} photos</span>}
      </Link>
      <div className="property-card-body">
        <p className="property-card-price">{money(property.price, property.listingType)}</p>
        <h3 className="property-card-heading"><Link to={propertyPath(property)} className="property-card-title">{property.title}</Link></h3>
        <p className="property-card-location"><MapPin size={14} />{property.location.locality}, {property.location.city}</p>
        <div className="property-card-facts">
          {property.bedrooms > 0 && <span><BedDouble size={15} /> {property.bedrooms} bed</span>}
          {property.bathrooms > 0 && <span><Bath size={15} /> {property.bathrooms} bath</span>}
          <span><Ruler size={15} /> {new Intl.NumberFormat('en-IN').format(property.areaSqFt)} sq ft</span>
        </div>
        {manage && <div className="property-manage-actions">
          <Link to={`/properties/${property._id}/edit`}><Pencil size={14} /> Edit listing</Link>
          <button type="button" onClick={() => onDelete?.(property)}><Trash2 size={14} /> Delete</button>
        </div>}
      </div>
    </article>
  )
}

function PropertyListPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [filters, setFilters] = useState<PropertyFilters>(() => ({
    ...EMPTY_FILTERS,
    ...Object.fromEntries(Object.keys(EMPTY_FILTERS).map((key) => [key, searchParams.get(key) ?? ''])),
  }))
  const [result, setResult] = useState<ListingResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const query = searchParams.toString()
    void apiRequest<ListingResponse>(`/properties${query ? `?${query}` : ''}`, { signal: controller.signal })
      .then(setResult)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Homes could not be loaded.')
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [searchParams])

  function changeFilter(event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const params = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => { if (value.trim()) params.set(key, value.trim()) })
    params.set('page', '1')
    setSearchParams(params)
  }

  function changePage(page: number) {
    const next = new URLSearchParams(searchParams)
    next.set('page', String(page))
    setSearchParams(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function clearFilters() {
    setFilters(EMPTY_FILTERS)
    setSearchParams({})
  }

  const resultLabel = result?.pagination.total === 1 ? 'home' : 'homes'
  return (
    <>
    <Seo title="Homes for sale and rent across India | EstateHub" description="Explore homes in the neighbourhoods you love. Search Indian property listings by city, locality, budget, and home type." canonicalPath="/properties" />
    <div className="listing-page">
      <section className="listing-hero">
        <div className="listing-hero-copy">
          <span className="market-eyebrow">INDIA, AT HOME</span>
          <h1>A place for<br />what comes <em>next.</em></h1>
          <p>Explore homes and neighbourhoods at your own pace.</p>
        </div>
        <div className="listing-hero-image" role="img" aria-label="Warm contemporary home with a garden courtyard" />
      </section>

      <section className="search-panel" aria-label="Search property listings">
        <form onSubmit={search}>
          <div className="search-fields">
            <label className="search-field search-keyword"><span>SEARCH HOMES</span><div><Search size={16} /><input name="q" value={filters.q} onChange={changeFilter} placeholder="Neighbourhood, city or keyword" /></div></label>
            <label className="search-field"><span>CITY</span><input name="city" value={filters.city} onChange={changeFilter} placeholder="e.g. Bengaluru" /></label>
            <label className="search-field"><span>LOCALITY</span><input name="location" value={filters.location} onChange={changeFilter} placeholder="e.g. Indiranagar" /></label>
            <button type="submit" className="search-button"><Search size={16} /> Search homes</button>
          </div>
          <details className="advanced-filters">
            <summary>Refine your search <span>+</span></summary>
            <div className="filter-fields">
              <label>Listing type<select name="listingType" value={filters.listingType} onChange={changeFilter}><option value="">Buy or rent</option><option value="sale">For sale</option><option value="rent">For rent</option></select></label>
              <label>Property type<select name="propertyType" value={filters.propertyType} onChange={changeFilter}><option value="">All property types</option>{PROPERTY_TYPES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              <label>Min. price (₹)<input name="priceMin" type="number" min="0" value={filters.priceMin} onChange={changeFilter} placeholder="Any" /></label>
              <label>Max. price (₹)<input name="priceMax" type="number" min="0" value={filters.priceMax} onChange={changeFilter} placeholder="Any" /></label>
              <label>Bedrooms from<select name="bedrooms" value={filters.bedrooms} onChange={changeFilter}><option value="">Any</option>{[1, 2, 3, 4, 5].map((n) => <option value={n} key={n}>{n}+</option>)}</select></label>
              <label>Min. area (sq ft)<input name="areaMin" type="number" min="0" value={filters.areaMin} onChange={changeFilter} placeholder="Any" /></label>
              <label>Max. area (sq ft)<input name="areaMax" type="number" min="0" value={filters.areaMax} onChange={changeFilter} placeholder="Any" /></label>
              <div className="filter-actions"><button type="button" className="text-button" onClick={clearFilters}>Clear filters</button><button type="submit" className="filter-apply">Apply filters <ArrowRight size={14} /></button></div>
            </div>
          </details>
        </form>
      </section>

      <section className="listing-results" aria-live="polite">
        <div className="results-heading"><div><span className="market-eyebrow">A THOUGHTFUL PLACE TO BEGIN</span><h2>Homes worth coming home to</h2></div>
          {result && !loading && <p>{result.pagination.total} {resultLabel}</p>}
        </div>
        {loading ? <div className="listing-grid">{[1, 2, 3].map((item) => <div className="property-skeleton" key={item}><span /><div><i /><i /><i /></div></div>)}</div>
          : error ? <StatePanel title="We couldn’t load the homes." detail={error} action={<button className="filter-apply" onClick={() => setSearchParams(new URLSearchParams(searchParams))}>Try again <ArrowRight size={14} /></button>} />
            : result?.items.length ? <>
              <div className="listing-grid">{result.items.map((property) => <PropertyCard property={property} key={property._id} />)}</div>
              {result.pagination.pages > 1 && <nav className="pagination" aria-label="Property result pages">
                <button onClick={() => changePage(result.pagination.page - 1)} disabled={result.pagination.page <= 1} aria-label="Previous page"><ChevronLeft size={17} /> Previous</button>
                <span>Page {result.pagination.page} of {result.pagination.pages}</span>
                <button onClick={() => changePage(result.pagination.page + 1)} disabled={result.pagination.page >= result.pagination.pages} aria-label="Next page">Next <ChevronRight size={17} /></button>
              </nav>}
            </> : <StatePanel title="Nothing in this search just yet." detail="Try another neighbourhood or widen your filters to see available homes." action={<button className="text-button" onClick={clearFilters}>Clear search filters</button>} />}
      </section>
    </div>
    </>
  )
}

function PropertyDetailsPage() {
  const { id = '' } = useParams()
  const { user, loading: authLoading } = useAuth()
  const [property, setProperty] = useState<Property | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [imageIndex, setImageIndex] = useState(0)
  const [deleting, setDeleting] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    void apiRequest<{ property: Property }>(`/properties/${id}`, { signal: controller.signal })
      .then(({ property: loaded }) => setProperty(loaded))
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'This property could not be loaded.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [id])

  async function deleteListing() {
    if (!property || !window.confirm(`Delete “${property.title}”? This cannot be undone.`)) return
    setDeleting(true)
    try { await apiRequest(`/properties/${property._id}`, { method: 'DELETE' }); navigate('/my-properties', { replace: true }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The listing could not be deleted.') }
    finally { setDeleting(false) }
  }

  if (loading || authLoading) return <><Seo title="Opening a home | EstateHub" description="View property details and arrange a visit with EstateHub." canonicalPath="/properties" robots="noindex,nofollow" /><LoadingState title="Opening this home" /></>
  if (error || !property) return <><Seo title="Home not available | EstateHub" description="This property listing is no longer available." canonicalPath="/properties" robots="noindex,nofollow" /><div className="details-page"><StatePanel title="This home isn’t available." detail={error || 'The listing may have been removed.'} action={<Link className="back-to-list" to="/properties"><ArrowLeft size={15} /> Browse homes</Link>} /></div></>
  const isOwner = user?.id === ownerId(property.owner)
  const activeImage = property.images[imageIndex]
  const ownerName = typeof property.owner === 'string' ? 'EstateHub homeowner' : property.owner.name ?? 'EstateHub homeowner'
  const canonicalPath = propertyPath(property)
  const schemaType = property.propertyType === 'apartment' ? 'Apartment'
    : property.propertyType === 'villa' || property.propertyType === 'independent-house' ? 'House'
      : 'Place'
  const canonicalUrl = new URL(canonicalPath, import.meta.env.VITE_SITE_URL || window.location.origin).toString()
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': schemaType,
    name: property.title,
    description: property.description,
    image: property.images.map((image) => image.url),
    url: canonicalUrl,
    address: {
      '@type': 'PostalAddress',
      addressLocality: property.location.city,
      addressRegion: property.location.state,
      streetAddress: property.location.locality,
      postalCode: property.location.pincode,
      addressCountry: 'IN',
    },
    numberOfBedrooms: property.bedrooms,
    numberOfBathroomsTotal: property.bathrooms,
    floorSize: { '@type': 'QuantitativeValue', value: property.areaSqFt, unitCode: 'FTK' },
    offers: {
      '@type': 'Offer',
      price: property.price,
      priceCurrency: 'INR',
      description: property.listingType === 'rent' ? 'Monthly rent' : 'Sale price',
      url: canonicalUrl,
    },
  }
  return (
    <article className="details-page">
      <Seo title={`${property.title} | EstateHub`} description={`${typeLabel(property.propertyType)} in ${property.location.locality}, ${property.location.city}, ${property.location.state}. ${money(property.price, property.listingType)}. View details and arrange a visit.`} canonicalPath={canonicalPath} image={property.images[0]?.url} type="article" structuredData={structuredData} />
      <Link className="back-to-list" to="/properties"><ArrowLeft size={15} /> All homes</Link>
      <div className="details-heading"><div><span className={`listing-pill ${property.listingType}`}>{property.listingType === 'sale' ? 'For sale' : 'For rent'}</span><h1>{property.title}</h1><p><MapPin size={16} />{property.location.locality}, {property.location.city}, {property.location.state}</p></div>
        <div className="details-price">{money(property.price, property.listingType)}<span>{property.listingType === 'rent' ? 'Monthly rent' : 'Asking price'}</span></div>
      </div>
      {activeImage ? <div className="gallery">
        <div className="gallery-main"><img src={activeImage.url} alt={`${property.title} — photo ${imageIndex + 1}`} />
          {property.images.length > 1 && <><button aria-label="Previous photo" onClick={() => setImageIndex((imageIndex + property.images.length - 1) % property.images.length)}><ChevronLeft size={21} /></button><button aria-label="Next photo" onClick={() => setImageIndex((imageIndex + 1) % property.images.length)}><ChevronRight size={21} /></button><span>{imageIndex + 1} / {property.images.length}</span></>}
        </div>
        {property.images.length > 1 && <div className="gallery-thumbs">{property.images.map((image, index) => <button key={image.fileId} className={index === imageIndex ? 'active' : ''} onClick={() => setImageIndex(index)} aria-label={`View photo ${index + 1}`}><img src={image.url} alt="" /></button>)}</div>}
      </div> : <div className="details-no-image"><Building2 size={29} /> Property images aren’t available</div>}
      <div className="details-columns">
        <div className="details-copy">
          <section><span className="market-eyebrow">{typeLabel(property.propertyType).toUpperCase()}</span><h2>About this home</h2><p className="description-copy">{property.description}</p></section>
          <section><span className="market-eyebrow">THE DETAILS</span><h2>Room to live well</h2><div className="detail-facts"><span><BedDouble size={18} />{property.bedrooms} bedrooms</span><span><Bath size={18} />{property.bathrooms} bathrooms</span><span><Ruler size={18} />{new Intl.NumberFormat('en-IN').format(property.areaSqFt)} sq ft</span></div></section>
          {!!property.amenities.length && <section><span className="market-eyebrow">THOUGHTFUL EXTRAS</span><h2>What this home offers</h2><ul className="amenity-list">{property.amenities.map((amenity) => <li key={amenity}><Check size={15} />{amenity}</li>)}</ul></section>}
        </div>
        <aside className="owner-panel"><span className="market-eyebrow">THE LISTING</span><h3>Listed by {ownerName}</h3><p>Property details and photos have been shared by the homeowner.</p>{isOwner
          ? <div className="owner-actions"><Link to={`/properties/${property._id}/edit`}><Pencil size={15} /> Edit listing</Link><button onClick={() => void deleteListing()} disabled={deleting}><Trash2 size={15} /> {deleting ? 'Deleting…' : 'Delete listing'}</button></div>
          : null}
          <AppointmentBooking propertyId={property._id} propertyTitle={property.title} />
        </aside>
      </div>
    </article>
  )
}

function PropertyFormPage() {
  const { id } = useParams()
  const { user, loading: authLoading } = useAuth()
  const [initial, setInitial] = useState<Property | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(Boolean(id))
  const [error, setError] = useState('')
  const [newFiles, setNewFiles] = useState<File[]>([])
  const [removedImages, setRemovedImages] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const navigate = useNavigate()
  const isEditing = Boolean(id)

  useEffect(() => {
    if (!id || !user) return
    const controller = new AbortController()
    setLoading(true)
    void apiRequest<{ property: Property }>(`/properties/${id}`, { signal: controller.signal })
      .then(({ property }) => {
        if (ownerId(property.owner) !== user.id) { setError('Only the owner can edit this listing.'); return }
        setInitial(property)
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The listing could not be loaded.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [id, user])

  const currentImages = useMemo(() => (initial?.images ?? []).filter((image) => !removedImages.includes(image.fileId)), [initial, removedImages])
  if (authLoading) return <LoadingState title="Checking your account" />
  if (!user) return <Navigate to="/login" replace />
  if (loading) return <LoadingState title="Preparing your listing" />
  if (isEditing && (!initial || error)) return <div className="property-form-page"><StatePanel title="This listing can’t be edited." detail={error || 'The listing may have been removed.'} action={<Link className="back-to-list" to="/my-properties"><ArrowLeft size={15} /> My listings</Link>} /></div>

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const data: PropertyInput = {
      title: String(form.get('title') ?? ''),
      description: String(form.get('description') ?? ''),
      price: Number(form.get('price')),
      listingType: String(form.get('listingType')) as Property['listingType'],
      propertyType: String(form.get('propertyType')),
      city: String(form.get('city') ?? ''),
      state: String(form.get('state') ?? ''),
      locality: String(form.get('locality') ?? ''),
      pincode: String(form.get('pincode') ?? ''),
      bedrooms: Number(form.get('bedrooms')),
      bathrooms: Number(form.get('bathrooms')),
      areaSqFt: Number(form.get('areaSqFt')),
      amenities: form.getAll('amenities').map(String),
    }
    setError('')
    setSaved(false)
    setBusy(true)
    const payload = new FormData()
    payload.append('property', JSON.stringify(data))
    payload.append('keepImageIds', JSON.stringify(currentImages.map((image) => image.fileId)))
    newFiles.forEach((file) => payload.append('images', file))
    try {
      const result = await apiRequest<{ property: Property }>(isEditing ? `/properties/${id}` : '/properties', {
        method: isEditing ? 'PATCH' : 'POST',
        body: payload,
      })
      setInitial(result.property)
      setNewFiles([])
      setRemovedImages([])
      setSaved(true)
      if (!isEditing) navigate(propertyPath(result.property), { replace: true })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The listing could not be saved.') }
    finally { setBusy(false) }
  }

  function chooseFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? [])
    const combined = [...newFiles, ...selected]
    if (combined.length + currentImages.length > 8) { setError('You can add up to eight property photos.'); return }
    setError('')
    setNewFiles(combined)
    event.target.value = ''
  }

  return (
    <div className="property-form-page">
      <Seo title={isEditing ? 'Edit your property | EstateHub' : 'List a property | EstateHub'} description="Update property details and photographs for your EstateHub listing." canonicalPath={isEditing ? `/properties/${id}/edit` : '/properties/new'} robots="noindex,nofollow" />
      <Link className="back-to-list" to={isEditing ? `/properties/${id}` : '/properties'}><ArrowLeft size={15} /> {isEditing ? 'Back to listing' : 'Browse homes'}</Link>
      <header className="property-form-heading"><span className="market-eyebrow">{isEditing ? 'YOUR PROPERTY' : 'A NEW CHAPTER STARTS HERE'}</span><h1>{isEditing ? 'Refine your listing.' : 'Bring your home to market.'}</h1><p>Clear details and good photos help the right people picture life here.</p></header>
      <form className="property-form" onSubmit={submit}>
        <section className="form-section"><span className="market-eyebrow">01 — THE LISTING</span><h2>Tell us about the home</h2>
          <div className="form-grid">
            <label className="wide-field">Listing title<input name="title" minLength={5} maxLength={120} required defaultValue={initial?.title} placeholder="e.g. Sunlit 3 BHK home near Cubbon Park" /></label>
            <label>Description<textarea name="description" rows={5} minLength={20} maxLength={5000} required defaultValue={initial?.description} placeholder="Share what makes this home and its neighbourhood special." /></label>
            <label>Property type<select name="propertyType" required defaultValue={initial?.propertyType ?? ''}><option value="" disabled>Select a type</option>{PROPERTY_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label>Listing for<select name="listingType" required defaultValue={initial?.listingType ?? 'sale'}><option value="sale">Sale</option><option value="rent">Rent</option></select></label>
            <label>Price (₹)<input name="price" type="number" min="1" max="1000000000000" step="1" required defaultValue={initial?.price} placeholder="e.g. 18500000" /></label>
          </div>
        </section>
        <section className="form-section"><span className="market-eyebrow">02 — THE ADDRESS</span><h2>Where will they find it?</h2>
          <div className="form-grid">
            <label>City<input name="city" maxLength={80} required defaultValue={initial?.location.city} placeholder="e.g. Bengaluru" /></label>
            <label>State<select name="state" required defaultValue={initial?.location.state ?? ''}><option value="" disabled>Select a state</option>{INDIA_STATES.map((state) => <option key={state}>{state}</option>)}</select></label>
            <label>Locality / neighbourhood<input name="locality" maxLength={100} required defaultValue={initial?.location.locality} placeholder="e.g. Indiranagar" /></label>
            <label>PIN code <span className="optional-label">Optional</span><input name="pincode" maxLength={10} defaultValue={initial?.location.pincode} placeholder="e.g. 560038" /></label>
          </div>
        </section>
        <section className="form-section"><span className="market-eyebrow">03 — THE SPACE</span><h2>Room to live well</h2>
          <div className="form-grid form-grid-three">
            <label>Bedrooms<select name="bedrooms" required defaultValue={initial?.bedrooms ?? 2}>{Array.from({ length: 21 }, (_, index) => <option key={index} value={index}>{index === 0 ? 'Studio / none' : index}</option>)}</select></label>
            <label>Bathrooms<select name="bathrooms" required defaultValue={initial?.bathrooms ?? 1}>{Array.from({ length: 21 }, (_, index) => <option key={index} value={index}>{index}</option>)}</select></label>
            <label>Area (sq ft)<input name="areaSqFt" type="number" min="1" max="10000000" step="1" required defaultValue={initial?.areaSqFt} placeholder="e.g. 1450" /></label>
          </div>
          <fieldset className="amenity-fieldset"><legend>Amenities <span className="optional-label">Select what applies</span></legend><div className="amenity-options">
            {AMENITY_OPTIONS.map((amenity) => <label key={amenity}><input type="checkbox" name="amenities" value={amenity} defaultChecked={initial?.amenities.includes(amenity)} /><span><Check size={13} />{amenity}</span></label>)}
          </div></fieldset>
        </section>
        <section className="form-section"><span className="market-eyebrow">04 — THE PHOTOGRAPHS</span><h2>Let the light in</h2><p className="form-section-copy">Add up to eight JPEG, PNG or WebP photos. Each image can be up to 8 MB.</p>
          <div className="image-upload-area">
            <label className="upload-prompt"><Upload size={19} /><span><strong>Choose property photos</strong><small>Clear, well-lit photos help people imagine being here.</small></span><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={chooseFiles} /></label>
            <div className="selected-images">
              {currentImages.map((image) => <div className="selected-image" key={image.fileId}><img src={image.url} alt="Current property" /><button type="button" aria-label="Remove current photo" onClick={() => setRemovedImages((items) => [...items, image.fileId])}><X size={15} /></button></div>)}
              {newFiles.map((file, index) => <UploadPreview key={`${file.name}-${index}`} file={file} onRemove={() => setNewFiles((items) => items.filter((_, itemIndex) => itemIndex !== index))} />)}
            </div>
            {newFiles.length + currentImages.length > 0 && <p className="photo-count-label">{newFiles.length + currentImages.length} of 8 photos selected</p>}
          </div>
        </section>
        {error && <p className="property-alert" role="alert">{error}</p>}
        {saved && <p className="property-saved" role="status"><Check size={16} /> Your listing changes have been saved.</p>}
        <div className="property-form-actions"><Link to={isEditing ? `/properties/${id}` : '/properties'}>Cancel</Link><button className="primary-property-button" type="submit" disabled={busy}>{busy ? 'Saving your listing…' : isEditing ? 'Save changes' : 'Publish listing'} {!busy && <ArrowRight size={16} />}</button></div>
      </form>
    </div>
  )
}

function MyPropertiesPage() {
  const { user, loading: authLoading } = useAuth()
  const [items, setItems] = useState<Property[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try { const result = await apiRequest<{ items: Property[] }>('/properties/mine'); setItems(result.items) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Your listings could not be loaded.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { if (!authLoading && user) void load() }, [authLoading, user, load])

  async function deleteProperty(property: Property) {
    if (!window.confirm(`Delete “${property.title}”? This cannot be undone.`)) return
    try {
      await apiRequest(`/properties/${property._id}`, { method: 'DELETE' })
      setItems((current) => current.filter((item) => item._id !== property._id))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The listing could not be deleted.') }
  }

  if (authLoading) return <LoadingState title="Checking your account" />
  if (!user) return <Navigate to="/login" replace />

  return <section className="my-listings-page">
    <Seo title="My property listings | EstateHub" description="Manage your EstateHub property listings and visit requests." canonicalPath="/my-properties" robots="noindex,nofollow" />
    <div className="results-heading"><div><span className="market-eyebrow">YOUR HOMES</span><h1>My listings</h1><p>Keep your property details current and up to date.</p></div><Link className="primary-property-button" to="/properties/new"><Plus size={16} /> List a property</Link></div>
    {error && <p className="property-alert" role="alert">{error}</p>}
    {loading ? <div className="listing-grid">{[1, 2].map((item) => <div className="property-skeleton" key={item}><span /><div><i /><i /></div></div>)}</div>
      : items.length ? <div className="listing-grid">{items.map((property) => <PropertyCard key={property._id} property={property} manage onDelete={deleteProperty} />)}</div>
        : <StatePanel title="Your first listing starts here." detail="Add a few details and photos to introduce your property to the right people." action={<Link className="primary-property-button" to="/properties/new"><Plus size={16} /> Create a listing</Link>} />}
  </section>
}

function LoadingState({ title = 'Finding the right place' }: { title?: string }) {
  return <div className="property-loading"><span className="spinner" />{title}…</div>
}

function UploadPreview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [previewUrl, setPreviewUrl] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <div className="selected-image">
    {previewUrl && <img src={previewUrl} alt={file.name} />}
    <button type="button" aria-label={`Remove ${file.name}`} onClick={onRemove}><X size={15} /></button>
  </div>
}

export { MarketplaceLayout, MyPropertiesPage, PropertyDetailsPage, PropertyFormPage, PropertyListPage }
