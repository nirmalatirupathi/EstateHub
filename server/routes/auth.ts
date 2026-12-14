import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { rateLimit } from 'express-rate-limit'
import { config } from '../config.js'
import { requireAuth } from '../middleware/auth.js'
import { User } from '../models/User.js'
import { isEmailConfigured, sendPasswordResetEmail } from '../services/email.js'

export const authRouter = Router()
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many account creation attempts. Please try again later.' } })
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many sign-in attempts. Please try again in 15 minutes.' } })
const resetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many reset requests. Please try again later.' } })
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const cookieOptions = (remember = true) => ({
  httpOnly: true,
  secure: config.cookieSecure,
  sameSite: config.cookieSameSite,
  path: '/',
  ...(remember ? { maxAge: 7 * 24 * 60 * 60 * 1000 } : {}),
})

function hasOnlyKeys(body: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(body).every((key) => allowed.includes(key))
}

function publicUser(user: { _id: unknown; name: string; email: string; phone?: string }) {
  return { id: String(user._id), name: user.name, email: user.email, phone: user.phone ?? '' }
}

function validEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && emailPattern.test(value.trim())
}

function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128 && /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value)
}

function validPhone(value: unknown): value is string | undefined {
  return value === undefined || value === '' || (typeof value === 'string' && /^\+?[0-9\s()-]{10,16}$/.test(value))
}

authRouter.post('/register', registerLimiter, async (request, response, next) => {
  try {
    const body = request.body as Record<string, unknown>
    if (!hasOnlyKeys(body, ['name', 'email', 'password', 'phone'])) return response.status(400).json({ message: 'The registration details contain an unsupported field.' })
    const { name, email, password, phone } = body
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) return response.status(400).json({ message: 'Enter a name between 2 and 80 characters.' })
    if (!validEmail(email)) return response.status(400).json({ message: 'Enter a valid email address.' })
    if (!validPassword(password)) return response.status(400).json({ message: 'Use a password of 8–128 characters with at least one number and one symbol.' })
    if (!validPhone(phone)) return response.status(400).json({ message: 'Enter a valid phone number, including country code if needed.' })
    const normalizedEmail = email.trim().toLowerCase()
    if (await User.exists({ email: normalizedEmail })) return response.status(409).json({ message: 'An account with this email already exists. Try signing in.' })
    const user = await User.create({ name: name.trim(), email: normalizedEmail, phone: phone?.trim(), passwordHash: await bcrypt.hash(password, 12) })
    response.cookie('estatehub_token', jwt.sign({}, config.jwtSecret(), { subject: user.id, expiresIn: '7d' }), cookieOptions())
    return response.status(201).json({ data: { user: publicUser(user) } })
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return response.status(409).json({ message: 'An account with this email already exists. Try signing in.' })
    next(error)
  }
})

authRouter.post('/login', loginLimiter, async (request, response, next) => {
  try {
    const body = request.body as Record<string, unknown>
    if (!hasOnlyKeys(body, ['email', 'password', 'remember'])) return response.status(400).json({ message: 'The sign-in details contain an unsupported field.' })
    const { email, password, remember } = body
    if (remember !== undefined && typeof remember !== 'boolean') return response.status(400).json({ message: 'The remember option must be true or false.' })
    if (!validEmail(email) || typeof password !== 'string' || !password || password.length > 128) return response.status(400).json({ message: 'Enter a valid email and password.' })
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash')
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) return response.status(401).json({ message: 'The email or password you entered is incorrect.' })
    response.cookie('estatehub_token', jwt.sign({}, config.jwtSecret(), { subject: user.id, expiresIn: '7d' }), cookieOptions(remember === true))
    return response.json({ data: { user: publicUser(user) } })
  } catch (error) { next(error) }
})

authRouter.post('/logout', (_request, response) => {
  response.clearCookie('estatehub_token', { httpOnly: true, secure: config.cookieSecure, sameSite: config.cookieSameSite, path: '/' })
  return response.json({ data: { message: 'Signed out.' } })
})

authRouter.get('/me', requireAuth, async (request, response, next) => {
  try {
    const user = await User.findById(request.userId)
    if (!user) return response.status(401).json({ message: 'Your session has expired. Please sign in again.' })
    return response.json({ data: { user: publicUser(user) } })
  } catch (error) { next(error) }
})

authRouter.patch('/me', requireAuth, async (request, response, next) => {
  try {
    const body = request.body as Record<string, unknown>
    if (!hasOnlyKeys(body, ['name', 'phone'])) return response.status(400).json({ message: 'The profile details contain an unsupported field.' })
    const { name, phone } = body
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) return response.status(400).json({ message: 'Enter a name between 2 and 80 characters.' })
    if (!validPhone(phone)) return response.status(400).json({ message: 'Enter a valid phone number, including country code if needed.' })
    const user = await User.findByIdAndUpdate(request.userId, { name: name.trim(), phone: typeof phone === 'string' ? phone.trim() : '' }, { returnDocument: 'after', runValidators: true })
    if (!user) return response.status(404).json({ message: 'Account not found.' })
    return response.json({ data: { user: publicUser(user) } })
  } catch (error) { next(error) }
})

authRouter.post('/forgot-password', resetLimiter, async (request, response, next) => {
  try {
    const body = request.body as Record<string, unknown>
    if (!hasOnlyKeys(body, ['email'])) return response.status(400).json({ message: 'The recovery details contain an unsupported field.' })
    const { email } = body
    if (!validEmail(email)) return response.status(400).json({ message: 'Enter a valid email address.' })
    if (!isEmailConfigured()) return response.status(503).json({ message: 'Password reset email is not configured. Please contact support.' })
    const user = await User.findOne({ email: email.trim().toLowerCase() })
    if (user) {
      const token = randomBytes(32).toString('hex')
      user.resetTokenHash = createHash('sha256').update(token).digest('hex')
      user.resetTokenExpiresAt = new Date(Date.now() + 30 * 60 * 1000)
      await user.save()
      try {
        const resetUrl = new URL('/reset-password', config.clientUrl)
        resetUrl.searchParams.set('token', token)
        await sendPasswordResetEmail(user.email, resetUrl.toString())
      } catch (error) {
        user.resetTokenHash = undefined
        user.resetTokenExpiresAt = undefined
        await user.save()
        return next(error)
      }
    }
    return response.json({ data: { message: 'If an account exists for that email, a reset link is on its way.' } })
  } catch (error) { next(error) }
})

authRouter.post('/reset-password', resetLimiter, async (request, response, next) => {
  try {
    const body = request.body as Record<string, unknown>
    if (!hasOnlyKeys(body, ['token', 'password'])) return response.status(400).json({ message: 'The reset details contain an unsupported field.' })
    const { token, password } = body
    if (typeof token !== 'string' || token.length !== 64) return response.status(400).json({ message: 'This reset link is invalid or has expired. Request a new one to continue.' })
    if (!validPassword(password)) return response.status(400).json({ message: 'Use a password of 8–128 characters with at least one number and one symbol.' })
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const user = await User.findOne({ resetTokenHash: tokenHash, resetTokenExpiresAt: { $gt: new Date() } }).select('+resetTokenHash +resetTokenExpiresAt +passwordHash')
    if (!user) return response.status(400).json({ message: 'This reset link is invalid or has expired. Request a new one to continue.' })
    user.passwordHash = await bcrypt.hash(password, 12)
    user.resetTokenHash = undefined
    user.resetTokenExpiresAt = undefined
    await user.save()
    response.clearCookie('estatehub_token', { httpOnly: true, secure: config.cookieSecure, sameSite: config.cookieSameSite, path: '/' })
    return response.json({ data: { message: 'Your password has been updated. Sign in with your new password.' } })
  } catch (error) { next(error) }
})
