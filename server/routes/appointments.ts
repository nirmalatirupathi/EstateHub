import { createHash } from 'node:crypto'
import { Router } from 'express'
import mongoose from 'mongoose'
import { optionalAuth, requireAuth } from '../middleware/auth.js'
import { Appointment } from '../models/Appointment.js'
import { Property } from '../models/Property.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^\+?[0-9\s()-]{10,16}$/
const ACTIVE_STATUSES = ['pending', 'confirmed'] as const
const INDIA_TIME_OFFSET_MINUTES = 330

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(body: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(body).every((key) => allowed.includes(key))
}

function validText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max
}

function validPhone(value: unknown): value is string {
  if (!validText(value, 10, 20) || !PHONE_PATTERN.test(value.trim())) return false
  const digits = value.replace(/\D/g, '').length
  return digits >= 10 && digits <= 15
}

function parseScheduledAt(date: unknown, time: unknown): Date | null {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const calendarDate = new Date(Date.UTC(year, month - 1, day))
  if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day) return null
  const scheduledAt = new Date(Date.UTC(year, month - 1, day, hour, minute) - INDIA_TIME_OFFSET_MINUTES * 60_000)
  return scheduledAt > new Date() ? scheduledAt : null
}

function isDuplicateKey(error: unknown): boolean {
  return isRecord(error) && error.code === 11000
}

function activeKey(propertyId: string, visitorId: string, scheduledAt: Date) {
  return createHash('sha256').update(`${propertyId}:${visitorId}:${scheduledAt.getTime()}`).digest('hex')
}

function invalidId(id: string | undefined) {
  return !id || !mongoose.isValidObjectId(id)
}

export const appointmentRouter = Router()

appointmentRouter.post('/', optionalAuth, async (request, response, next) => {
  try {
    const body: unknown = request.body
    if (!isRecord(body)) return response.status(400).json({ message: 'Appointment details are required.' })
    if (!hasOnlyKeys(body, ['propertyId', 'visitorName', 'email', 'phone', 'date', 'time'])) {
      return response.status(400).json({ message: 'The appointment details contain an unsupported field.' })
    }
    const { propertyId, visitorName, email, phone, date, time } = body
    if (typeof propertyId !== 'string' || !mongoose.isValidObjectId(propertyId)) {
      return response.status(400).json({ message: 'Choose a valid property to visit.' })
    }
    if (!validText(visitorName, 2, 80)) return response.status(400).json({ message: 'Enter a visitor name between 2 and 80 characters.' })
    if (!validText(email, 3, 254) || !EMAIL_PATTERN.test(email.trim())) return response.status(400).json({ message: 'Enter a valid email address.' })
    if (!validPhone(phone)) return response.status(400).json({ message: 'Enter a valid phone number.' })
    const scheduledAt = parseScheduledAt(date, time)
    if (!scheduledAt) return response.status(400).json({ message: 'Choose a valid future visit date and time in India Standard Time.' })

    const property = await Property.findById(propertyId).select('_id title location').lean()
    if (!property) return response.status(404).json({ message: 'This property could not be found.' })

    const normalizedEmail = email.trim().toLowerCase()
    const visitorId = request.userId ? `user:${request.userId}` : `email:${normalizedEmail}`
    try {
      const appointment = await Appointment.create({
        property: property._id,
        ...(request.userId ? { user: request.userId } : {}),
        visitorName: visitorName.trim(),
        visitorEmail: normalizedEmail,
        visitorPhone: phone.trim(),
        scheduledAt,
        activeKey: activeKey(propertyId, visitorId, scheduledAt),
      })
      return response.status(201).json({
        data: {
          appointment: {
            id: appointment.id,
            status: appointment.status,
            scheduledAt: appointment.scheduledAt,
            property: { id: property._id, title: property.title, location: property.location },
          },
        },
      })
    } catch (error) {
      if (isDuplicateKey(error)) return response.status(409).json({ message: 'You already have an active visit request for this property and time.' })
      throw error
    }
  } catch (error) { next(error) }
})

appointmentRouter.get('/mine', requireAuth, async (request, response, next) => {
  try {
    const items = await Appointment.find({ user: request.userId })
      .populate('property', 'title location listingType price images')
      .sort({ scheduledAt: -1 })
      .lean()
    return response.json({ data: { items } })
  } catch (error) { next(error) }
})

appointmentRouter.patch('/:id/cancel', requireAuth, async (request, response, next) => {
  try {
    if (invalidId(request.params.id)) return response.status(400).json({ message: 'Invalid appointment ID.' })
    const appointment = await Appointment.findOne({ _id: request.params.id, user: request.userId }).select('status')
    if (!appointment) return response.status(404).json({ message: 'This appointment could not be found.' })
    if (!ACTIVE_STATUSES.includes(appointment.status as typeof ACTIVE_STATUSES[number])) {
      return response.status(409).json({ message: 'This appointment has already been cancelled.' })
    }
    const cancelled = await Appointment.findOneAndUpdate(
      { _id: appointment._id, user: request.userId, status: { $in: ACTIVE_STATUSES } },
      { $set: { status: 'cancelled' }, $unset: { activeKey: 1 } },
      { returnDocument: 'after' },
    )
    if (!cancelled) return response.status(409).json({ message: 'This appointment can no longer be cancelled.' })
    return response.json({ data: { appointment: { id: cancelled.id, status: cancelled.status } } })
  } catch (error) { next(error) }
})

appointmentRouter.get('/received', requireAuth, async (request, response, next) => {
  try {
    const propertyIds = await Property.find({ owner: request.userId }).distinct('_id')
    const items = await Appointment.find({ property: { $in: propertyIds } })
      .populate('property', 'title location listingType price')
      .sort({ scheduledAt: 1, createdAt: -1 })
      .lean()
    return response.json({ data: { items } })
  } catch (error) { next(error) }
})

appointmentRouter.patch('/received/:id', requireAuth, async (request, response, next) => {
  try {
    if (invalidId(request.params.id)) return response.status(400).json({ message: 'Invalid appointment ID.' })
    const body: unknown = request.body
    if (!isRecord(body) || !hasOnlyKeys(body, ['status']) || (body.status !== 'confirmed' && body.status !== 'cancelled')) {
      return response.status(400).json({ message: 'Choose a valid appointment status.' })
    }
    const appointment = await Appointment.findById(request.params.id).select('property scheduledAt status')
    if (!appointment) return response.status(404).json({ message: 'This appointment could not be found.' })
    const property = await Property.findOne({ _id: appointment.property, owner: request.userId }).select('_id')
    if (!property) return response.status(404).json({ message: 'This appointment could not be found.' })

    if (appointment.status !== 'pending' && !(body.status === 'cancelled' && appointment.status === 'confirmed')) {
      return response.status(409).json({ message: 'This appointment status can no longer be changed.' })
    }
    if (body.status === 'confirmed' && appointment.scheduledAt <= new Date()) {
      return response.status(409).json({ message: 'Past appointments cannot be confirmed.' })
    }
    const allowedStatuses = body.status === 'confirmed' ? ['pending'] : ACTIVE_STATUSES
    const update = body.status === 'cancelled'
      ? { $set: { status: body.status }, $unset: { activeKey: 1 } }
      : { $set: { status: body.status } }
    const updated = await Appointment.findOneAndUpdate(
      { _id: appointment._id, property: property._id, status: { $in: allowedStatuses } },
      update,
      { returnDocument: 'after' },
    )
    if (!updated) return response.status(409).json({ message: 'This appointment status can no longer be changed.' })
    return response.json({ data: { appointment: { id: updated.id, status: updated.status } } })
  } catch (error) { next(error) }
})

appointmentRouter.get('/dashboard', requireAuth, async (request, response, next) => {
  try {
    const now = new Date()
    const propertyIds = await Property.find({ owner: request.userId }).distinct('_id')
    const upcomingQuery = { property: { $in: propertyIds }, status: { $in: ACTIVE_STATUSES }, scheduledAt: { $gte: now } }
    const [properties, totalAppointmentsReceived, upcomingAppointments, upcomingAppointmentsReceived, myBookedAppointments] = await Promise.all([
      Property.find({ owner: request.userId })
        .select('title listingType price location createdAt updatedAt')
        .sort({ updatedAt: -1 })
        .limit(5)
        .lean(),
      Appointment.countDocuments({ property: { $in: propertyIds } }),
      Appointment.find(upcomingQuery)
        .populate('property', 'title location listingType price')
        .sort({ scheduledAt: 1 })
        .limit(10)
        .lean(),
      Appointment.countDocuments(upcomingQuery),
      Appointment.countDocuments({ user: request.userId, status: { $in: ACTIVE_STATUSES }, scheduledAt: { $gte: now } }),
    ])
    const totalProperties = await Property.countDocuments({ owner: request.userId })
    return response.json({
      data: {
        stats: {
          totalProperties,
          activeProperties: totalProperties,
          totalAppointmentsReceived,
          upcomingAppointments: upcomingAppointmentsReceived,
          myBookedAppointments,
        },
        recentProperties: properties,
        upcomingAppointments,
      },
    })
  } catch (error) { next(error) }
})
