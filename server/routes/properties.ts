import { randomUUID } from 'node:crypto'
import { Router, type Request, type Response, type NextFunction } from 'express'
import mongoose, { type QueryFilter } from 'mongoose'
import multer from 'multer'
import { requireAuth } from '../middleware/auth.js'
import { Property } from '../models/Property.js'
import { imageKitStorage, isImageKitConfigured, type PropertyImageStorage, type ImageUpload } from '../services/propertyImages.js'

const PROPERTY_TYPES = ['apartment', 'independent-house', 'villa', 'plot', 'commercial'] as const
const LISTING_TYPES = ['sale', 'rent'] as const
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const IMAGE_LIMIT = 8
const MAX_FILE_BYTES = 8 * 1024 * 1024
const MAX_TOTAL_BYTES = IMAGE_LIMIT * MAX_FILE_BYTES
const PROPERTY_INPUT_KEYS = new Set([
  'title', 'description', 'price', 'listingType', 'propertyType', 'city', 'state',
  'locality', 'pincode', 'bedrooms', 'bathrooms', 'areaSqFt', 'amenities',
])

type PropertyInput = {
  title: string
  description: string
  price: number
  listingType: typeof LISTING_TYPES[number]
  propertyType: typeof PROPERTY_TYPES[number]
  city: string
  state: string
  locality: string
  pincode: string
  bedrooms: number
  bathrooms: number
  areaSqFt: number
  amenities: string[]
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: IMAGE_LIMIT, fields: 2, fieldSize: 64 * 1024 },
  fileFilter: (_request, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(new Error('Upload JPEG, PNG or WebP images only.'))
      return
    }
    callback(null, true)
  },
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasUnsafeKeys(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasUnsafeKeys)
  if (!isRecord(value)) return false
  return Object.entries(value).some(([key, child]) =>
    key.startsWith('$') || key.includes('.') || ['__proto__', 'prototype', 'constructor'].includes(key) || hasUnsafeKeys(child),
  )
}

function text(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim()
  return normalized.length >= min && normalized.length <= max ? normalized : null
}

function numeric(value: unknown, min: number, max: number, integer = false): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) return null
  return parsed
}

function parsePropertyInput(value: unknown): { input?: PropertyInput; error?: string } {
  let raw = value
  if (typeof value === 'string') {
    try { raw = JSON.parse(value) as unknown }
    catch { return { error: 'Property details must be valid JSON.' } }
  }
  if (!isRecord(raw)) return { error: 'Property details are required.' }
  if (hasUnsafeKeys(raw) || Object.keys(raw).some((key) => !PROPERTY_INPUT_KEYS.has(key))) {
    return { error: 'Property details contain an unsupported field.' }
  }

  const title = text(raw.title, 5, 120)
  const description = text(raw.description, 20, 5000)
  const price = numeric(raw.price, 1, 1_000_000_000_000)
  const city = text(raw.city, 2, 80)
  const state = text(raw.state, 2, 80)
  const locality = text(raw.locality, 2, 100)
  const pincode = raw.pincode === undefined || raw.pincode === '' ? '' : text(raw.pincode, 4, 10)
  const bedrooms = numeric(raw.bedrooms, 0, 20, true)
  const bathrooms = numeric(raw.bathrooms, 0, 20, true)
  const areaSqFt = numeric(raw.areaSqFt, 1, 10_000_000)
  const propertyType = PROPERTY_TYPES.find((type) => type === raw.propertyType)
  const listingType = LISTING_TYPES.find((type) => type === raw.listingType)

  if (!title) return { error: 'Enter a title between 5 and 120 characters.' }
  if (!description) return { error: 'Enter a description between 20 and 5,000 characters.' }
  if (price === null) return { error: 'Enter a valid price greater than zero.' }
  if (!listingType) return { error: 'Choose sale or rent.' }
  if (!propertyType) return { error: 'Choose a supported property type.' }
  if (!city || !state || !locality) return { error: 'Enter a valid city, state and locality.' }
  if (pincode === null) return { error: 'Enter a valid postal code.' }
  if (bedrooms === null || bathrooms === null) return { error: 'Bedrooms and bathrooms must be whole numbers from 0 to 20.' }
  if (areaSqFt === null) return { error: 'Enter a valid area in square feet.' }
  if (!Array.isArray(raw.amenities) || raw.amenities.length > 20 || raw.amenities.some((item) => typeof item !== 'string' || item.trim().length > 40)) {
    return { error: 'Choose up to 20 valid amenities.' }
  }

  return {
    input: {
      title, description, price, listingType, propertyType,
      city, state, locality, pincode,
      bedrooms, bathrooms, areaSqFt,
      amenities: [...new Set(raw.amenities.map((item) => (item as string).trim()).filter(Boolean))],
    },
  }
}

function validImageSignature(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  if (mimeType === 'image/png') return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  if (mimeType === 'image/webp') return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
  return false
}

function imageExtension(mimeType: string): string {
  return mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/png' ? 'png' : 'webp'
}

function safeDeleteImages(storage: PropertyImageStorage, images: ImageUpload[]): Promise<void> {
  return Promise.all(images.map(async ({ fileId }) => {
    try { await storage.delete(fileId) }
    catch (error) { console.error('Unable to remove an ImageKit asset:', error instanceof Error ? error.name : 'UnknownError') }
  })).then(() => undefined)
}

function validateFiles(files: Express.Multer.File[], response: Response): boolean {
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) {
    response.status(413).json({ message: 'Property images must total no more than 64 MB.' })
    return false
  }
  const invalidImage = files.find((file) => !validImageSignature(file.buffer, file.mimetype))
  if (invalidImage) {
    response.status(400).json({ message: 'An uploaded file does not match its declared image type.' })
    return false
  }
  return true
}

function imagesFromRequest(request: Request): Express.Multer.File[] {
  return Array.isArray(request.files) ? request.files as Express.Multer.File[] : []
}

function numberQuery(value: unknown, name: string, response: Response): number | undefined | null {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') {
    response.status(400).json({ message: `${name} must be a single number.` })
    return null
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    response.status(400).json({ message: `${name} must be a valid non-negative number.` })
    return null
  }
  return parsed
}

function escapedRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function populateOwner(query: mongoose.Query<unknown, unknown>) {
  return query.populate('owner', 'name')
}

export function createPropertyRouter(storage: PropertyImageStorage = imageKitStorage) {
  const router = Router()
  const parseUploads = upload.array('images', IMAGE_LIMIT)
  const withUploads = (request: Request, response: Response, next: NextFunction, handler: () => Promise<unknown>) => {
    parseUploads(request, response, (error) => {
      if (error) return next(error)
      void handler().catch(next)
    })
  }

  router.get('/', async (request, response, next) => {
    try {
      const { q, city, location, propertyType, listingType } = request.query
      if ([q, city, location, propertyType, listingType].some((value) => value !== undefined && typeof value !== 'string')) {
        return response.status(400).json({ message: 'Search fields must be single text values.' })
      }
      if (propertyType !== undefined && !PROPERTY_TYPES.includes(propertyType as typeof PROPERTY_TYPES[number])) {
        return response.status(400).json({ message: 'Choose a supported property type.' })
      }
      if (listingType !== undefined && !LISTING_TYPES.includes(listingType as typeof LISTING_TYPES[number])) {
        return response.status(400).json({ message: 'Choose sale or rent.' })
      }

      const priceMin = numberQuery(request.query.priceMin, 'Minimum price', response)
      if (priceMin === null) return
      const priceMax = numberQuery(request.query.priceMax, 'Maximum price', response)
      if (priceMax === null) return
      const areaMin = numberQuery(request.query.areaMin, 'Minimum area', response)
      if (areaMin === null) return
      const areaMax = numberQuery(request.query.areaMax, 'Maximum area', response)
      if (areaMax === null) return
      const bedrooms = numberQuery(request.query.bedrooms, 'Bedrooms', response)
      if (bedrooms === null) return
      if (bedrooms !== undefined && (!Number.isInteger(bedrooms) || bedrooms > 20)) return response.status(400).json({ message: 'Bedrooms must be a whole number from 0 to 20.' })
      if (priceMin !== undefined && priceMax !== undefined && priceMin > priceMax) return response.status(400).json({ message: 'Minimum price cannot exceed maximum price.' })
      if (areaMin !== undefined && areaMax !== undefined && areaMin > areaMax) return response.status(400).json({ message: 'Minimum area cannot exceed maximum area.' })

      const page = numberQuery(request.query.page, 'Page', response) ?? 1
      const limit = numberQuery(request.query.limit, 'Page size', response) ?? 9
      if (page === null || limit === null) return
      if (!Number.isInteger(page) || page < 1) return response.status(400).json({ message: 'Page must be a positive whole number.' })
      if (!Number.isInteger(limit) || limit < 1 || limit > 24) return response.status(400).json({ message: 'Page size must be between 1 and 24.' })

      const filter: QueryFilter<Record<string, unknown>> = {}
      if (typeof city === 'string' && city.trim()) filter['location.city'] = new RegExp(`^${escapedRegex(city.trim())}$`, 'i')
      if (typeof location === 'string' && location.trim()) {
        const pattern = new RegExp(escapedRegex(location.trim()), 'i')
        filter.$or = [{ 'location.locality': pattern }, { 'location.city': pattern }, { 'location.state': pattern }, { 'location.pincode': pattern }]
      }
      if (typeof q === 'string' && q.trim()) {
        const pattern = new RegExp(escapedRegex(q.trim()), 'i')
        filter.$and = [...(filter.$and ?? []), { $or: [{ title: pattern }, { description: pattern }, { 'location.city': pattern }, { 'location.locality': pattern }, { 'location.state': pattern }] }]
      }
      if (typeof propertyType === 'string') filter.propertyType = propertyType
      if (typeof listingType === 'string') filter.listingType = listingType
      if (priceMin !== undefined || priceMax !== undefined) filter.price = { ...(priceMin !== undefined ? { $gte: priceMin } : {}), ...(priceMax !== undefined ? { $lte: priceMax } : {}) }
      if (areaMin !== undefined || areaMax !== undefined) filter.areaSqFt = { ...(areaMin !== undefined ? { $gte: areaMin } : {}), ...(areaMax !== undefined ? { $lte: areaMax } : {}) }
      if (bedrooms !== undefined) filter.bedrooms = { $gte: bedrooms }

      const [items, total] = await Promise.all([
        populateOwner(Property.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean()),
        Property.countDocuments(filter),
      ])
      return response.json({ data: { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } })
    } catch (error) { next(error) }
  })

  router.get('/mine', requireAuth, async (request, response, next) => {
    try {
      const items = await Property.find({ owner: request.userId }).sort({ createdAt: -1 }).lean()
      return response.json({ data: { items } })
    } catch (error) { next(error) }
  })

  router.get('/:id', async (request, response, next) => {
    try {
      if (!mongoose.isValidObjectId(request.params.id)) return response.status(400).json({ message: 'Invalid property ID.' })
      const property = await populateOwner(Property.findById(request.params.id).lean())
      if (!property) return response.status(404).json({ message: 'This property could not be found.' })
      return response.json({ data: { property } })
    } catch (error) { next(error) }
  })

  router.post('/', requireAuth, (request, response, next) => {
    withUploads(request, response, next, async () => {
      const files = imagesFromRequest(request)
      const parsed = parsePropertyInput(request.body.property)
      if (parsed.error || !parsed.input) return response.status(400).json({ message: parsed.error })
      if (files.length === 0) return response.status(400).json({ message: 'Upload at least one property image.' })
      if (!validateFiles(files, response)) return
      if (!isImageKitConfigured()) return response.status(503).json({ message: 'Image uploads are not configured. Set the ImageKit credentials before listing a property.' })

      const uploaded: ImageUpload[] = []
      try {
        for (const [index, file] of files.entries()) {
          uploaded.push(await storage.upload(file.buffer, `${randomUUID()}-${index + 1}.${imageExtension(file.mimetype)}`, file.mimetype))
        }
        const property = await Property.create({
          ...parsed.input,
          location: { city: parsed.input.city, state: parsed.input.state, locality: parsed.input.locality, pincode: parsed.input.pincode },
          images: uploaded,
          owner: request.userId,
        })
        return response.status(201).json({ data: { property } })
      } catch (error) {
        await safeDeleteImages(storage, uploaded)
        next(error)
      }
    })
  })

  router.patch('/:id', requireAuth, (request, response, next) => {
    withUploads(request, response, next, async () => {
      if (!mongoose.isValidObjectId(request.params.id)) return response.status(400).json({ message: 'Invalid property ID.' })
      const property = await Property.findOne({ _id: request.params.id, owner: request.userId })
      if (!property) return response.status(404).json({ message: 'This property could not be found.' })
      const parsed = parsePropertyInput(request.body.property)
      if (parsed.error || !parsed.input) return response.status(400).json({ message: parsed.error })

      let keepImageIds: unknown
      try { keepImageIds = JSON.parse(request.body.keepImageIds ?? '[]') as unknown }
      catch { return response.status(400).json({ message: 'Kept image identifiers must be valid JSON.' }) }
      if (!Array.isArray(keepImageIds) || keepImageIds.some((id) => typeof id !== 'string')) {
        return response.status(400).json({ message: 'Kept image identifiers must be a list of strings.' })
      }
      const previousImages = property.images
      const retainedImages = previousImages.filter((image) => keepImageIds.includes(image.fileId))
      if (retainedImages.length !== new Set(keepImageIds).size) {
        return response.status(400).json({ message: 'One or more selected property images are invalid.' })
      }
      const files = imagesFromRequest(request)
      if (retainedImages.length + files.length > IMAGE_LIMIT) return response.status(400).json({ message: `Keep or upload no more than ${IMAGE_LIMIT} images.` })
      if (retainedImages.length + files.length === 0) return response.status(400).json({ message: 'Keep or upload at least one property image.' })
      if (!validateFiles(files, response)) return
      if (files.length > 0 && !isImageKitConfigured()) return response.status(503).json({ message: 'Image uploads are not configured. Set the ImageKit credentials before adding images.' })

      const uploaded: ImageUpload[] = []
      try {
        for (const [index, file] of files.entries()) {
          uploaded.push(await storage.upload(file.buffer, `${randomUUID()}-${index + 1}.${imageExtension(file.mimetype)}`, file.mimetype))
        }
        property.set({
          ...parsed.input,
          location: { city: parsed.input.city, state: parsed.input.state, locality: parsed.input.locality, pincode: parsed.input.pincode },
          images: [...retainedImages, ...uploaded],
        })
        await property.save()
      } catch (error) {
        await safeDeleteImages(storage, uploaded)
        return next(error)
      }
      await safeDeleteImages(storage, previousImages.filter((image) => !keepImageIds.includes(image.fileId)))
      return response.json({ data: { property } })
    })
  })

  router.delete('/:id', requireAuth, async (request, response, next) => {
    try {
      if (!mongoose.isValidObjectId(request.params.id)) return response.status(400).json({ message: 'Invalid property ID.' })
      const property = await Property.findOneAndDelete({ _id: request.params.id, owner: request.userId })
      if (!property) return response.status(404).json({ message: 'This property could not be found.' })
      await safeDeleteImages(storage, property.images)
      return response.json({ data: { message: 'Property listing deleted.' } })
    } catch (error) { next(error) }
  })

  return router
}

export const propertyRouter = createPropertyRouter()

export function propertyUploadErrorHandler(error: unknown, _request: Request, response: Response, next: NextFunction) {
  if (error instanceof multer.MulterError) {
    const status = error.code === 'LIMIT_FILE_SIZE' || error.code === 'LIMIT_FILE_COUNT' ? 413 : 400
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Each property image must be 8 MB or smaller.'
      : error.code === 'LIMIT_FILE_COUNT'
        ? `Upload no more than ${IMAGE_LIMIT} images.`
        : 'The property image upload is invalid.'
    response.status(status).json({ message })
    return
  }
  if (error instanceof Error && error.message === 'Upload JPEG, PNG or WebP images only.') {
    response.status(400).json({ message: error.message })
    return
  }
  next(error)
}
