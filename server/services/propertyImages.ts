import { ImageKit, toFile } from '@imagekit/nodejs'
import { config } from '../config.js'

export type ImageUpload = {
  fileId: string
  url: string
}

export interface PropertyImageStorage {
  upload(buffer: Buffer, fileName: string, mimeType: string): Promise<ImageUpload>
  delete(fileId: string): Promise<void>
}

export function isImageKitConfigured(): boolean {
  const { publicKey, privateKey, urlEndpoint } = config.imageKit
  return Boolean(publicKey && privateKey && urlEndpoint)
}

function createImageKitClient(): ImageKit {
  if (!isImageKitConfigured() || !config.imageKit.privateKey) {
    throw new Error('Image uploads are not configured. Set IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT.')
  }
  return new ImageKit({ privateKey: config.imageKit.privateKey })
}

export const imageKitStorage: PropertyImageStorage = {
  async upload(buffer, fileName, mimeType) {
    const client = createImageKitClient()
    const file = await toFile(buffer, fileName, { type: mimeType })
    const result = await client.files.upload({
      file,
      fileName,
      folder: '/estatehub/properties',
      useUniqueFileName: true,
    })
    if (!result.fileId || !result.url) throw new Error('ImageKit did not return an image URL and file identifier.')
    return { fileId: result.fileId, url: result.url }
  },
  async delete(fileId) {
    await createImageKitClient().files.delete(fileId)
  },
}
