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
  `controllers/{auth,registration,temples}.ts` → SQL over the dedicated `registration` schema
  (`backend/script/schema.sql`).

The two schemas keep `public.users` (admin records) and `registration.users` (self-registrations)
apart, so neither module can overwrite the other's rows.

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
│   │   └── schema.sql        admin module tables (public schema)
│   ├── script/
│   │   ├── schema.sql        registration tables (registration schema) + 15 temples
│   │   ├── seed.ts           npm run seed  - applies script/schema.sql
│   │   └── reset.ts          npm run reset - drops the registration tables, then seeds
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

Apply the schema (creates `users` + `temples` and seeds the 15 temples used by the registration form):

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

## Registration API

Backend for the three registration forms in `frontend/src/pages/auth/auth.register.tsx` and for the
email-verification screens. These endpoints can be tested on their own with Postman while the frontend
stays on demo data - they need nothing but PostgreSQL.

`GET /api/temples` exists only so the registration form can offer real temple codes, and
`GET /api/auth/me` only so you can confirm the account you just registered.

The admin module shares the same app and port and owns the rest of the surface - `/api/health`,
`/api/users`, `/api/families`, `/api/audit-logs` - backed by the `public` schema.

| Method & path                        | Purpose                                                                                   |
|--------------------------------------|-------------------------------------------------------------------------------------------|
| `POST /api/auth/register`            | Register `temple-admin`, `committee-member` or `family-user` (sends a confirmation email) |
| `GET/POST /api/auth/verify-email`    | Confirm an email address with the emailed token                                           |
| `POST /api/auth/resend-verification` | Send a fresh confirmation link                                                            |
| `GET /api/auth/me`                   | Current user (Bearer JWT returned by register)                                            |
| `GET /api/auth/mail-status`          | Whether SMTP is configured                                                                |
| `GET /api/temples`                   | Seeded temples + codes                                                                    |
| `GET /api/temples/:code`             | One temple by code                                                                        |
| `GET /api/registration/options`      | Roles, designations, committees, 25 districts (EN/SI), password policy, temples           |
| `GET /api/registration/districts`    | The 25 districts in English and Sinhala                                                   |

Owned by the admin module and documented by its authors (not part of registration testing):
`GET /api/health`, `/api/users` (CRUD), `/api/families`, `/api/audit-logs` - all mounted on the same
app in `backend/src/app.ts`.

**Guides**

- **[PGADMIN.md](PGADMIN.md)** - how to set up the database, written in plain words: install PostgreSQL, connect
  **pgAdmin 4** or **JetBrains DataGrip** (both shown at every step), create `temple_management`, create the tables,
  point `backend/.env` at it, look at the rows, copy-ready queries, reset, and a table of common errors.
- **[POSTMAN.md](POSTMAN.md)** - import `POSTMAN-COLLECTION.json` and test every endpoint: run order, payloads, expected
  responses, email verification without a mailbox, deliberate failures, endpoint reference.
- **[POSTMAN-COLLECTION.json](POSTMAN-COLLECTION.json)** - 19 ready-to-run requests with assertions.

**Postman collection:** [`POSTMAN-COLLECTION.json`](POSTMAN-COLLECTION.json) - import it, then run Health → Temples →
Register → Verify email → Me. A successful registration stores the JWT (`token`) and the verification token for the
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

> The frontend's `/auth/verify-email/success`, `/expired` and `/invalid` screens are **demo screens**
> for walkthroughs, not part of the API. They are English and Sinhala, and the frontend does not call
> the backend yet.

- Mail is SMTP only: set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` in `backend/.env` (Gmail needs an App Password). Without
  them registration still works and the response says `sent: false` with the reason.
- Testing the whole flow: [POSTMAN.md](POSTMAN.md) sections 5-6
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

### Database scripts

| Script                  | What it does                                                                               |
|-------------------------|--------------------------------------------------------------------------------------------|
| `npm run seed`          | Apply `script/schema.sql` (the `registration` schema) and seed the 15 temples - idempotent |
| `npm run reset`         | Drop the three registration tables, then re-run `seed`                                     |
| `backend/db/schema.sql` | Admin module tables in the `public` schema - apply once in pgAdmin (not idempotent)        |
| `npm run dev`           | Start API with auto-reload (port 5000)                                                     |

The frontend is intentionally **not** connected yet - the registration form still uses its demo submit handler.