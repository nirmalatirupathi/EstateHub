import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import cookieParser from 'cookie-parser'
import express from 'express'
import { after, before, test } from 'node:test'
import { MongoMemoryServer } from 'mongodb-memory-server'

let database: MongoMemoryServer
let api: Server
let apiUrl: string

before(async () => {
  database = await MongoMemoryServer.create()
  process.env.MONGODB_URI = database.getUri()
  process.env.JWT_SECRET = 'appointment-test-secret-with-more-than-thirty-two-characters'
  process.env.CLIENT_URL = 'http://localhost:5173'

  const { connectDatabase } = await import('../server/db.js')
  await connectDatabase()
  const [{ authRouter }, { appointmentRouter }, { Appointment }, { Property }] = await Promise.all([
    import('../server/routes/auth.js'),
    import('../server/routes/appointments.js'),
    import('../server/models/Appointment.js'),
    import('../server/models/Property.js'),
  ])
  await Appointment.init()

  const app = express()
  app.use(express.json({ limit: '16kb' }))
  app.use(cookieParser())
  app.use('/api/auth', authRouter)
  app.use('/api/appointments', appointmentRouter)
  app.use((_request, response) => response.status(404).json({ message: 'Not found.' }))
  api = createServer(app)
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}/api`

  const ownerResponse = await request('/auth/register', json({
    name: 'EstateHub Owner',
    email: 'appointments.owner@example.in',
    password: 'AppointmentTest9!',
  }))
  assert.equal(ownerResponse.response.status, 201)
  const ownerId = ownerResponse.body.data?.user?.id
  assert.ok(ownerId)
  await Property.create({
    title: 'Quiet 2 BHK home near Cubbon Park',
    description: 'A bright and peaceful Bengaluru home within easy reach of parks and local shops.',
    propertyType: 'apartment',
    listingType: 'sale',
    price: 18_500_000,
    location: { city: 'Bengaluru', state: 'Karnataka', locality: 'Vasanth Nagar' },
    bedrooms: 2,
    bathrooms: 2,
    areaSqFt: 1250,
    amenities: ['Parking'],
    images: [],
    owner: ownerId,
  })
})

after(async () => {
  await new Promise<void>((resolve, reject) => api?.close((error) => error ? reject(error) : resolve()))
  await import('mongoose').then(({ default: mongoose }) => mongoose.disconnect())
  await database?.stop()
})

type AppointmentRecord = {
  _id?: string
  id?: string
  status: string
  visitorName?: string
  visitorEmail?: string
  visitorPhone?: string
  scheduledAt?: string
  property?: { _id?: string; title: string }
}

type ApiResult = {
  data?: {
    user?: { id: string }
    appointment?: AppointmentRecord
    items?: AppointmentRecord[]
    stats?: {
      totalProperties: number
      activeProperties: number
      totalAppointmentsReceived: number
      upcomingAppointments: number
      myBookedAppointments: number
    }
    recentProperties?: { title: string }[]
    upcomingAppointments?: AppointmentRecord[]
  }
  message?: string
}

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(`${apiUrl}${path}`, options)
  return { response, body: await response.json() as ApiResult }
}

function json(body: unknown, cookie?: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  }
}

async function register(email: string) {
  const result = await request('/auth/register', json({
    name: 'EstateHub Visitor',
    email,
    phone: '+91 98765 43210',
    password: 'AppointmentTest9!',
  }))
  assert.equal(result.response.status, 201)
  return result.response.headers.get('set-cookie')?.split(';')[0] ?? ''
}

function futureSlot(daysAhead: number) {
  const date = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return { date: `${values.year}-${values.month}-${values.day}`, time: '10:30' }
}

function booking(propertyId: string, slot: ReturnType<typeof futureSlot>, overrides: Record<string, unknown> = {}) {
  return {
    propertyId,
    visitorName: 'Priya Iyer',
    email: 'priya.iyer@example.in',
    phone: '+91 98765 43210',
    ...slot,
    ...overrides,
  }
}

test('guest and registered bookings validate, authorize, transition, and populate dashboard data', async () => {
  const { Property } = await import('../server/models/Property.js')
  const property = await Property.findOne({ title: 'Quiet 2 BHK home near Cubbon Park' }).lean()
  assert.ok(property)
  const propertyId = property._id.toString()
  const guestSlot = futureSlot(3)

  const unauthenticatedList = await request('/appointments/mine')
  assert.equal(unauthenticatedList.response.status, 401)
  const unauthenticatedRequests = await request('/appointments/received')
  assert.equal(unauthenticatedRequests.response.status, 401)
  const unsupportedField = await request('/appointments', json({ ...booking(propertyId, guestSlot), status: 'confirmed' }))
  assert.equal(unsupportedField.response.status, 400)
  const guestBooking = await request('/appointments', json(booking(propertyId, guestSlot)))
  assert.equal(guestBooking.response.status, 201)
  assert.equal(guestBooking.body.data?.appointment?.status, 'pending')
  const guestAppointmentId = guestBooking.body.data?.appointment?.id
  assert.ok(guestAppointmentId)

  const duplicateGuest = await request('/appointments', json(booking(propertyId, guestSlot)))
  assert.equal(duplicateGuest.response.status, 409)

  const invalidDate = await request('/appointments', json(booking(propertyId, { date: '2026-02-31', time: '10:30' })))
  assert.equal(invalidDate.response.status, 400)
  const invalidTime = await request('/appointments', json(booking(propertyId, { date: futureSlot(3).date, time: '25:30' })))
  assert.equal(invalidTime.response.status, 400)
  const invalidEmail = await request('/appointments', json(booking(propertyId, guestSlot, { email: 'not-an-email' })))
  assert.equal(invalidEmail.response.status, 400)
  const invalidPhone = await request('/appointments', json(booking(propertyId, guestSlot, { phone: '12' })))
  assert.equal(invalidPhone.response.status, 400)
  const phoneWithoutDigits = await request('/appointments', json(booking(propertyId, guestSlot, { phone: '----------' })))
  assert.equal(phoneWithoutDigits.response.status, 400)
  const pastBooking = await request('/appointments', json(booking(propertyId, { date: '2000-01-01', time: '10:30' })))
  assert.equal(pastBooking.response.status, 400)

  const memberCookie = await register('appointments.member@example.in')
  const memberSlot = futureSlot(4)
  const memberBooking = await request('/appointments', json(booking(propertyId, memberSlot, {
    email: 'priya.member@example.in',
  }), memberCookie))
  assert.equal(memberBooking.response.status, 201)
  const memberAppointmentId = memberBooking.body.data?.appointment?.id
  assert.ok(memberAppointmentId)

  const memberAppointments = await request('/appointments/mine', { headers: { Cookie: memberCookie } })
  assert.equal(memberAppointments.response.status, 200)
  assert.equal(memberAppointments.body.data?.items?.length, 1)
  assert.equal(memberAppointments.body.data?.items?.[0]?.property?.title, property.title)
  assert.equal(memberAppointments.body.data?.items?.[0]?.visitorEmail, 'priya.member@example.in')
  const memberCannotSeeReceivedRequests = await request('/appointments/received', { headers: { Cookie: memberCookie } })
  assert.equal(memberCannotSeeReceivedRequests.response.status, 200)
  assert.equal(memberCannotSeeReceivedRequests.body.data?.items?.length, 0)

  const unauthenticatedCancel = await request(`/appointments/${guestAppointmentId}/cancel`, { method: 'PATCH' })
  assert.equal(unauthenticatedCancel.response.status, 401)
  const memberCannotCancelGuestBooking = await request(`/appointments/${guestAppointmentId}/cancel`, {
    method: 'PATCH',
    headers: { Cookie: memberCookie },
  })
  assert.equal(memberCannotCancelGuestBooking.response.status, 404)

  const ownerLogin = await request('/auth/login', json({
    email: 'appointments.owner@example.in',
    password: 'AppointmentTest9!',
  }))
  const ownerCookie = ownerLogin.response.headers.get('set-cookie')?.split(';')[0] ?? ''
  assert.equal(ownerLogin.response.status, 200)

  const received = await request('/appointments/received', { headers: { Cookie: ownerCookie } })
  assert.equal(received.response.status, 200)
  assert.equal(received.body.data?.items?.length, 2)
  assert.equal(received.body.data?.items?.[0]?.visitorEmail, 'priya.iyer@example.in')

  const ownerAppointmentId = guestAppointmentId

  const memberCannotManageRequest = await request(`/appointments/received/${ownerAppointmentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: memberCookie },
    body: JSON.stringify({ status: 'confirmed' }),
  })
  assert.equal(memberCannotManageRequest.response.status, 404)
  const invalidStatus = await request(`/appointments/received/${ownerAppointmentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: JSON.stringify({ status: 'completed' }),
  })
  assert.equal(invalidStatus.response.status, 400)

  const ownerDashboard = await request('/appointments/dashboard', { headers: { Cookie: ownerCookie } })
  assert.equal(ownerDashboard.body.data?.stats?.totalProperties, 1)
  assert.equal(ownerDashboard.body.data?.stats?.activeProperties, 1)
  assert.equal(ownerDashboard.body.data?.stats?.totalAppointmentsReceived, 2)
  assert.equal(ownerDashboard.body.data?.stats?.upcomingAppointments, 2)
  assert.equal(ownerDashboard.body.data?.upcomingAppointments?.length, 2)
  assert.equal(ownerDashboard.body.data?.recentProperties?.[0]?.title, property.title)

  const memberDashboard = await request('/appointments/dashboard', { headers: { Cookie: memberCookie } })
  assert.equal(memberDashboard.body.data?.stats?.totalProperties, 0)
  assert.equal(memberDashboard.body.data?.stats?.myBookedAppointments, 1)

  const confirmed = await request(`/appointments/received/${ownerAppointmentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: JSON.stringify({ status: 'confirmed' }),
  })
  assert.equal(confirmed.response.status, 200)
  assert.equal(confirmed.body.data?.appointment?.status, 'confirmed')
  const repeatedConfirmation = await request(`/appointments/received/${ownerAppointmentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: JSON.stringify({ status: 'confirmed' }),
  })
  assert.equal(repeatedConfirmation.response.status, 409)

  const ownerCancelled = await request(`/appointments/received/${ownerAppointmentId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
    body: JSON.stringify({ status: 'cancelled' }),
  })
  assert.equal(ownerCancelled.response.status, 200)
  assert.equal(ownerCancelled.body.data?.appointment?.status, 'cancelled')
  const visitorCancelled = await request(`/appointments/${memberAppointmentId}/cancel`, {
    method: 'PATCH',
    headers: { Cookie: memberCookie },
  })
  assert.equal(visitorCancelled.response.status, 200)
  assert.equal(visitorCancelled.body.data?.appointment?.status, 'cancelled')
  const cancelledAgain = await request(`/appointments/${memberAppointmentId}/cancel`, {
    method: 'PATCH',
    headers: { Cookie: memberCookie },
  })
  assert.equal(cancelledAgain.response.status, 409)

  const bookingAfterCancellation = await request('/appointments', json(booking(propertyId, guestSlot)))
  assert.equal(bookingAfterCancellation.response.status, 201)
  const dashboardAfterChanges = await request('/appointments/dashboard', { headers: { Cookie: ownerCookie } })
  assert.equal(dashboardAfterChanges.body.data?.stats?.totalAppointmentsReceived, 3)
  assert.equal(dashboardAfterChanges.body.data?.stats?.upcomingAppointments, 1)
})
