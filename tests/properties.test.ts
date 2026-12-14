import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import express from 'express'
import cookieParser from 'cookie-parser'
import { after, before, test } from 'node:test'
import { MongoMemoryServer } from 'mongodb-memory-server'

let database: MongoMemoryServer
let api: Server
let apiUrl: string
let storage: {
  uploadCount: number
  deleted: string[]
  upload: (buffer: Buffer, fileName: string, mimeType: string) => Promise<{ fileId: string; url: string }>
  delete: (fileId: string) => Promise<void>
}

before(async () => {
  database = await MongoMemoryServer.create()
  process.env.MONGODB_URI = database.getUri()
  process.env.JWT_SECRET = 'property-test-secret-with-more-than-thirty-two-characters'
  process.env.CLIENT_URL = 'http://localhost:5173'
  process.env.IMAGEKIT_PUBLIC_KEY = 'test-public-key'
  process.env.IMAGEKIT_PRIVATE_KEY = 'test-private-key'
  process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/test'

  storage = {
    uploadCount: 0,
    deleted: [],
    async upload(_buffer, fileName, _mimeType) {
      storage.uploadCount += 1
      return { fileId: `image-${storage.uploadCount}`, url: `https://ik.imagekit.io/test/${fileName}` }
    },
    async delete(fileId) { storage.deleted.push(fileId) },
  }

  const { connectDatabase } = await import('../server/db.js')
  await connectDatabase()
  const [{ authRouter }, { createPropertyRouter, propertyUploadErrorHandler }] = await Promise.all([
    import('../server/routes/auth.js'),
    import('../server/routes/properties.js'),
  ])
  const app = express()
  app.use(express.json({ limit: '16kb' }))
  app.use(cookieParser())
  app.use('/api/auth', authRouter)
  app.use('/api/properties', createPropertyRouter(storage))
  app.use('/api/properties', propertyUploadErrorHandler)
  app.use((_request, response) => response.status(404).json({ message: 'Not found.' }))
  api = createServer(app)
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
  apiUrl = `http://127.0.0.1:${(api.address() as import('node:net').AddressInfo).port}/api`
})

after(async () => {
  await new Promise<void>((resolve, reject) => api?.close((error) => error ? reject(error) : resolve()))
  await import('mongoose').then(({ default: mongoose }) => mongoose.disconnect())
  await database?.stop()
})

type ApiResult = {
  data?: {
    user?: { id: string }
    property?: { _id: string; title: string; images: { fileId: string; url: string }[]; owner: { name: string } }
    items?: { _id: string; title: string }[]
    pagination?: { page: number; limit: number; total: number; pages: number }
    message?: string
  }
  message?: string
}

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(`${apiUrl}${path}`, options)
  return { response, body: await response.json() as ApiResult }
}

async function register(email: string) {
  const response = await request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'EstateHub Tester', email, password: 'ListingTest9!' }),
  })
  assert.equal(response.response.status, 201)
  return {
    id: response.body.data?.user?.id ?? '',
    cookie: response.response.headers.get('set-cookie')?.split(';')[0] ?? '',
  }
}

function propertyDetails(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Sunlit 2 BHK apartment near Indiranagar metro',
    description: 'A thoughtfully planned Bengaluru home with generous daylight and a quiet balcony.',
    price: 18_500_000,
    listingType: 'sale',
    propertyType: 'apartment',
    city: 'Bengaluru',
    state: 'Karnataka',
    locality: 'Indiranagar',
    pincode: '560038',
    bedrooms: 2,
    bathrooms: 2,
    areaSqFt: 1250,
    amenities: ['Parking', 'Lift', 'Balcony'],
    ...overrides,
  }
}

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfoAAAAASUVORK5CYII=', 'base64')

function propertyForm(data: unknown, cookie?: string, imageType = 'image/png', includeImage = true, contents: Buffer = png) {
  const form = new FormData()
  form.append('property', JSON.stringify(data))
  form.append('keepImageIds', JSON.stringify([]))
  if (includeImage) form.append('images', new Blob([Uint8Array.from(contents)], { type: imageType }), 'home.png')
  return {
    method: 'POST',
    headers: cookie ? { Cookie: cookie } : {},
    body: form,
  }
}

function updateForm(data: unknown, keepImageIds: string[], cookie: string, includeImage = false) {
  const form = new FormData()
  form.append('property', JSON.stringify(data))
  form.append('keepImageIds', JSON.stringify(keepImageIds))
  if (includeImage) form.append('images', new Blob([Uint8Array.from(png)], { type: 'image/png' }), 'replacement.png')
  return { method: 'PATCH', headers: { Cookie: cookie }, body: form }
}

test('property listings support uploads, search, pagination, editing, and owner-only deletion', async () => {
  const owner = await register('owner.properties@example.in')
  const otherUser = await register('other.properties@example.in')

  const missingAuth = await request('/properties', propertyForm(propertyDetails()))
  assert.equal(missingAuth.response.status, 401)
  assert.equal(storage.uploadCount, 0)

  const noImage = await request('/properties', propertyForm(propertyDetails(), owner.cookie, 'image/png', false))
  assert.equal(noImage.response.status, 400)

  const unsafeProperty = await request('/properties', propertyForm({ ...propertyDetails(), $where: 'this.owner' }, owner.cookie))
  assert.equal(unsafeProperty.response.status, 400)
  assert.equal(storage.uploadCount, 0)

  const firstCreated = await request('/properties', propertyForm(propertyDetails(), owner.cookie, 'image/png'))
  assert.equal(firstCreated.response.status, 201)
  const first = firstCreated.body.data?.property
  assert.ok(first)
  assert.equal(first.title, 'Sunlit 2 BHK apartment near Indiranagar metro')
  assert.equal(first.images.length, 1)
  assert.equal(first.owner.name, undefined)
  const firstImage = first.images[0]
  assert.ok(firstImage.fileId)
  assert.equal(storage.uploadCount, 1)

  const createSecond = await request('/properties', propertyForm(propertyDetails({
    title: 'Quiet family villa in Whitefield',
    description: 'An airy family home close to Bengaluru International Tech Park and daily conveniences.',
    price: 32_000_000,
    listingType: 'sale',
    propertyType: 'villa',
    locality: 'Whitefield',
    bedrooms: 4,
    bathrooms: 3,
    areaSqFt: 2600,
  }), owner.cookie))
  assert.equal(createSecond.response.status, 201)

  const createRental = await request('/properties', propertyForm(propertyDetails({
    title: 'Warm furnished flat near Adyar beach',
    description: 'A calm Chennai rental with a broad balcony and easy access to neighbourhood shops.',
    price: 65_000,
    listingType: 'rent',
    propertyType: 'apartment',
    city: 'Chennai',
    state: 'Tamil Nadu',
    locality: 'Adyar',
    bedrooms: 2,
    bathrooms: 2,
    areaSqFt: 1180,
  }), otherUser.cookie))
  assert.equal(createRental.response.status, 201)
  const rental = createRental.body.data?.property
  assert.ok(rental)

  const details = await request(`/properties/${first._id}`)
  assert.equal(details.response.status, 200)
  assert.equal(details.body.data?.property?.owner.name, 'EstateHub Tester')

  const filtered = await request('/properties?city=Bengaluru&location=Indiranagar&listingType=sale&propertyType=apartment&priceMin=10000000&priceMax=20000000&bedrooms=2&areaMin=1000&areaMax=1500')
  assert.equal(filtered.response.status, 200)
  assert.equal(filtered.body.data?.items?.length, 1)
  assert.equal(filtered.body.data?.items?.[0]?._id, first._id)

  const keyword = await request('/properties?q=Whitefield')
  assert.equal(keyword.body.data?.items?.length, 1)
  const rentalFilter = await request('/properties?city=Chennai&location=Adyar&listingType=rent')
  assert.equal(rentalFilter.body.data?.items?.length, 1)
  assert.equal(rentalFilter.body.data?.items?.[0]?._id, rental?._id)
  const pages = await request('/properties?limit=1&page=2')
  assert.equal(pages.body.data?.pagination?.page, 2)
  assert.equal(pages.body.data?.pagination?.limit, 1)
  assert.equal(pages.body.data?.pagination?.total, 3)
  assert.equal(pages.body.data?.pagination?.pages, 3)
  assert.equal(pages.body.data?.items?.length, 1)

  const invalidRange = await request('/properties?priceMin=400&priceMax=100')
  assert.equal(invalidRange.response.status, 400)
  const invalidFilter = await request('/properties?propertyType=spaceship')
  assert.equal(invalidFilter.response.status, 400)

  const unauthenticatedMine = await request('/properties/mine')
  assert.equal(unauthenticatedMine.response.status, 401)
  const mine = await request('/properties/mine', { headers: { Cookie: owner.cookie } })
  assert.equal(mine.body.data?.items?.length, 2)

  const invalidUpload = await request('/properties', propertyForm(propertyDetails(), owner.cookie, 'application/pdf'))
  assert.equal(invalidUpload.response.status, 400)
  assert.equal(storage.uploadCount, 3)
  const mismatchedImage = await request('/properties', propertyForm(propertyDetails(), owner.cookie, 'image/png', true, Buffer.from('not a PNG image')))
  assert.equal(mismatchedImage.response.status, 400)
  const oversizedImage = await request('/properties', propertyForm(propertyDetails(), owner.cookie, 'image/png', true, Buffer.concat([png, Buffer.alloc(8 * 1024 * 1024)])))
  assert.equal(oversizedImage.response.status, 413)

  const forbiddenEdit = await request(`/properties/${first._id}`, updateForm(propertyDetails(), [firstImage.fileId], otherUser.cookie, true))
  assert.equal(forbiddenEdit.response.status, 404)
  const forbiddenDelete = await request(`/properties/${first._id}`, { method: 'DELETE', headers: { Cookie: otherUser.cookie } })
  assert.equal(forbiddenDelete.response.status, 404)
  assert.equal((await request(`/properties/${first._id}`)).response.status, 200)

  const forgedImage = await request(`/properties/${first._id}`, updateForm(propertyDetails(), ['image-from-another-listing'], owner.cookie))
  assert.equal(forgedImage.response.status, 400)

  const edited = await request(`/properties/${first._id}`, updateForm(propertyDetails({ title: 'Refined 2 BHK home in Indiranagar' }), [], owner.cookie, true))
  assert.equal(edited.response.status, 200)
  assert.equal(edited.body.data?.property?.title, 'Refined 2 BHK home in Indiranagar')
  assert.deepEqual(edited.body.data?.property?.images.map((image) => image.fileId), ['image-4'])
  assert.deepEqual(storage.deleted, ['image-1'])

  const ownerDelete = await request(`/properties/${first._id}`, { method: 'DELETE', headers: { Cookie: owner.cookie } })
  assert.equal(ownerDelete.response.status, 200)
  assert.equal(storage.deleted.at(-1), 'image-4')
  assert.equal((await request(`/properties/${first._id}`)).response.status, 404)

  const stillPresentRental = await request(`/properties/${rental?._id}`)
  assert.equal(stillPresentRental.response.status, 200)
})
