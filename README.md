# Gatherwell Event Platform

Gatherwell is a full-stack event management and free-registration application built for the Addon Shareware Private Limited junior full-stack hiring assignment. Organizations can manage events, publish public event pages, collect registrations, and review or export participant information.

This README describes the current repository state. It distinguishes working features from assignment requirements that are partial or not implemented so the project can be reviewed accurately.

## Assignment coverage

| Assignment area | Current status | Notes |
| --- | --- | --- |
| Organization authentication and tenant isolation | Implemented | Registration, login, logout, bcrypt hashes, signed HTTP-only session cookies, protected APIs, and organization-scoped event queries. Organization logo upload has an API endpoint, but no upload control in signup or workspace settings. |
| Organization dashboard | Implemented | Event and registration totals, upcoming and past event lists, recent registrations, and a create-event action. There is no organization settings screen. |
| Event creation and editing | Partial | Basic event details can be created and edited. The creation screen is a single form; its progress indicator is not a multi-step wizard. Creation supports one ticket category; additional categories can be managed in the event details editor. |
| Landing page builder | Partial | One responsive template supports title, font, accent color, generic sections, visibility, add/remove/reorder, banner/logo upload controls, and preview. Sections are not separate specialized modules for speakers, sponsors, highlights, or other section types. In Vite development, `/uploads` is not proxied, so uploaded images need same-origin access to render. |
| Dynamic registration form | Implemented | Supports short text, long text, email, phone, number, dropdown, radio, checkbox, and date fields; labels, required state, options, and ordering; client and server validation. |
| Tickets and capacity | Implemented | Free ticket categories, event capacity, registration window, remaining seats, and transaction-based capacity checks. There is no payment flow. |
| Publish and public event links | Implemented | Readable unique slugs, publish, unpublish, close, and reopen through publishing. Draft pages are not publicly accessible. |
| Public registration | Implemented | Dynamic form, ticket choice, duplicate-email constraint, registration reference, confirmation screen, and optional SMTP email. |
| Participant management | Implemented | Search, ticket/date filters, attendee details and answers, category registration counts, and filtered CSV export. |
| Analytics | Partial | API reports total registrations, remaining capacity, category counts, and daily counts. The dashboard shows category counts, but has no registration chart or Recharts integration. |
| Event cancellation and deletion UX | Partial | An authenticated delete API exists, but there is no delete/cancel control or confirmation dialog in the dashboard. |
| Automated testing | Partial | Eight API tests use a mocked Prisma client and three client validation/helper tests. The full assignment test matrix and live-database integration tests are not covered. |

## Technology

- **Frontend:** React, Vite, TypeScript, React Router, TanStack Query, React Hook Form, Zod, Lucide icons, and custom CSS.
- **Backend:** Node.js, Express, TypeScript, REST endpoints, Zod validation, bcryptjs, JWT, Multer, and Nodemailer.
- **Database:** PostgreSQL and Prisma ORM. Event page and form definitions are JSON fields; registrations retain submitted answers as JSON.
- **Tests:** Vitest and Supertest.

The assignment specifies Tailwind CSS, shadcn/ui, and Recharts. This repository currently uses custom CSS and does not include those libraries. The API and page code are also more consolidated than the assignment's requested modular controllers/services structure: the primary frontend is in `client/src/App.tsx`, and API routes are in `server/src/index.ts`.

## Implemented user flows

1. An organization creates an account or signs in.
2. The organization creates an event, sets event details, capacity, and registration dates, then edits the landing page and registration form.
3. The organization publishes the event and shares its public slug URL.
4. A visitor chooses an available free ticket and submits the event's dynamic registration form.
5. The server validates the answers and atomically reserves event and ticket capacity before saving the registration.
6. The visitor receives a registration reference and confirmation page. Email delivery is attempted only when SMTP settings are supplied.
7. The organization searches and filters participants, opens their submitted details, reviews category counts, and downloads CSV.

## Project structure

```text
client/
  src/App.tsx            React pages and application flows
  src/api.ts             API helper and registration validation
  src/styles.css         Responsive application styles
  src/api.test.ts        Client helper and validation tests
server/
  src/index.ts           Express API routes and middleware
  src/db.ts              Prisma client
  src/index.test.ts      API tests with mocked Prisma
  prisma/schema.prisma   PostgreSQL data model
  prisma/migrations/     Initial and event-media migrations
  prisma/seed.ts         Demo organization and event
.env.example             Local environment template
```

## Requirements

- Node.js 20 or later and npm.
- PostgreSQL 14 or later.
- A PostgreSQL role that can create the application database and schema. The commands below use the local `postgres` role as an example.

## Local setup

### 1. Install dependencies

From the repository root:

```sh
npm install
```

### 2. Configure environment files

Copy the example file to both the repository root and the server workspace. The API loads the root file at runtime; Prisma CLI commands run in `server` and load `server/.env`.

PowerShell:

```powershell
Copy-Item .env.example .env
Copy-Item .env.example server/.env
```

macOS/Linux/Git Bash:

```sh
cp .env.example .env
cp .env.example server/.env
```

Edit both files with the same values:

- `DATABASE_URL`: connection string for the local PostgreSQL instance and `event_platform` database.
- `JWT_SECRET`: a random secret of at least 24 characters.

If your PostgreSQL password contains URI-reserved characters such as `@`, encode those characters in `DATABASE_URL` (for example, `@` becomes `%40`). Do not commit either `.env` file; they are ignored by Git.

### 3. Create the database

Create an empty database named `event_platform` using your PostgreSQL administrator account. For example, from `psql`:

```sql
CREATE DATABASE event_platform;
```

Or use `createdb -U postgres event_platform` if the PostgreSQL command-line tools are on your PATH.

### 4. Generate Prisma Client, migrate, and seed

```sh
npm run db:generate
npm run db:migrate
npm run db:seed
```

The seed script creates or updates the local demo organization and creates the sample event when it is absent.

### 5. Start the application

```sh
npm run dev
```

Open `http://localhost:5173`. Vite serves the client and proxies `/api` requests to Express on port `4000`. For local image previews, use the API origin for `/uploads` or configure Vite to proxy that path as well.

### Demo account

After seeding, use these local-only credentials:

- Email: `demo@gatherwell.local`
- Password: `Gatherwell123`
- Public event: `http://localhost:5173/event/field-notes-creative-gathering`

Do not use the seeded credentials outside local development.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Prisma PostgreSQL connection string. |
| `JWT_SECRET` | Signing key for the HTTP-only session cookie; use a random value with at least 24 characters. |
| `PORT` | API port; defaults to `4000`. |
| `CLIENT_ORIGIN` | Allowed browser origin for credentialed CORS; defaults to `http://localhost:5173`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional SMTP settings. Without a complete configuration, registration still succeeds and the confirmation page explains that email is unavailable. |

## API overview

Authenticated routes use the organization identity from the verified session token. They do not accept an organization ID from the browser as an authorization source.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create an organization account. |
| `POST` | `/api/auth/login` | Sign in and set the session cookie. |
| `POST` | `/api/auth/logout` | Clear the session cookie. |
| `GET` | `/api/auth/me` | Return the signed-in organization. |
| `GET` | `/api/organizations/me` | Read the organization profile. |
| `PUT` | `/api/organizations/me/logo` | Upload an organization logo. |
| `GET` | `/api/dashboard/stats` | Read event and registration dashboard data. |
| `GET`, `POST` | `/api/events` | List or create organization events. |
| `GET`, `PUT`, `DELETE` | `/api/events/:id` | Read, edit, or delete an owned event. `PUT` also updates page/form configuration and ticket categories. |
| `POST` | `/api/events/:id/media` | Upload an event banner and/or logo. |
| `POST` | `/api/events/:id/publish` | Publish or reopen an event. |
| `POST` | `/api/events/:id/unpublish` | Return an event to draft. |
| `POST` | `/api/events/:id/close` | Close registration. |
| `GET` | `/api/events/:id/registrations` | Search and filter an owned event's registrations. |
| `GET` | `/api/events/:id/registrations/export` | Export filtered registrations as CSV. |
| `GET` | `/api/events/:id/analytics` | Read event, ticket-category, and daily registration counts. |
| `GET` | `/api/public/events/:slug` | Read a published event page without authentication. |
| `POST` | `/api/public/events/:slug/register` | Submit a public registration. |
| `GET` | `/api/health` | Check API availability. |

Event page configuration, form configuration, and ticket categories are updated through `PUT /api/events/:id`; separate page/form/ticket route families are not currently implemented. There is no individual registration-details endpoint.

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
  REGISTRATION { string id PK; string publicId UK; string eventId FK; string ticketCategoryId FK; string email; json answers }
```

The schema has foreign keys and cascade behavior, unique organization email and event slug constraints, a unique `(eventId, email)` registration constraint, and indexes for event ownership/date and registration lookup. Page and form configurations are stored on `Event` as JSON rather than split into `EventPage`, `EventSection`, `RegistrationForm`, and `RegistrationField` tables. Registration answers are stored as JSON on `Registration`.

Registration uses a database transaction to decrement both event capacity and the selected ticket category's remaining quantity before creating a registration. The API also scopes event reads and mutations by the authenticated organization.

## Validation, security, and uploads

- Passwords are hashed with bcrypt; auth uses a signed HTTP-only cookie.
- Authentication and public routes are rate-limited.
- Request bodies are validated on the server; dynamic registration fields also have client-side validation.
- Uploads accept JPEG, PNG, and WebP up to 5 MB. They are stored on local disk under `uploads/` and served from `/uploads`.
- For production, configure HTTPS, a strong secret, a single allowed origin, and persistent or object storage for uploads. The current local-disk upload setup is not a shared or durable cloud asset store.

## Tests and verification

Run the automated suite with:

```sh
npm test
```

Current coverage is eight API tests using a mocked Prisma client and three client helper/validation tests. The API tests cover protected access, organization scoping, login response secrecy, dynamic form validation, successful registration, capacity exhaustion, and unpublished event visibility. They do not cover the full assignment test matrix, organization registration persistence, every ticket/date-window case, CSV output, or two-organization database isolation in a live PostgreSQL instance. A successful build and a local PostgreSQL run are useful checks, but they do not replace those missing tests.

## Remaining assignment gaps and assumptions

- Organization logo upload has an API route but no signup/profile UI; no organization profile update screen is present.
- Event creation is not a true multi-step wizard, and the initial creation form exposes one category; more categories are managed after creation.
- The landing-page builder has one generic responsive template. It has no specialized highlight, speaker, sponsor, or schedule widgets, no template chooser, and no drag-and-drop controls.
- There is no Recharts registration graph, QR ticket, platform-admin role, event cancellation flow, or dashboard delete confirmation dialog.
- No toast system or app-wide error boundary is implemented; forms use inline messages and some browser alerts.
- The backend routes and main frontend screens are more consolidated than the modular architecture requested in the assignment.
- Events and tickets are free. Event date and local start/end time are stored separately; a deployment serving multiple time zones needs an explicit timezone policy.
- SMTP is optional. Uploaded media is local filesystem storage. No hosted deployment is configured in this repository.

## Useful commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite and the Express API. |
| `npm run build` | Type-check/build the client and compile the API. |
| `npm test` | Run API and client Vitest suites. |
| `npm run db:generate` | Generate Prisma Client. |
| `npm run db:migrate` | Apply/create Prisma migrations for development. |
| `npm run db:seed` | Seed the local demo organization and event. |
