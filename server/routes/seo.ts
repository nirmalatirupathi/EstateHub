import { Router } from 'express'
import { Property } from '../models/Property.js'
import { config } from '../config.js'
import { propertyPath } from '../../src/lib/propertyUrl.js'

const SITEMAP_LIMIT = 49_999
const router = Router()

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (character) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    "'": '&apos;',
    '"': '&quot;',
  })[character]!)
}

router.get('/sitemap.xml', async (_request, response, next) => {
  try {
    const properties = await Property.find()
      .select('_id title')
      .sort({ updatedAt: -1 })
      .limit(SITEMAP_LIMIT)
      .lean()
    const urls = [
      `<url><loc>${escapeXml(`${config.publicSiteUrl}/properties`)}</loc></url>`,
      ...properties.map((property) => {
        const path = propertyPath({ _id: property._id.toString(), title: property.title })
        const loc = new URL(path, config.publicSiteUrl).toString()
        return `<url><loc>${escapeXml(loc)}</loc></url>`
      }),
    ]
    response
      .status(200)
      .type('application/xml')
      .set('Cache-Control', 'public, max-age=3600')
      .send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`)
  } catch (error) {
    next(error)
  }
})

export { router as seoRouter }
