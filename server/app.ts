import express, { type ErrorRequestHandler } from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import mongoose from 'mongoose'
import { rateLimit } from 'express-rate-limit'
import { authRouter } from './routes/auth.js'
import { propertyRouter, propertyUploadErrorHandler } from './routes/properties.js'
import { appointmentRouter } from './routes/appointments.js'
import { seoRouter } from './routes/seo.js'
import { config } from './config.js'

export const app = express()
app.disable('x-powered-by')
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1)
app.use(helmet({ hsts: process.env.NODE_ENV === 'production' ? undefined : false }))
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || config.clientUrls.includes(origin)),
  credentials: true,
}))
app.use((request, response, next) => {
  const isMutation = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)
  const origin = request.get('origin')
  if (isMutation && origin && !config.clientUrls.includes(origin)) {
    response.status(403).json({ message: 'This request origin is not allowed.' })
    return
  }
  next()
})
app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many requests. Please try again shortly.' },
}))
app.use(express.json({ limit: '16kb', strict: true }))
app.use((request, response, next) => {
  function hasUnsafeKeys(value: unknown): boolean {
    if (Array.isArray(value)) return value.some(hasUnsafeKeys)
    if (typeof value !== 'object' || value === null) return false
    return Object.entries(value).some(([key, child]) =>
      key.startsWith('$') || key.includes('.') || ['__proto__', 'prototype', 'constructor'].includes(key) || hasUnsafeKeys(child),
    )
  }

  if (hasUnsafeKeys(request.body)) {
    response.status(400).json({ message: 'The request contains an unsupported field.' })
    return
  }
  next()
})
app.use(cookieParser())
app.get('/api/health', (_request, response) => response.json({ status: 'ok' }))
app.use('/api/auth', (request, response, next) => {
  const expectsBody = (request.method === 'POST' && request.path !== '/logout') || request.method === 'PATCH'
  if (expectsBody && (!request.body || typeof request.body !== 'object' || Array.isArray(request.body))) {
    response.status(400).json({ message: 'The request body must be a JSON object.' })
    return
  }
  next()
})
app.use('/api/auth', authRouter)
app.use('/api/properties', propertyRouter)
app.use('/api/properties', propertyUploadErrorHandler)
app.use('/api/appointments', appointmentRouter)
app.use('/', seoRouter)
app.use((_request, response) => response.status(404).json({ message: 'The requested endpoint was not found.' }))

const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (response.headersSent) return
  if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.too.large') {
    response.status(413).json({ message: 'The request body is too large.' })
    return
  }
  if (error instanceof SyntaxError && 'body' in error) {
    response.status(400).json({ message: 'The request body must be valid JSON.' })
    return
  }
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    response.status(400).json({ message: 'The supplied information is invalid.' })
    return
  }
 console.error(
  'Unhandled API request error:',
  error instanceof Error
    ? `${error.name}: ${error.message}`
    : 'UnknownError'
) 
 response.status(500).json({ message: 'We could not complete that request. Please try again.' })
}
app.use(errorHandler)
