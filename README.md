# EstateHub

EstateHub is a React + TypeScript frontend backed by an Express API and MongoDB. Modules 1–3 provide account access, property discovery, owner-managed listings, appointment booking, and user dashboards. Module 4 adds production security controls, public property SEO, and Vercel/Render deployment configuration.

## Requirements

- Node.js 22.17.1 (see `.node-version`; supported range is `>=22.12.0 <23`)
- MongoDB running locally or a MongoDB Atlas connection string
- SMTP credentials for password-reset email delivery
- An ImageKit account and API keys for property image uploads

## Local setup

1. Install the locked dependencies with `npm ci`.
2. Copy `.env.example` to `.env`.
3. Set `MONGODB_URI` and a private, randomly generated `JWT_SECRET` (at least 32 characters).
4. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` with an email provider. For Gmail, use `smtp.gmail.com:587`, `SMTP_SECURE=false`, your Gmail address as `SMTP_USER`, and a Google App Password as `SMTP_PASS`.
5. Set `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, and `IMAGEKIT_URL_ENDPOINT` from your ImageKit dashboard.
6. Start both applications with `npm run dev:all`. The frontend runs at `http://localhost:5173`, with `/api` proxied to the API on port 4000.

The API will not start if MongoDB is unavailable or the JWT secret is missing. Password-reset requests return a configuration error until SMTP is configured. Property image uploads return a configuration error until all ImageKit credentials are set. Keep private credentials in `.env`, never in frontend variables or source control.

### Gmail SMTP App Password

1. Enable 2-Step Verification on the Google Account that will send EstateHub mail.
2. Open the account's App Passwords page at `https://myaccount.google.com/apppasswords` and create an app password. Google only shows the generated password once; store it securely.
3. In local `.env` or the Render service's private environment settings, set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER` to the full Gmail address, `SMTP_PASS` to the generated App Password, and `SMTP_FROM` to a sender using that same authorized Gmail address (for example, `EstateHub <your-address@gmail.com>`).
4. For Render, set the production frontend origin as the first entry in `CLIENT_URLS`; password-reset links use that first origin. Never put SMTP settings in Vercel or any `VITE_*` variable.

The legacy `MAIL_FROM` setting remains supported as a fallback for existing local configurations; use `SMTP_FROM` for new deployments.

## Repository safety

- Keep local credentials in `.env`; `.env` and other `.env.*` files are ignored. `.env.example` contains placeholders only and is safe to share.
- Never put backend secrets in `VITE_*` variables; Vite exposes those values to browser code.
- Before committing, review `git status` and the staged file list. If a credential was ever pushed, remove it from the provider and rotate it; deleting the file alone does not revoke it.

## Module 1 — Authentication

- `POST /api/auth/register` — create an account
- `POST /api/auth/login` — sign in; the optional `remember` boolean controls whether the browser cookie persists across sessions
- `POST /api/auth/logout` — clear the session cookie
- `GET /api/auth/me` — retrieve the signed-in user's profile
- `PATCH /api/auth/me` — update the name and phone number
- `POST /api/auth/forgot-password` — send a generic recovery response and email a one-time reset link
- `POST /api/auth/reset-password` — set a new password with the emailed token

Passwords are hashed with bcrypt. Session JWTs are held in `HttpOnly` cookies with production `Secure` settings. `COOKIE_SAME_SITE` controls the cookie policy; local development defaults to `Lax`, while production defaults to `None` for separate frontend/API origins. Reset tokens are random, expire after 30 minutes, and are stored only as SHA-256 hashes. Registration, sign-in, recovery, and API requests are rate-limited.

## Module 2 — Properties

- `GET /api/properties` — public search, filters, and pagination (`q`, `city`, `location`, `propertyType`, `listingType`, `priceMin`, `priceMax`, `bedrooms`, `areaMin`, `areaMax`, `page`, `limit`)
- `GET /api/properties/:id` — public property details
- `GET /api/properties/mine` — current user's listings
- `POST /api/properties` — create a listing with multipart `property` JSON and one or more `images`
- `PATCH /api/properties/:id` — update an owned listing; multipart fields are `property`, `keepImageIds`, and optional new `images`
- `DELETE /api/properties/:id` — delete an owned listing and its ImageKit images

Uploads accept JPEG, PNG, and WebP files with validated image signatures, at most eight photos, and an 8 MB per-image limit. ImageKit file identifiers and URLs are stored on each property so edited or deleted images can be removed. Property management requires the signed-in owner's session.

## Module 3 — Appointments and dashboards

- `POST /api/appointments` — book a visit as a guest or signed-in user with `propertyId`, `visitorName`, `email`, `phone`, `date` (`YYYY-MM-DD`), and `time` (`HH:mm`, India Standard Time)
- `GET /api/appointments/mine` — view appointments associated with the signed-in account
- `PATCH /api/appointments/:id/cancel` — cancel one of the signed-in user's active appointments
- `GET /api/appointments/received` — view requests for properties owned by the signed-in user
- `PATCH /api/appointments/received/:id` — confirm a pending request or cancel a pending/confirmed request with `{ "status": "confirmed" | "cancelled" }`
- `GET /api/appointments/dashboard` — dashboard counts, recent property activity, and upcoming visits

Visit requests start as `pending`. Active duplicate bookings for the same property, visitor, and time are rejected. Only the associated visitor can cancel their own booking; only the property owner can view or update its requests. Guest bookings are not linked to an account and therefore do not appear in a user's appointment history. Appointment times are interpreted and displayed in India Standard Time.

The MongoDB schemas for `User`, `Property`, and `Appointment` are under `server/models`. Module 3 uses the existing MongoDB and JWT configuration and does not add environment variables.

## Validation

- `npm run typecheck` — TypeScript checks for frontend, backend, and integration tests
- `npm run lint` — Oxlint
- `npm run build` — type-check and create the frontend production bundle
- `npm test` — authentication, property, and appointment API integration tests using temporary MongoDB, local SMTP capture, and injected test storage

## Security and SEO

- Helmet supplies secure HTTP headers on API responses. CORS and mutation-origin checks use the comma-separated `CLIENT_URLS` allowlist; `CLIENT_URL` remains supported and is the first allowed origin when `CLIENT_URLS` is not set.
- The API applies a general rate limit and tighter limits to registration, sign-in, and password recovery. JSON requests are capped at 16 KB, and unsafe Mongo-style operators or unexpected fields are rejected.
- Production cookies are `Secure`; `COOKIE_SAME_SITE` must be `lax`, `strict`, or `none`. `SameSite=None` requires HTTPS.
- Public listing and property-detail pages set page-specific titles, descriptions, canonical URLs, Open Graph data, and property structured data. Account, dashboard, appointment, and listing-management screens are `noindex`.
- `public/robots.txt` excludes private routes. The Vite build adds its sitemap directive from `VITE_SITE_URL`; `/sitemap.xml` is generated from currently published MongoDB property listings using `PUBLIC_SITE_URL`.
- Property detail pages use `/properties/:slug/:id`; existing `/properties/:id` links remain supported and canonicalize to the new URL.

## Production deployment

Deployment is prepared but must be configured and verified in your own Vercel, Render, MongoDB Atlas, SMTP, and ImageKit accounts.

### 1. MongoDB Atlas

1. Create a production cluster and database for EstateHub.
2. Create a database user with only the permissions needed for the EstateHub database.
3. Configure Atlas Network Access for the Render service's outbound IP addresses (or a private/static egress arrangement supported by your Render plan). Do not leave `0.0.0.0/0` enabled in production.
4. Copy the Atlas connection string into Render as `MONGODB_URI`; URL-encode any special characters in the database user's password.

### 2. Render API

1. The repository includes a Render Blueprint in `render.yaml`. Review it before importing; applying a Blueprint creates a service and starts its initial deployment.
2. The service uses the repository root, Node.js 22.17.1, build command `npm ci --include=dev && npm run build`, start command `npm run start`, and health check `/api/health`. Automatic deployments on later commits are disabled in the Blueprint.
3. Configure the Blueprint's `sync: false` environment variables in Render (never add backend credentials to Vercel):
   - `NODE_ENV=production`
   - `MONGODB_URI` — the Atlas URI
   - `JWT_SECRET` — a private random value of at least 32 characters
   - `CLIENT_URLS` — the exact frontend origin(s), comma-separated; put the production Vercel origin first
   - `PUBLIC_SITE_URL` — the production frontend origin
   - `COOKIE_SAME_SITE=lax` when using the Vercel same-origin API rewrite below
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — required for password-reset email
   - `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT` — required for property image uploads
4. Render supplies `PORT`. Do not put database, JWT, SMTP, or ImageKit secrets in variables prefixed with `VITE_`.
5. Do not apply the Blueprint until you are ready to create and deploy the Render service. Keep the actual service URL for the Vercel rewrite configuration below.

### 3. Vercel frontend

1. Create a Vercel project from the same repository with the project root as the root directory, build command `npm run build`, output directory `dist`, and Node.js 22.12 or later in the supported 22.x line.
2. In [vercel.json](./vercel.json), replace both occurrences of `YOUR_RENDER_SERVICE` with the actual Render service hostname. The current placeholder is intentional until Render creates the service; it is not deployable as-is.
3. Set the Vercel build variable `VITE_SITE_URL` to the exact production frontend origin, such as `https://your-domain.example`. This makes `robots.txt` reference the correct sitemap.
4. Leave `VITE_API_URL` empty when using the `/api` Vercel rewrite. This makes API requests same-origin in the browser and allows `SameSite=Lax` cookies.
5. Deploy Render first, update the rewrite hostname, then deploy Vercel. Verify sign-in, sign-out, property uploads, and password-reset links on the deployed origins.

If you choose to call Render directly instead of using the Vercel rewrite, set `VITE_API_URL` to the Render API origin, add both frontend origins to `CLIENT_URLS`, and set `COOKIE_SAME_SITE=none` (production cookies remain `Secure`). Some browsers restrict cross-site cookies; a same-site custom domain or same-origin proxy is preferable.

### 4. Post-deployment checks

- Open `https://<frontend-origin>/api/health` and `https://<frontend-origin>/sitemap.xml` through the Vercel rewrites.
- Submit `https://<frontend-origin>/sitemap.xml` in Google Search Console after verifying the site.
- Confirm Atlas connectivity, SMTP delivery, and ImageKit uploads using real credentials. These external integrations cannot be validated until configured.
- Set `CLIENT_URLS` to include only the production origin and any trusted preview origin required for testing. Review/remove preview origins when no longer needed.

`CLIENT_URLS` and `PUBLIC_SITE_URL` must be valid HTTP(S) origins; in production they must use HTTPS. Environment values in `.env.example` are local-development examples, not production credentials.
