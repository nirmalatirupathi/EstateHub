import assert from 'node:assert/strict'
import { after, test } from 'node:test'

const originalFetch = globalThis.fetch

after(() => {
  globalThis.fetch = originalFetch
})

test('ImageKit adapter uploads a buffer and deletes the returned asset ID', async () => {
  process.env.IMAGEKIT_PUBLIC_KEY = 'public_test_key'
  process.env.IMAGEKIT_PRIVATE_KEY = 'private_test_key'
  process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/test'

  const requests: { url: string; method: string; headers: Headers; body?: unknown }[] = []
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)
    requests.push({ url, method, headers, body: init?.body })
    if (url.endsWith('/v1/files/upload')) {
      return Response.json({ fileId: 'ik-file-001', url: 'https://ik.imagekit.io/test/estatehub/home.jpg' })
    }
    if (url.endsWith('/v1/files/ik-file-001')) return new Response(null, { status: 204 })
    return Response.json({ message: 'Unexpected ImageKit endpoint.' }, { status: 500 })
  }

  const { imageKitStorage } = await import('../server/services/propertyImages.js')
  const uploaded = await imageKitStorage.upload(Buffer.from([0xff, 0xd8, 0xff]), 'home.jpg', 'image/jpeg')
  assert.deepEqual(uploaded, { fileId: 'ik-file-001', url: 'https://ik.imagekit.io/test/estatehub/home.jpg' })
  await imageKitStorage.delete(uploaded.fileId)

  const apiRequests = requests.filter(({ method }) => method !== 'GET')
  assert.deepEqual(apiRequests.map(({ method, url }) => ({ method, url })), [
    { method: 'POST', url: 'https://upload.imagekit.io/api/v1/files/upload' },
    { method: 'DELETE', url: 'https://api.imagekit.io/v1/files/ik-file-001' },
  ])
  assert.match(apiRequests[0]?.url ?? '', /\/v1\/files\/upload$/)
  assert.match(apiRequests[1]?.url ?? '', /\/v1\/files\/ik-file-001$/)
  assert.match(apiRequests[0]?.headers.get('authorization') ?? '', /^Basic /)
  assert.equal(apiRequests[0]?.headers.get('authorization')?.includes('private_test_key'), false)
  const form = apiRequests[0]?.body
  assert.ok(form instanceof FormData)
  assert.equal(form.get('folder'), '/estatehub/properties')
  assert.equal(form.get('useUniqueFileName'), 'true')
})
