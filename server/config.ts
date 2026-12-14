import 'dotenv/config'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

function parseOrigin(value: string, name: string): string {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error()
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') throw new Error()
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error()
    return url.origin
  } catch {
    throw new Error(`${name} must be a valid${process.env.NODE_ENV === 'production' ? ' HTTPS' : ''} origin without a path.`)
  }
}

const clientUrls = [...new Set(
  (process.env.CLIENT_URLS ?? process.env.CLIENT_URL ?? 'http://localhost:5173')
    .split(',')
    .map((value) => parseOrigin(value.trim(), 'CLIENT_URLS')),
)]
const cookieSameSite = process.env.COOKIE_SAME_SITE
  ?? (process.env.NODE_ENV === 'production' ? 'none' : 'lax')
if (!['lax', 'strict', 'none'].includes(cookieSameSite)) {
  throw new Error('COOKIE_SAME_SITE must be lax, strict, or none.')
}
const cookieSecure = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true'
if (cookieSameSite === 'none' && !cookieSecure) {
  throw new Error('COOKIE_SAME_SITE=none requires secure cookies.')
}
const port = Number(process.env.PORT ?? 4000)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.')
}
const smtpPort = Number(process.env.SMTP_PORT ?? 587)
if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
  throw new Error('SMTP_PORT must be a valid TCP port.')
}
if (process.env.SMTP_SECURE !== undefined && !['true', 'false'].includes(process.env.SMTP_SECURE)) {
  throw new Error('SMTP_SECURE must be true or false.')
}

export const config = {
  port,
  mongoUri: () => required('MONGODB_URI'),
  jwtSecret: () => {
    const secret = required('JWT_SECRET')
    if (secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters long.')
    return secret
  },
  clientUrl: clientUrls[0]!,
  clientUrls,
  publicSiteUrl: parseOrigin(process.env.PUBLIC_SITE_URL ?? clientUrls[0]!, 'PUBLIC_SITE_URL'),
  cookieSecure,
  cookieSameSite: cookieSameSite as 'lax' | 'strict' | 'none',
  smtp: {
    host: process.env.SMTP_HOST,
    port: smtpPort,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM || process.env.MAIL_FROM,
  },
  imageKit: {
    publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
    privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
    urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
  },
}

export function validateEnvironment(): void {
  config.jwtSecret()
  const mailSettings = [config.smtp.host, config.smtp.user, config.smtp.pass, config.smtp.from]
  if (mailSettings.some(Boolean) && mailSettings.some((value) => !value)) {
    throw new Error('SMTP configuration is incomplete; set host, user, password, and sender together.')
  }
  const imageKitSettings = [config.imageKit.publicKey, config.imageKit.privateKey, config.imageKit.urlEndpoint]
  if (imageKitSettings.some(Boolean) && imageKitSettings.some((value) => !value)) {
    throw new Error('ImageKit configuration is incomplete; set all three ImageKit values together.')
  }
  if (config.imageKit.urlEndpoint) {
    let endpoint: URL
    try {
      endpoint = new URL(config.imageKit.urlEndpoint)
    } catch {
      throw new Error('IMAGEKIT_URL_ENDPOINT must be a valid HTTPS URL.')
    }
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error('IMAGEKIT_URL_ENDPOINT must be a valid HTTPS URL.')
    }
  }
}
