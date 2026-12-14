import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { config } from '../config.js'
import { User } from '../models/User.js'

declare global {
  namespace Express {
    interface Request { userId?: string }
  }
}

export async function requireAuth(request: Request, response: Response, next: NextFunction) {
  const token = request.cookies?.estatehub_token
  if (!token) return response.status(401).json({ message: 'Not authenticated.' })
  let payload: string | jwt.JwtPayload
  try {
    payload = jwt.verify(token, config.jwtSecret())
  } catch {
    return response.status(401).json({ message: 'Your session has expired. Please sign in again.' })
  }
  if (typeof payload === 'string' || !mongoose.isValidObjectId(payload.sub)) {
    return response.status(401).json({ message: 'Your session has expired. Please sign in again.' })
  }
  const user = await User.findById(payload.sub).select('_id').lean()
  if (!user) return response.status(401).json({ message: 'Your session has expired. Please sign in again.' })
  request.userId = user._id.toString()
  next()
}

export async function optionalAuth(request: Request, response: Response, next: NextFunction) {
  const token = request.cookies?.estatehub_token
  if (!token) {
    next()
    return
  }

  let payload: string | jwt.JwtPayload
  try {
    payload = jwt.verify(token, config.jwtSecret())
  } catch {
    response.status(401).json({ message: 'Your session has expired. Please sign in again.' })
    return
  }
  if (typeof payload === 'string' || !mongoose.isValidObjectId(payload.sub)) {
    response.status(401).json({ message: 'Your session has expired. Please sign in again.' })
    return
  }

  const user = await User.findById(payload.sub).select('_id').lean()
  if (!user) {
    response.status(401).json({ message: 'Your session has expired. Please sign in again.' })
    return
  }
  request.userId = user._id.toString()
  next()
}
