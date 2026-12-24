# Temple Management System

A web-based Temple Management System designed to digitize and simplify temple administration, registration processes,
and daily management activities.

## Technology Stack

### Frontend

- React
- TypeScript
- Vite
- Tailwind CSS
- ESLint

### Backend

- Node.js
- Express.js
- TypeScript
- JSON Web Token (JWT)
- Bcrypt
- PostgreSQL
- `pg` - PostgreSQL client for Node.js

## Project Structure

The backend hosts two feature sets on one Express app and one port:

- **admin module** - `src/app.ts` → `controllers/{user,family,audit}.controller.ts` → SQL over the
  `public` schema (`backend/db/schema.sql`).
- **registration + email verification** - `routes/routes.ts` mounted at `/api` from `src/app.ts` →
  `controllers/{auth,registration,temples}.ts` → SQL over `public.users` and the two token tables
  (`backend/db/schema.sql`).

Both feature sets read the one schema, `public`: accounts people register with and the records the
admin screens edit are the same rows, so a temple admin who signs up shows up in the user list.

```text
Temple-Management-System/
├── frontend/
│   ├── public/
│   ├── src/
│   ├── package.json
│   └── vite.config.ts
│
├── backend/
│   ├── db/
│   │   ├── schema.sql        users, families, temples - the whole schema (public)
│   │   ├── temple-records.sql temple record columns + child tables
│   │   ├── communications.sql announcements, events, notifications
│   │   └── seed-temples.sql  the 15 temples
│   ├── script/
│   │   ├── seed.ts           npm run seed  - applies every file in db/, in order
│   │   └── reset.ts          npm run reset - drops the public tables, then seeds
│   ├── src/
│   │   ├── app.ts            express app, every route (admin + registration), error handler
│   │   ├── server.ts         connectDB() + mail check, then listen
│   │   ├── EmailTemplates/
│   │   │   └── VerificationEmail.ts
│   │   ├── config/
│   │   │   └── database.ts   the single PostgreSQL pool + connectDB()
│   │   ├── controllers/
│   │   │   ├── auth.ts       register, verify, resend, me, mail-status
│   │   │   ├── registration.ts  options, districts
│   │   │   ├── temples.ts    temple codes for the form
│   │   │   ├── user.controller.ts     admin module
│   │   │   ├── family.controller.ts   admin module
│   │   │   └── audit.controller.ts    admin module
│   │   ├── middleware/
│   │   │   └── auth.ts       Bearer-token guard for /auth/me
│   │   ├── models/
│   │   │   ├── EmailVerificationToken.ts
│   │   │   ├── Temple.ts
│   │   │   └── User.ts
│   │   ├── routes/
│   │   │   ├── routes.ts     registration endpoints, mounted at /api by app.ts
│   │   │   ├── health.routes.ts  admin module
│   │   │   ├── user.routes.ts    admin module
│   │   │   ├── family.routes.ts  admin module
│   │   │   └── audit.routes.ts   admin module
│   │   ├── services/         admin module (audit, temple lookups)
│   │   └── utils/
│   │       ├── errors.ts     ApiError
│   │       ├── mailer.ts     SMTP transport
│   │       ├── password.ts   bcrypt + password policy
│   │       ├── registrationOptions.ts
│   │       ├── tokens.ts     JWT + confirmation tokens
│   │       └── validation.ts per-role field validation
│   ├── test/
│   │   └── api-smoke.test.mjs
│   ├── .env.example
│   ├── package.json
│   └── tsconfig.json
│
├── PGADMIN.md                 database setup: pgAdmin 4 or JetBrains DataGrip
├── POSTMAN.md                 API testing guide
├── POSTMAN-COLLECTION.json    19 ready-to-run requests
└── README.md
```

## Prerequisites

Ensure the following software is installed:

- [Node.js](https://nodejs.org/)
- npm
- [PostgreSQL](https://www.postgresql.org/)
- [Git](https://git-scm.com/)

## Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/Quick-Institute/Temple-Management-System.git
```

```bash
cd Temple-Management-System
```

### 2. Set Up the Frontend

Open a terminal in the project root and run:

```bash
cd frontend
npm install
npm run dev
```

The Vite development server typically runs at:

`http://localhost:5173`

### 3. Set Up the PostgreSQL Database

Start PostgreSQL and create a database named `temple_management` using pgAdmin 4, JetBrains DataGrip or the PostgreSQL
command line.

Example SQL:

```sql
CREATE
    DATABASE temple_management;
```

### 4. Set Up the Backend

Open another terminal:

```bash
cd backend
npm install
```

Create a `.env` file inside the `backend` directory:

```env
PORT=5000
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/temple_management
JWT_SECRET=YOUR_LONG_RANDOM_SECRET
```

Generate `JWT String:`

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Replace `YOUR_PASSWORD` with your PostgreSQL password and configure a secure JWT secret.

**Security:** Never commit your `.env` file or expose database credentials and JWT secrets in frontend code.

### 5. Start the Backend

From the `backend` directory, run:

```bash
npm run dev
```

The backend should start at:

`http://localhost:5000`

### 6. Create the database tables

Apply the schema - every table in `public`, plus the 15 temples the sign-up form offers:

```bash
cd backend
npm run seed
```

Expected output: `Done. temples: 15, users: 0`

To recreate everything from scratch: `npm run reset` (drops the tables first, then re-seeds).

### 7. Verify the API

Open the following endpoints in your browser:

- API root: `http://localhost:5000/`
- Health check: `http://localhost:5000/api/health`

The health-check endpoint verifies the API and PostgreSQL connection.

### 8. Create the demo sign-in accounts

```bash
cd backend
npm run seed:demo
```

Six verified, active accounts - one per role the screens are built around - are written to
`public.users` on *Sri Sambodhi Maha Viharaya*. The passwords are in
[login-credentials.md](login-credentials.md); the script prints the emails and roles only.
Idempotent: run it again after changing a name or password and the rows are updated in place.

### 9. Start the frontend

```bash
cd frontend
npm run dev
```

Open `http://localhost:5173`. Sign-in and registration now call the API for real: the sign-in screen
posts to `/api/auth/login`, the registration form to `/api/auth/register`, the emailed link to
`/api/auth/verify-email`, "send a new link" to `/api/auth/resend-verification`, "Forgot password" to
`/api/auth/forgot-password`, and the new-password form to `/api/auth/reset-password`.

The dev server proxies `/api` to `http://localhost:5000` (`vite.config.ts`), so the browser only
talks to its own origin and no CORS setup is needed in development. `VITE_API_URL` is optional - set
it only when the API lives elsewhere (see `frontend/.env.example`). Keep `CORS_ORIGIN` in
`backend/.env` in step with the frontend's origin if you do.

## Registration API

Backend for the three registration forms in `frontend/src/pages/auth/auth.register.tsx` and for the
email-verification screens. The sign-in and registration screens call these endpoints directly
(`frontend/src/services/authApi.ts`), and every one of them can still be tested on its own with
Postman - they need nothing but PostgreSQL.

`GET /api/temples` exists only so the registration form can offer real temple codes, and
`GET /api/auth/me` only so you can confirm the account you just registered.

`npm run seed` also creates the **Super Administrator** (`SUPER_ADMIN_EMAIL`, default
`superadmin@quicksolution.lk`, password `SUPER_ADMIN_PASSWORD`, default `super@2026`). Its token is
what the approve / request-changes endpoints require, so the approval actions no longer need a
hand-signed JWT:

```text
POST http://localhost:5000/api/auth/login
Content-Type: application/json

{ "email": "superadmin@quicksolution.lk", "password": "super@2026" }
```

Re-running `npm run seed` resets that password and puts the account back to `active` + verified.
`npm run seed:admin` does just that part, without re-seeding the temples.

The admin module shares the same app and port and owns the rest of the surface - `/api/health`,
`/api/users`, `/api/families`, `/api/audit-logs` - backed by the `public` schema.

| Method & path                                   | Purpose                                                                                             |
|-------------------------------------------------|-----------------------------------------------------------------------------------------------------|
| `POST /api/auth/register`                       | Register `temple-admin`, `committee-member` or `family-user` (sends a confirmation email)           |
| `POST /api/auth/login`                          | Sign in with email + password → JWT (role `super-admin` for the seeded Super Administrator)         |
| `GET/POST /api/auth/verify-email`               | Confirm an email address with the emailed token                                                     |
| `POST /api/auth/resend-verification`            | Send a fresh confirmation link                                                                      |
| `POST /api/auth/forgot-password`                | Email a 30-minute reset link (same answer whether or not the address has an account)                |
| `POST /api/auth/reset-password`                 | Set a new password with that link - single use, no sign-in needed                                   |
| `GET /api/auth/reset-password/validate`         | Is this link still usable? Read-only - what the page asks when it opens                             |
| `GET /api/auth/me`                              | Current user (Bearer JWT returned by register)                                                      |
| `GET /api/auth/social/providers`                | Which sign-in providers this deployment is configured for - the buttons are drawn from this         |
| `GET /api/auth/:provider/status`                | The same for one provider (`google` \| `facebook`): is its button worth drawing?                    |
| `GET /api/auth/:provider/start`                 | Begin the hand-off: `state` (+ `nonce` and PKCE for Google), redirect out (`?mode=link` to connect) |
| `GET /api/auth/:provider/callback`              | The provider's answer: verify the identity, decide the account, hand back a one-time code           |
| `POST /api/auth/:provider/exchange`             | Turn that code into a normal session token (single use, two minutes)                                |
| `GET` / `DELETE /api/auth/:provider/link`       | Is it connected to this account? / disconnect it (refused if it is the only way in)                 |
| `GET` / `PUT /api/auth/profile-completion`      | Read / save the details a Google account still owes, against the account itself                     |
| `GET /api/auth/mail-status`                     | Whether SMTP is configured                                                                          |
| `GET /api/temple-records`                       | The temple register: status / search / paging filters, counts for the chips, summaries              |
| `GET /api/temple-records/mine`                  | The same list for the temples a Temple Admin owns (needs the Bearer token)                          |
| `DELETE /api/temple-records/:id`                | Drop a request that was never approved                                                              |
| `POST /api/temple-records/:id/request-deletion` | Ask the platform to remove a live temple                                                            |
| `POST /api/temple-records/:id/cancel-deletion`  | Take that request back                                                                              |
| `GET /api/temples`                              | Seeded temples + codes                                                                              |
| `GET /api/temples/:code`                        | One temple by code                                                                                  |
| `GET /api/registration/options`                 | Roles, designations, committees, 25 districts (EN/SI), password policy, temples                     |
| `GET /api/registration/districts`               | The 25 districts in English and Sinhala                                                             |

### Signing in with Google or Facebook

Both providers are supported, and each one is **off until configured** - independent of the other:

| Provider | Flag                    | Credentials                                                       |
|----------|-------------------------|-------------------------------------------------------------------|
| Google   | `GOOGLE_AUTH_ENABLED`   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |
| Facebook | `FACEBOOK_AUTH_ENABLED` | `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `FACEBOOK_REDIRECT_URI` |

A provider with any of its values missing behaves exactly like one whose flag is off: `enabled: false`,
`503 OAUTH_DISABLED` on `/start`, and **no button on any screen**. Ship with Google only, Facebook only,
both, or neither.

Both use the authorisation-code flow. The API verifies the identity itself - Google's signed ID token (signature,
issuer, audience, expiry, nonce, verified email) or Facebook's inspected access token plus
profile - and keeps the provider's stable id (`sub`, or the app-scoped `id`) as the account's identity,
never the email address. It then issues the application's own session: a provider's token is never used
as the session, and a browser-supplied profile is never accepted as proof of identity.

A first sign-in creates a devotee account with a name and a confirmed email address only; the rest is
asked on the profile-completion screen and saved server-side. An address that already has an account is **not** linked
silently: the person signs in with their own password once and connects the provider from *Settings*. Privileged roles
are never granted this way, and a Temple Admin applicant still goes through
the office's approval.

Read [backend/SOCIAL-SIGN-IN.md](backend/SOCIAL-SIGN-IN.md) for the setup steps (Google Cloud and Meta
consoles, redirect URIs, the `email` permission, HTTPS), the rules table, and the checks worth repeating
before switching a provider on.

Owned by the admin module and documented by its authors (not part of registration testing):
`GET /api/health`, `/api/users` (CRUD), `/api/families`, `/api/audit-logs` - all mounted on the same
app in `backend/src/app.ts`.

**Guides**

- **[backend/SOCIAL-SIGN-IN.md](backend/SOCIAL-SIGN-IN.md)** - enabling **Continue with Google** and **Continue with
  Facebook**: consent screens, credentials, redirect URIs, HTTPS, what each account outcome
  is, and how to verify it.
- **[PGADMIN.md](PGADMIN.md)** - how to set up the database, written in plain words: install PostgreSQL, connect
  **pgAdmin 4** or **JetBrains DataGrip** (both shown at every step), create `temple_management`, create the tables,
  point `backend/.env` at it, look at the rows, copy-ready queries, reset, and a table of common errors.
- **[POSTMAN.md](POSTMAN.md)** - import `POSTMAN-COLLECTION.json` and test every endpoint: the requests grouped by
  role (Common, Super Administrator, Temple Admin, Committee Member, Family User), payloads, expected responses,
  email verification without a mailbox, deliberate failures, endpoint reference.
- **[POSTMAN-COLLECTION.json](POSTMAN-COLLECTION.json)** - 40 ready-to-run requests with assertions, in five
  role folders: Common, Super Administrator, Temple Admin, Committee Member, Family User.

**Postman collection:** [`POSTMAN-COLLECTION.json`](POSTMAN-COLLECTION.json) - import it and work folder by folder:
**Common** (Sign in → Health → Temples → Verify email → Me) first, then the folder for the role you are
testing (**Super Administrator** for the review queue, **Temple Admin** for the temple records, **Committee Member** /
**Family User** for the other two sign-up forms). A successful registration stores the JWT (`token`) and the
verification token for the
following requests. Step-by-step: [POSTMAN.md](POSTMAN.md).

```text
POST http://localhost:5000/api/auth/register
Content-Type: application/json

{
  "role": "temple-admin",
  "firstName": "Sunil",
  "lastName": "Perera",
  "email": "sunil.admin@example.com",
  "phone": "0771234567",
  "designation": "Chief Incumbent Monk",
  "password": "Temple@2026",
  "confirmPassword": "Temple@2026",
  "agreedToTerms": true
}
```

### Email verification

Registration sends a calm, single-button confirmation email through Nodemailer and the account stays
`emailVerified: false` until the link is opened. The emailed link is a single URL -
`FRONTEND_URL/auth/verify-email?token=…` - and the API knows no other verification paths.

> The frontend now uses that same single URL. `/auth/verify-email?token=…` calls
> `GET /api/auth/verify-email` and renders the outcome on the page itself - confirmed, already
> confirmed, lapsed, not valid, incomplete, or "could not reach the server" with a retry - so there
> are no `/success`, `/expired` or `/invalid` routes to keep in step. English and Sinhala.

- Mail is SMTP only: set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` in `backend/.env` (Gmail needs an App Password). Without
  them registration still works and the response says `sent: false` with the reason.
- Testing the whole flow: [POSTMAN.md](POSTMAN.md) sections 5–6
- The emailed link is always `FRONTEND_URL/auth/verify-email?token=…` - one URL; the API uses no `/success`, `/expired`
  or `/invalid` paths

```env
FRONTEND_URL=http://localhost:5173
EMAIL_VERIFICATION_TTL_HOURS=24
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your.address@gmail.com
SMTP_PASS=your_app_password
```

`GET /api/auth/mail-status` answers `{ "smtpConfigured": true|false }`.

### Forgot and reset password

"Forgot password" on the sign-in screen asks `/api/auth/forgot-password` for a link, and the email it
sends opens `FRONTEND_URL/auth/reset-password?token=…` - again a single URL, with the token in the
query string. The page posts the new password to `/api/auth/reset-password` and then points at
"Sign in".

- **Nothing is revealed.** The answer is one sentence - *"If that address has an account, a link to
  reset the password is on its way."* - for an address with an account, without one, and for a
  suspended one. Only the last two skip the email.
- **Thirty minutes, once.** `PASSWORD_RESET_TTL_MINUTES` (default 30) sets the life of the link;
  asking for another invalidates the previous one, and a used link answers `400 TOKEN_USED`.
- **Checked before it is used.** The page asks `GET /api/auth/reset-password/validate?token=…` the
  moment it opens, so pressing the same email a second time says **This link has already been used**
  straight away - it does not wait for a submit, and the check never spends the token (only the POST
  does). A lapsed link, an unknown token, a missing one and a suspended account each get their own
  panel; password rules appear under the field they belong to; anything else is a banner. English and
  Sinhala.
- **Same rules as registration:** 8+ characters with upper and lower case, a number and a symbol.
  Signing in afterwards works with the new password only.
- Limit: 10 reset emails per 15 minutes per IP (`RESET_RATE_LIMIT_MAX`). Testing without a mailbox:
  `EXPOSE_VERIFICATION_LINK=true` adds `reset.token` and `reset.resetUrl` to the response.
- Code: `models/PasswordResetToken.ts`, `EmailTemplates/PasswordResetEmail.ts`,
  `controllers/auth.ts` (`forgotPassword`, `resetPassword`), table `public.password_reset_tokens`.

```env
PASSWORD_RESET_TTL_MINUTES=30
RESET_RATE_LIMIT_MAX=10
FRONTEND_URL=http://localhost:5173
```

### Temple information - the All Temples screen

`frontend/src/pages/temple/temple.list.tsx` (route `/temple`) is wired to the API through
`frontend/src/services/templeApi.ts`: it asks the server for one page at a time and never holds the
whole register in the browser.

- **Who sees what.** A Super Administrator reads `GET /api/temple-records` (the whole register, 54
  records after `npm run seed:temples`); a Temple Admin reads `GET /api/temple-records/mine`, so only
  the temples they administer; every other role reads the register read-only.
- **Filter, search, page - on the server.** The status chips send `status`, the search box sends
  `search` (name, village, district or registration ID), and the pager sends `page` with `limit=4`.
  Typing waits 350 ms before asking, so a search is one request rather than one per keystroke. The
  chip numbers come from the API's `counts`, which describe the whole search - selecting a tab
  narrows the rows, not the badges.
- **Row actions are real writes.** *Remove* → `DELETE /api/temple-records/:id` (only a request that was
  never approved), *Ask to delete* → `…/request-deletion`, *Keep it* → `…/cancel-deletion`. Each waits
  for the server, then re-reads the page; a refusal (`403`, `409`, or the temple having moved on)
  appears as a banner without throwing the list away.
- **States.** A skeleton while the first page loads, the previous page dimmed while the next arrives, an
  empty panel that distinguishes "no temples yet" from "nothing matches this filter", and a red banner
  with **Try again** when the API cannot be reached or the session has ended.

### Temple information - the add/edit form and the temple details page

Both screens now read and write the API too, so a temple created in the form is the same record the
list, the details page and Postman see.

- **Create.** `frontend/src/pages/temple/temple.add.tsx` builds the body in `writePayload()` (empty
  text becomes `null`, a capacity row without a label is dropped) and posts it with
  `POST /api/temple-records`. The caller becomes the owner, the status is *Pending approval*, and
  the page moves to the new record's details with a "sent for approval" line.
- **Edit.** `?mode=edit&id=<id>` reads the record with `GET /api/temple-records/:id`, fills the form
  from `fromRecord()`, and saves with `PATCH` - only the fields the form sends are written, so the
  committee and document lists the form does not edit are left alone. While the record loads the page
  shows a spinner; if it cannot be read (deleted, or not yours) it shows the reason with **Try again**.
- **District picks the province.** `PROVINCE_BY_DISTRICT` in `data/templeOptions.ts` maps all 25
  districts to their province, so choosing a district fills the province in (`Kandy` → *Central*,
  `Galle` → *Southern*, …). The province list stays editable for a record whose paperwork says
  otherwise, and the note under it says where the value came from.
- **Edit opens any record.** `/temple/add?mode=edit&id=<id>` is decided by the form itself, from the
  record the API returns - the route guard no longer consults the demo store, which is why an edit
  link for a temple that was not one of the seeded five used to land back on All Temples.
- **Server validation on the form.** A `400` from the API carries `errors` keyed by the form's own
  field names, so every invalid field is highlighted in one pass and the save button waits (`Saving...`) until the
  answer arrives. The browser checks run first only to save a round trip.
- **Co-Administrators** are saved after the record exists: new rows are appointed with
  `POST …/:id/co-admins`, changed rows with `PATCH …/:id/co-admins/:coAdminId`, and rows removed from
  the form with `DELETE`. A refusal there (for example the same email appointed twice) does not lose
  the temple - it travels to the details page as a warning.
- **Details page actions are real writes.** Ask to delete / keep it / remove the request, suspend or
  resume a Co-Administrator, and appoint or edit one - each waits for the server, then re-reads the
  record so the status on the page is the status in the database.
- **The "Other" temple type** is kept in its own column, `typeOther`: choosing *Other* in the form
  asks for the wording, stores it with the record, and the details page shows `Other - <text>`.
  Bodies that only send a `description` (written before that column existed) still validate.

Re-run `npm run seed:temples` after pulling this change: it applies
`ALTER TABLE public."temples" ADD COLUMN IF NOT EXISTS "typeOther" TEXT;` along with the rest of
`db/temple-records.sql`, and re-seeds the five demo records.

Still on the local demo store (next to integrate): the family-transfer card.

### Database scripts

| Script                    | What it does                                                                       |
|---------------------------|------------------------------------------------------------------------------------|
| `npm run seed`            | Apply every file in `db/` - all tables in `public` and the 15 temples - idempotent |
| `npm run seed:demo`       | Create the six demo sign-in accounts (verified + active) - idempotent              |
| `npm run seed:admin`      | Create or refresh the Super Administrator only - idempotent                        |
| `npm run reset`           | Drop the `public` tables, then re-run `seed`                                       |
| `npm run migrate:unified` | One-off: copy an old `registration` schema into `public`, then drop it             |
| `npm run dev`             | Start API with auto-reload (port 5000)                                             |

The frontend is connected to the API: `frontend/src/services/authApi.ts` holds the calls,
`authService.tsx` keeps the session and its JWT, and `src/context/AuthContext.tsx` exposes both to
the screens. `src/data/demoUsers.ts` now only describes the session shape and the sample records.