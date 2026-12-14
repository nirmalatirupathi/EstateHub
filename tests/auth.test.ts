import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { SMTPServer } from 'smtp-server'

let database: MongoMemoryServer
let smtp: SMTPServer
let api: Server
let apiUrl: string
let deliveredEmails: string[] = []
let connectDatabase: typeof import('../server/db.js').connectDatabase

before(async () => {
  database = await MongoMemoryServer.create()
  process.env.MONGODB_URI = database.getUri()
  process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters'
  process.env.CLIENT_URL = 'http://localhost:5173'
  process.env.SMTP_HOST = '127.0.0.1'
  process.env.SMTP_USER = 'estatehub-test'
  process.env.SMTP_PASS = 'estatehub-test'
  process.env.SMTP_FROM = 'EstateHub <test@example.test>'
  process.env.SMTP_SECURE = 'false'

  smtp = new SMTPServer({
    authOptional: true,
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    onAuth(_auth, _session, callback) { callback(null, { user: 'estatehub-test' }) },
    onData(stream, _session, callback) {
      const chunks: Buffer[] = []
      stream.on('data', (chunk: Buffer) => chunks.push(chunk))
      stream.on('end', () => {
        deliveredEmails.push(Buffer.concat(chunks).toString())
        callback()
      })
    },
  })
  await new Promise<void>((resolve, reject) => {
    smtp.listen(0, '127.0.0.1', (error?: Error) => error ? reject(error) : resolve())
  })
  process.env.SMTP_PORT = String((smtp.server.address() as AddressInfo).port)

  const db = await import('../server/db.js')
  connectDatabase = db.connectDatabase
  await connectDatabase()
  const { app } = await import('../server/app.js')
  api = createServer(app)
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`
})

after(async () => {
  await new Promise<void>((resolve, reject) => api?.close((error) => error ? reject(error) : resolve()))
  await import('mongoose').then(({ default: mongoose }) => mongoose.disconnect())
  await new Promise<void>((resolve) => smtp?.close(resolve))
  await database?.stop()
})

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(`${apiUrl}/api${path}`, options)
  return { response, body: await response.json() as { data?: { user?: { id: string; name: string; email: string; phone: string }; message?: string }; message?: string } }
}

test('API applies secure headers, CORS allowlisting, and strict request validation', async () => {
  const allowedOrigin = await request('/health', { headers: { Origin: 'http://localhost:5173' } })
  assert.equal(allowedOrigin.response.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  assert.equal(allowedOrigin.response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(allowedOrigin.response.headers.get('x-frame-options'), 'SAMEORIGIN')
  assert.ok(allowedOrigin.response.headers.get('ratelimit-policy'))

  const blockedOrigin = await request('/auth/register', {
    method: 'POST',
    headers: { Origin: 'https://untrusted.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test User', email: 'test@example.in', password: 'HomeSearch9!' }),
  })
  assert.equal(blockedOrigin.response.status, 403)

  const unsafeKey = await request('/auth/register', {
    method: 'POST',
    headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test User', email: 'test@example.in', password: 'HomeSearch9!', $where: 'this.passwordHash' }),
  })
  assert.equal(unsafeKey.response.status, 400)

  const unexpectedField = await request('/auth/register', {
    method: 'POST',
    headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test User', email: 'test@example.in', password: 'HomeSearch9!', role: 'admin' }),
  })
  assert.equal(unexpectedField.response.status, 400)

  const oversized = await request('/auth/login', {
    method: 'POST',
    headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.in', password: 'x'.repeat(20 * 1024) }),
  })
  assert.equal(oversized.response.status, 413)

  const invalidJson = await request('/auth/login', {
    method: 'POST',
    headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
    body: '{',
  })
  assert.equal(invalidJson.response.status, 400)
})

test('public sitemap contains canonical URLs for current property listings', async () => {
  const [{ User }, { Property }] = await Promise.all([
    import('../server/models/User.js'),
    import('../server/models/Property.js'),
  ])
  const owner = await User.create({
    name: 'Sitemap Owner',
    email: 'sitemap.owner@example.in',
    passwordHash: 'test-only-password-hash',
  })
  const property = await Property.create({
    title: 'Sunlit 2 BHK apartment near Indiranagar metro',
    description: 'A bright Bengaluru home with an easy walk to the metro and nearby shops.',
    propertyType: 'apartment',
    listingType: 'sale',
    price: 18_500_000,
    location: { city: 'Bengaluru', state: 'Karnataka', locality: 'Indiranagar' },
    bedrooms: 2,
    bathrooms: 2,
    areaSqFt: 1250,
    amenities: ['Parking'],
    owner: owner._id,
  })
  const response = await fetch(`${apiUrl}/sitemap.xml`)
  const sitemap = await response.text()
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /application\/xml/i)
  assert.match(sitemap, new RegExp(`/properties/sunlit-2-bhk-apartment-near-indiranagar-metro/${property.id}`))
  assert.doesNotMatch(sitemap, /\/dashboard|\/profile|\/login/)
})

function json(body: unknown, cookie?: string): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) }
}

test('registration, sign-in, account profile, and email password reset work end to end', async () => {
  const health = await request('/health')
  assert.equal(health.response.status, 200)

  const invalid = await request('/auth/register', json({ name: 'A', email: 'bad', password: 'short' }))
  assert.equal(invalid.response.status, 400)

  const registered = await request('/auth/register', json({
    name: 'Aarav Sharma',
    email: 'aarav.sharma@example.in',
    phone: '+91 98765 43210',
    password: 'HomeSearch9!',
  }))
  assert.equal(registered.response.status, 201)
  assert.deepEqual(registered.body.data?.user, {
    id: registered.body.data?.user?.id,
    name: 'Aarav Sharma',
    email: 'aarav.sharma@example.in',
    phone: '+91 98765 43210',
  })
  const registerCookie = registered.response.headers.get('set-cookie')
  assert.match(registerCookie ?? '', /estatehub_token=.*HttpOnly.*SameSite=Lax/i)
  const userId = registered.body.data?.user?.id
  assert.ok(userId)

  const duplicate = await request('/auth/register', json({
    name: 'Aarav Sharma', email: 'AARAV.SHARMA@example.in', password: 'HomeSearch9!',
  }))
  assert.equal(duplicate.response.status, 409)

  const unauthorized = await request('/auth/me')
  assert.equal(unauthorized.response.status, 401)

  const cookie = (registerCookie ?? '').split(';')[0]
  const profile = await request('/auth/me', { headers: { Cookie: cookie } })
  assert.equal(profile.response.status, 200)
  assert.equal(profile.body.data?.user?.id, userId)

  const invalidProfile = await request('/auth/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: 'X', phone: 'not a number' }),
  })
  assert.equal(invalidProfile.response.status, 400)

  const updated = await request('/auth/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: 'Aarav S. Sharma', phone: '+91 91234 56789' }),
  })
  assert.equal(updated.response.status, 200)
  assert.equal(updated.body.data?.user?.name, 'Aarav S. Sharma')

  const wrongPassword = await request('/auth/login', json({ email: 'aarav.sharma@example.in', password: 'WrongPass9!' }))
  assert.equal(wrongPassword.response.status, 401)
  const login = await request('/auth/login', json({ email: 'AARAV.SHARMA@example.in', password: 'HomeSearch9!', remember: false }))
  assert.equal(login.response.status, 200)
  const loginCookie = login.response.headers.get('set-cookie')
  assert.match(loginCookie ?? '', /HttpOnly/i)
  assert.doesNotMatch(loginCookie ?? '', /Max-Age/i)

  const unknownReset = await request('/auth/forgot-password', json({ email: 'nobody@example.in' }))
  assert.equal(unknownReset.response.status, 200)
  assert.equal(deliveredEmails.length, 0)
  const resetRequest = await request('/auth/forgot-password', json({ email: 'aarav.sharma@example.in' }))
  assert.equal(resetRequest.response.status, 200)
  assert.equal(deliveredEmails.length, 1)
  assert.match(deliveredEmails[0], /expires in 30 minutes/i)
  const decodedEmail = deliveredEmails[0].replace(/=\r?\n/g, '').replace(/=3D/gi, '=')
  const resetToken = decodedEmail.match(/reset-password\?token=([a-f0-9]{64})/)?.[1]
  assert.ok(resetToken, deliveredEmails[0])

  const invalidToken = await request('/auth/reset-password', json({ token: '0'.repeat(64), password: 'ChangedPass9!' }))
  assert.equal(invalidToken.response.status, 400)
  const reset = await request('/auth/reset-password', json({ token: resetToken, password: 'ChangedPass9!' }))
  assert.equal(reset.response.status, 200)
  const reuse = await request('/auth/reset-password', json({ token: resetToken, password: 'AnotherPass9!' }))
  assert.equal(reuse.response.status, 400)

  const oldPassword = await request('/auth/login', json({ email: 'aarav.sharma@example.in', password: 'HomeSearch9!' }))
  assert.equal(oldPassword.response.status, 401)
  const newPassword = await request('/auth/login', json({ email: 'aarav.sharma@example.in', password: 'ChangedPass9!' }))
  assert.equal(newPassword.response.status, 200)

  const logout = await request('/auth/logout', { method: 'POST' })
  assert.equal(logout.response.status, 200)
  assert.match(logout.response.headers.get('set-cookie') ?? '', /Expires=Thu, 01 Jan 1970/i)
})
