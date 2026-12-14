import { useEffect } from 'react'

type SeoProps = {
  title: string
  description: string
  canonicalPath: string
  robots?: string
  image?: string
  type?: 'website' | 'article'
  structuredData?: Record<string, unknown>
}

function setMeta(name: string, value: string, property = false) {
  const attribute = property ? 'property' : 'name'
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`)
  if (!meta) {
    meta = document.createElement('meta')
    meta.setAttribute(attribute, name)
    document.head.append(meta)
  }
  meta.content = value
}

export function Seo({ title, description, canonicalPath, robots = 'index,follow', image, type = 'website', structuredData }: SeoProps) {
  const structuredDataJson = structuredData ? JSON.stringify(structuredData) : ''
  useEffect(() => {
    const siteUrl = import.meta.env.VITE_SITE_URL || window.location.origin
    const canonicalUrl = new URL(canonicalPath, siteUrl).toString()
    const metaDescription = description.replace(/\s+/g, ' ').trim().slice(0, 160)
    document.title = title
    setMeta('description', metaDescription)
    setMeta('robots', robots)
    setMeta('og:title', title, true)
    setMeta('og:description', metaDescription, true)
    setMeta('og:type', type, true)
    setMeta('og:url', canonicalUrl, true)
    setMeta('og:site_name', 'EstateHub', true)
    setMeta('twitter:card', image ? 'summary_large_image' : 'summary')

    if (image) setMeta('og:image', image, true)
    else document.head.querySelector('meta[property="og:image"]')?.remove()

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.append(canonical)
    }
    canonical.href = canonicalUrl

    let jsonLd = document.getElementById('estatehub-jsonld')
    if (structuredDataJson) {
      if (!jsonLd) {
        jsonLd = document.createElement('script')
        jsonLd.id = 'estatehub-jsonld'
        jsonLd.setAttribute('type', 'application/ld+json')
        document.head.append(jsonLd)
      }
      jsonLd.textContent = structuredDataJson
    } else {
      jsonLd?.remove()
    }
  }, [title, description, canonicalPath, robots, image, type, structuredDataJson])

  return null
}
