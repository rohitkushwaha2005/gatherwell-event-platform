# Gatherwell

Gatherwell is a full-stack event management and free registration app. Organizations can create and publish event pages, customize public registration fields, manage capacity, and export their guest list.

## Stack and architecture

- **Client:** React, Vite, TypeScript, React Router, TanStack Query, and Zod-based request validation patterns.
- **API:** Node.js, Express, TypeScript, REST, Zod request validation, and rate limiting.
- **Data:** PostgreSQL through Prisma. Organizations own events; events own ticket categories and registrations. Landing page sections and registration field definitions are stored as JSON because their shape is intentionally configurable.
- **Security:** bcrypt password hashes, signed HTTP-only JWT cookies, Helmet, authentication rate limits, and organization-scoped database queries. The API gets the organization ID from the verified token, never from the browser request.

## Implemented flows

- Organization signup, sign-in, persistent session, sign-out.
- Dashboard event and registration counts, upcoming and past events, and recent registrants.
- Event creation and editing with dates, location/online format, organizer contact, multiple free ticket categories, capacity, and registration windows.
- Event page editor with editable sections, show/hide, add/remove and ordering, font and accent color, banner and logo uploads. Preview uses the public-page renderer.
- Registration field editor with required/optional controls, nine field types, and choice options.
- Draft/publish/unpublish/close event states and readable public slugs.
- Public event page and dynamic registration form with server-side required/email validation.
- Atomic database capacity decrements inside a transaction, one registration per email per event, confirmation screen, and optional SMTP email.
- Organization-scoped guest list with search, ticket/date filters, attendee answers and contact details, category registration counts, and filtered CSV download.
- Image uploads are limited to JPG, PNG, or WebP files up to 5 MB; files are served from `/uploads`.

## Remaining limits

Ticket QR codes, a platform admin panel, and multiple page templates are outside this iteration. The current UI uses one responsive template. The API tests use a mocked Prisma client; apply the migrations and run a live database flow after PostgreSQL is available.

## Requirements

- Node.js 20 or newer and npm.
- PostgreSQL 14 or newer, available locally or through a hosted PostgreSQL URL.

## Setup

1. Copy `.env.example` to `.env` in the project root and set `DATABASE_URL` and a random `JWT_SECRET` (at least 24 characters).
2. Start a local PostgreSQL database with `docker compose up -d db` (or use another PostgreSQL instance).
3. Install packages: `npm install`.
4. Create Prisma Client and tables: `npm run db:generate` and `npm run db:migrate`.
5. Add local demo data: `npm run db:seed`.
6. Run both apps: `npm run dev`.
7. Open `http://localhost:5173`.

The Vite development server proxies `/api` to Express on port 4000. In production, Express serves the built client from `client/dist`, so the app can use one origin. `CLIENT_ORIGIN` defaults to `http://localhost:5173`; set it to the browser origin if you change the client port.

### Demo credentials

After running the seed script, sign in with:

- Email: `demo@gatherwell.local`
- Password: `Gatherwell123`
- Public event: `/event/field-notes-creative-gathering`

These are local development credentials. Do not use the seeded account as a production account.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string used by Prisma |
| `JWT_SECRET` | Random signing secret for the HTTP-only session cookie |
| `PORT` | API port; defaults to 4000 |
| `CLIENT_ORIGIN` | Allowed browser origin for credentialed API requests |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional confirmation email transport; registration still succeeds if missing |

## Data model

```mermaid
erDiagram
  ORGANIZATION ||--o{ EVENT : owns
  EVENT ||--o{ TICKET_CATEGORY : offers
  EVENT ||--o{ REGISTRATION : receives
  TICKET_CATEGORY ||--o{ REGISTRATION : selected_for
  ORGANIZATION { string id PK; string email UK; string passwordHash }
  EVENT { string id PK; string organizationId FK; string slug UK; json pageConfig; json formConfig; int capacity; int remainingCapacity }
  TICKET_CATEGORY { string id PK; string eventId FK; int quantity; int remainingQuantity }
  REGISTRATION { string id PK; string eventId FK; string ticketCategoryId FK; string email; json answers }
```

The `Registration` table has a unique `(eventId, email)` constraint. A registration transaction atomically decrements both event and ticket remaining capacity before creating the registration, so a full event/category cannot accept another attendee.

## REST API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/dashboard/stats`
- `GET /api/events`, `POST /api/events`, `GET/PUT/DELETE /api/events/:id`
- `POST /api/events/:id/publish`, `POST /api/events/:id/unpublish`, `POST /api/events/:id/close`
- `GET /api/events/:id/registrations`, `GET /api/events/:id/registrations/export`
- `GET /api/events/:id/analytics`, `POST /api/events/:id/media`
- `GET /api/organizations/me`, `PUT /api/organizations/me/logo`
- `GET /api/public/events/:slug`, `POST /api/public/events/:slug/register`
- `GET /api/health`

## Assumptions and known limits

- Events and tickets are free; no payment processor is used.
- One event has one page configuration and one dynamic form configuration, both stored as JSON.
- Organization registration is self-service. There is no platform admin role in this iteration.
- Event date/time is stored as a date and local time string; deployments should agree on a timezone policy before serving multiple regions.
- Email is optional. If SMTP is absent or unavailable, the registration is still saved and its reference appears on the confirmation page.
- The app is designed for a same-origin frontend/API deployment. Configure a secure HTTPS origin and a strong `JWT_SECRET` in production.

## Scripts

- `npm run dev` — start client and API.
- `npm run build` — type-check/build client and compile API.
- `npm run db:generate` — generate Prisma Client.
- `npm run db:migrate` — create/apply a local Prisma migration.
- `npm run db:seed` — upsert the sample organization and event.
- `npm test` — run the API access-control/registration tests and client validation tests. Database-backed integration coverage is still incomplete.
