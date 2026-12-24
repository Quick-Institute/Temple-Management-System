# Postman guide - testing the API

Everything needed to test the backend with **Postman**: import the collection, run the 41-request
flow, read the responses, and check the result in PostgreSQL. No frontend is involved.

The requests are grouped **by the role allowed to send them** - the same five sections in the
collection and in this guide:

| Section                 | Who                | What is in it                                                                                                                    |
|-------------------------|--------------------|----------------------------------------------------------------------------------------------------------------------------------|
| **Common**              | any role           | health, temple list and reference data, sign-in, email verification, current user, the deliberate `400` / `401` / `409` failures |
| **Super Administrator** | `super-admin`      | the review queue: every record, one record, send back for changes, approve                                                       |
| **Temple Admin**        | `temple-admin`     | own temples, create, update, Co-Administrators, deletion requests, drop a request, register                                      |
| **Committee Member**    | `committee-member` | register against an existing temple                                                                                              |
| **Family User**         | `family-user`      | register with a NIC                                                                                                              |

Collection file: **`POSTMAN-COLLECTION.json`** (repository root)
Base URL: **`http://localhost:5000`**

---

## 0. Before you start

| Need                                   | How                                                                                                 |
|----------------------------------------|-----------------------------------------------------------------------------------------------------|
| PostgreSQL running + database + tables | [PGADMIN.md](PGADMIN.md) steps 1–4                                                                  |
| Tables created                         | `cd backend && npm run seed` → creates every table in `public`, the 15 temples and the super admin  |
| Temple information records seeded      | `cd backend && npm run seed:temples` → `Done. 5 temple records` (needed for requests 3d, 3e and 3g) |
| Backend running                        | `cd backend && npm run dev` → `Server running at http://localhost:5000`                             |
| Postman installed                      | <https://www.postman.com/downloads/> (desktop app or web)                                           |

Confirm the server is alive before touching Postman:

```bash
curl http://localhost:5000/api/health
# {"success":true,"message":"Backend and PostgreSQL are connected"}
```

The server refuses to start at all if PostgreSQL is unreachable, so a healthy `/api/health` means both are up.

---

## 1. Import the collection

1. Postman → **Import** (top left) → **Files** → choose `POSTMAN-COLLECTION.json` from the repo root.
2. The collection **"Temple Management System - Registration API"** appears in the left sidebar as **five role
   folders** - *Common*, *Super Administrator*, *Temple Admin*, *Committee Member*, *Family User* - holding 41 requests
   in total.
3. Click the collection name → **Variables** tab. Everything is pre-filled; you only need to check
   `baseUrl`:

| Variable             | Default                       | Used for                                                |
|----------------------|-------------------------------|---------------------------------------------------------|
| `baseUrl`            | `http://localhost:5000`       | every request                                           |
| `token`              | *(empty)*                     | JWT - filled automatically by any successful Register   |
| `userId`             | *(empty)*                     | filled automatically by Register                        |
| `templeCode`         | `SMB-VIH-0042`                | committee / family registrations                        |
| `templeRecordId`     | `t-rec-1`                     | temple record detail; refreshed by 3d and 3j            |
| `superToken`         | *(empty)*                     | JWT for the system-administrator actions - filled by 0b |
| `superAdminEmail`    | `superadmin@quicksolution.lk` | sign-in for 0b / 4c                                     |
| `superAdminPassword` | `super@2026`                  | sign-in for 0b (change it in `.env`, then re-seed)      |
| `coAdminId`          | *(empty)*                     | saved by 3l, used by 3m, 3mb and 3n                     |
| `coAdminEmail`       | *(empty)*                     | unique Co-Administrator email, made by 3j               |
| `verificationToken`  | *(empty)*                     | filled automatically by Register                        |
| `verificationUrl`    | *(empty)*                     | the exact link that was emailed                         |
| `resetToken`         | *(empty)*                     | saved by 7c, used by 7d                                 |
| `district`           | `Colombo`                     | a valid district, refreshed by request 3b               |
| `committee`          | `Dayaka Sabhawa`              | a valid committee, refreshed by request 3b              |

> Every variable lives on the **collection**, so nothing needs saving and nothing leaks between
> collections. If you prefer environments: duplicate them into a Postman Environment with the same
> names.

---

## 2. Requests by role

Send them top to bottom inside a folder, or press **Run collection** - the folders run in the order
below and each one only fills the variables the next one needs.

### 2.1 Common - every role (16 requests)

| #   | Request                       | Method & path                                   | Expect                                  |
|-----|-------------------------------|-------------------------------------------------|-----------------------------------------|
| 0b  | Sign in - Super Administrator | `POST /api/auth/login`                          | `200`, fills `superToken`               |
| 4c  | Sign in - wrong password      | `POST /api/auth/login`                          | `401`, same message as an unknown email |
| 1   | Health                        | `GET /api/health`                               | `200`                                   |
| 2   | Temples - list                | `GET /api/temples`                              | `200`, 15 temples                       |
| 3   | Temple by code                | `GET /api/temples/SMB-VIH-0042`                 | `200`                                   |
| 3b  | Registration options          | `GET /api/registration/options`                 | `200`, 3 roles, 25 districts            |
| 3c  | Districts                     | `GET /api/registration/districts`               | `200`, 25 districts                     |
| 7   | Verify email                  | `GET /api/auth/verify-email?token=…`            | `200` `EMAIL_VERIFIED`                  |
| 7b  | Resend verification           | `POST /api/auth/resend-verification`            | `200` (always)                          |
| 7c  | Forgot password               | `POST /api/auth/forgot-password`                | `200` (always), saves `resetToken`      |
| 7d  | Reset password                | `POST /api/auth/reset-password`                 | `200`, then the new password signs in   |
| 7e  | Check a reset link            | `GET /api/auth/reset-password/validate?token=…` | `200`, or `400 TOKEN_USED` after 7d     |
| 8   | Mail status                   | `GET /api/auth/mail-status`                     | `200`, `smtpConfigured`                 |
| 9   | Current user                  | `GET /api/auth/me + Bearer`                     | `200`                                   |
| 11  | Errors - weak payload         | `POST /api/auth/register`                       | `400` + `errors`                        |
| 12  | Errors - duplicate email      | `POST /api/auth/register`                       | `409`                                   |
| 13  | Errors - unknown temple code  | `POST /api/auth/register`                       | `400`                                   |
| 13b | Errors - district/designation | `POST /api/auth/register`                       | `400`                                   |
| 14  | Errors - no token             | `GET /api/auth/me`                              | `401`                                   |

### 2.2 Super Administrator (6 requests)

Sign in with **0b** first: it stores the token in `{{superToken}}`.

| #  | Request                               | Method & path                               | Expect                        |
|----|---------------------------------------|---------------------------------------------|-------------------------------|
| 3d | Temple records - list (all)           | `GET /api/temple-records`                   | `200`, counts + summaries     |
| 3e | Temple records - filter/search/paging | `GET /api/temple-records?status=…`          | `200`, matching rows only     |
| 3g | Temple record - one                   | `GET /api/temple-records/t-rec-1`           | `200`, 33 fields              |
| 3h | Errors - unknown temple record        | `GET /api/temple-records/nope`              | `404`                         |
| 3o | Send back for changes                 | `POST …/{{templeRecordId}}/request-changes` | `200`, note stored            |
| 3p | Approve                               | `POST …/{{templeRecordId}}/approve`         | `200`, registration id issued |

### 2.3 Temple Admin (13 requests)

Run **4** (or sign in with 0b) so `{{token}}` is filled, then **3j** so `{{templeRecordId}}` exists.

| #   | Request                             | Method & path                                  | Expect                       |
|-----|-------------------------------------|------------------------------------------------|------------------------------|
| 3f  | My temples                          | `GET /api/temple-records/mine + Bearer`        | `200`                        |
| 3i  | Errors - my temples without token   | `GET /api/temple-records/mine`                 | `401`                        |
| 3j  | Create a temple request             | `POST /api/temple-records`                     | `201`, `Pending approval`    |
| 3k  | Update a record                     | `PATCH /api/temple-records/{{templeRecordId}}` | `200`, only sent fields move |
| 3l  | Co-Administrator - appoint          | `POST …/{{templeRecordId}}/co-admins`          | `201`                        |
| 3m  | Co-Administrator - update (partial) | `PATCH …/co-admins/{{coAdminId}}`              | `200`, only sent fields move |
| 3mb | Co-Administrator - duplicate        | `same request, same person`                    | `409`                        |
| 3n  | Co-Administrator - remove           | `DELETE …/co-admins/{{coAdminId}}`             | `200`                        |
| 3q  | Request deletion                    | `POST …/{{templeRecordId}}/request-deletion`   | `200`                        |
| 3r  | Cancel deletion                     | `POST …/{{templeRecordId}}/cancel-deletion`    | `200`, back to `Active`      |
| 3s  | Errors - write without a token      | `POST /api/temple-records`                     | `401`                        |
| 4   | Register - Temple Admin             | `POST /api/auth/register`                      | `201`                        |
| 4b  | Register - Temple Admin (Other)     | `POST /api/auth/register`                      | `201`                        |

### 2.4 Committee Member (2 requests)

`templeCode` must be one of the seeded temples - committee members join an existing one.

| #  | Request                                   | Method & path             | Expect |
|----|-------------------------------------------|---------------------------|--------|
| 5  | Register - Committee Member               | `POST /api/auth/register` | `201`  |
| 5b | Register - Committee Member (Other/Other) | `POST /api/auth/register` | `201`  |

### 2.5 Family User (1 request)

| # | Request                | Method & path             | Expect |
|---|------------------------|---------------------------|--------|
| 6 | Register - Family User | `POST /api/auth/register` | `201`  |

**Every email and every NIC must be unique.** Re-running a Register request returns `409` - change the
address (and the `nic` on the family-user payload), or reset the database (`npm run reset`).

The collection ships **tests** on most requests, so the **Test Results** tab tells you pass/fail
instead of you reading JSON by eye.

---

## 3. Step by step

Every step below stands on its own - method, URL, headers, body and the response to expect - so you
can work through it **without importing anything**. Set one Postman variable, `baseUrl` =
`http://localhost:5000` (or paste the URL directly), and copy the tokens the responses hand you:
`token` → `/api/auth/me` and every write, `superToken` → the approval actions,
`emailVerification.token` → verification.

The steps run in role order, matching the folders. A step number never changes, so `3j` means the same
request here, in section 2 and in the collection.

### 3.1 Common - every role

Nothing here needs a special role: reference data, sign-in, email verification and the error cases
behave the same for a Super Administrator, a Temple Admin, a Committee Member and a Family User.

#### 0b · Sign in

```http
POST {{baseUrl}}/api/auth/login
Content-Type: application/json

{ "email": "superadmin@quicksolution.lk", "password": "super@2026" }
```

Expected `200`:

```json
{
  "success": true,
  "message": "Signed in.",
  "user": {
    "id": "…",
    "role": "super-admin",
    "firstName": "System",
    "lastName": "Administrator",
    "email": "superadmin@quicksolution.lk",
    "status": "active",
    "emailVerified": true
  },
  "token": "eyJhbGciOi…"
}
```

The token carries `role: "super-admin"`, which is what 3o and 3p check, so it is the only thing you
need for the approval actions - no hand-signed JWT. The collection's step **0b** saves it into
`superToken` (and the same string works in `token`).

The account comes from `npm run seed`, which creates it or - if it already exists - resets its
password. `npm run seed:admin` does the same thing on its own, when the database is already set up:

| Setting                | Default                       |
|------------------------|-------------------------------|
| `SUPER_ADMIN_EMAIL`    | `superadmin@quicksolution.lk` |
| `SUPER_ADMIN_PASSWORD` | `super@2026`                  |

The seeder tells you **where** the password came from (`SUPER_ADMIN_PASSWORD` in `backend/.env`), never
the value itself - nothing secret is printed to the terminal or a CI log. Change it in `backend/.env`
and run `npm run seed:admin` again before this leaves your machine.

What the endpoint refuses:

| Response | When                                                                                                                       |
|----------|----------------------------------------------------------------------------------------------------------------------------|
| `400`    | `email` or `password` missing → `errors.email` / `errors.password`                                                         |
| `401`    | wrong password **or** an email that does not exist - deliberately the same sentence                                        |
| `403`    | `EMAIL_NOT_VERIFIED` - the address was never confirmed (only possible for registered accounts, the seeded one is verified) |
| `403`    | `ACCOUNT_SUSPENDED` - `users.status` is `suspended`                                                                        |
| `429`    | more than 10 attempts in 15 minutes (`LOGIN_RATE_LIMIT_MAX`)                                                               |

Any other account you registered works here too, using the password you chose at registration - its
token just carries `temple-admin`, `committee-member` or `family-user` instead.

#### 4c · Sign in - wrong password → `401`

```http
POST {{baseUrl}}/api/auth/login
Content-Type: application/json

{ "email": "{{superAdminEmail}}", "password": "definitely-not-the-password" }
```

→ `401 {"success": false, "message": "Email or password is incorrect."}`

An email that does not exist answers with the **same** status and the same sentence, so sign-in cannot
be used to discover which addresses are registered. Missing fields are a `400` with
`errors.email` / `errors.password`.

#### 1 · Health

```http
GET {{baseUrl}}/api/health
```

Expected `200`:

```json
{
  "success": true,
  "message": "Backend and PostgreSQL are connected"
}
```

This route belongs to the admin module (`src/routes/health.routes.ts`) and runs `SELECT 1`, so a `200`
means both Express and PostgreSQL are up. `503` = the database is unreachable, `429` = more than 60
calls in a minute.

The registration endpoints below all live on the same app and the same port.

#### 2 · Temples

```http
GET {{baseUrl}}/api/temples
```

Expected `200`:

```json
{
  "success": true,
  "count": 15,
  "temples": [
    {
      "id": "55dac5ea-b715-43b7-a50a-d069e43ba8cd",
      "code": "ASG-VIH-0005",
      "name_en": "Asgiri Maha Viharaya",
      "name_si": "අස්ගිරි මහා විහාරය",
      "village_en": "Asgiriya",
      "district_en": "Kandy",
      "status": "approved"
    }
  ]
}
```

A committee member or family user must send one of these `code` values as `templeCode`.

#### 3 · One temple

```http
GET {{baseUrl}}/api/temples/smb-vih-0042
```

Case-insensitive. `404` with `"Temple not found."` for an unknown code.

#### 3b · Registration options

```http
GET {{baseUrl}}/api/registration/options
```

Expected `200`:

```json
{
  "success": true,
  "roles": [
    {
      "key": "temple-admin",
      "path": "/register/admin",
      "needsTemple": false,
      "required": [
        "role",
        "firstName",
        "lastName",
        "email",
        "phone",
        "designation",
        "password",
        "confirmPassword",
        "agreedToTerms"
      ],
      "conditional": [
        "designationOther (required when designation is Other)"
      ]
    }
  ],
  "designations": {
    "templeAdmin": [
      "Chief Incumbent Monk",
      "Authorized Religious Representative",
      "Designated Technical Administrator",
      "Other"
    ],
    "committeeMember": [
      "President",
      "Vice-President",
      "Secretary",
      "Assistant Secretary",
      "Treasurer",
      "Committee Member",
      "Other"
    ]
  },
  "committees": [
    "Dayaka Sabhawa",
    "Event or Programme Committee",
    "Other"
  ],
  "districts": [
    {
      "en": "Ampara",
      "si": "අම්පාර"
    }
  ],
  "passwordPolicy": {
    "minLength": 8,
    "maxLength": 64,
    "requireUppercase": true,
    "requireSymbol": true,
    "allowSpaces": false
  },
  "temples": [
    {
      "code": "GNG-VIH-0001",
      "nameEn": "Gangaramaya Viharaya",
      "districtEn": "Colombo"
    }
  ]
}
```

This is the list the API validates against. Read it before inventing a value.

#### 3c · Districts

```http
GET {{baseUrl}}/api/registration/districts
```

Expected `200`:

```json
{
  "success": true,
  "count": 25,
  "districts": [
    {
      "en": "Ampara",
      "si": "අම්පාර"
    },
    {
      "en": "Anuradhapura",
      "si": "අනුරාධපුර"
    }
  ]
}
```

---

---

#### Email delivery settings (SMTP)

Mail goes out over **SMTP only** - there is no second transport and nothing is written to disk.
Fill these in `backend/.env` before any email can be sent:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your.address@gmail.com
SMTP_PASS=your_app_password
MAIL_FROM=Temple Management System <your.address@gmail.com>
```

| Provider                    | Settings                                                                                                                                                                            |
|-----------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Gmail**                   | `smtp.gmail.com`, 587, `false`. Needs an **App Password**: Google Account → Security → turn on 2-Step Verification → App passwords. Your normal password is rejected (`535-5.7.8`). |
| **Mailtrap** (safe testing) | `sandbox.smtp.mailtrap.io`, 2525, `false`, the username/password from your inbox                                                                                                    |
| **Brevo**                   | `smtp-relay.brevo.com`, 587, `false`                                                                                                                                                |
| **SendGrid**                | `smtp.sendgrid.net`, 587, `false`, user `apikey`, password = your API key                                                                                                           |
| **Outlook / Microsoft 365** | `smtp.office365.com`, 587, `false`                                                                                                                                                  |

Port `465` needs `SMTP_SECURE=true`. Restart `npm run dev` after editing `.env` - the transporter is
built once at startup, and `[mail] SMTP ready: smtp.gmail.com` confirms it.

#### 7 · Verify email

```http
GET {{baseUrl}}/api/auth/verify-email?token={{verificationToken}}
```

This is exactly what the emailed link opens (`FRONTEND_URL/auth/verify-email?token=…` - one URL, no
`/success` or `/expired` paths on the backend).

Expected `200`:

```json
{
  "success": true,
  "code": "EMAIL_VERIFIED",
  "message": "Email address confirmed. Thank you.",
  "user": {
    "id": "1f3a3678-f6db-49e7-96e0-f73e6f7534aa",
    "email": "kasun.family@example.com",
    "firstName": "Kasun",
    "emailVerified": true,
    "emailVerifiedAt": "2026-11-17T07:14:24.737Z"
  }
}
```

| Code               | Status | Meaning                                                           |
|--------------------|--------|-------------------------------------------------------------------|
| `EMAIL_VERIFIED`   | `200`  | just confirmed                                                    |
| `ALREADY_VERIFIED` | `200`  | the link had already been used (clicking twice is not a dead end) |
| `TOKEN_INVALID`    | `400`  | unknown or malformed token                                        |
| `TOKEN_EXPIRED`    | `410`  | past `EMAIL_VERIFICATION_TTL_HOURS` (24 h)                        |
| `TOKEN_REQUIRED`   | `400`  | no `?token=` at all                                               |

`POST /api/auth/verify-email` with `{ "token": "…" }` does the same, if you prefer not to put the
token in the query string.

#### 7b · Resend

```http
POST {{baseUrl}}/api/auth/resend-verification
Content-Type: application/json
```

Request body:

```json
{
  "email": "kasun.family@example.com"
}
```

```json
{
  "success": true,
  "message": "If that address has an unconfirmed account, a new confirmation email is on its way.",
  "emailVerification": {
    "sent": true,
    "expiresInHours": 24,
    "token": "…"
  }
}
```

The wording is identical for an unknown address (no account enumeration). A new token **invalidates**
the old one. Limit: 10 per 15 minutes per IP.

#### 7c–7e · Forgot and reset password

What the two screens under `frontend/src/pages/auth/` send.

```http
POST {{baseUrl}}/api/auth/forgot-password
Content-Type: application/json

{ "email": "kasun.family@example.com" }
```

```json
{
  "success": true,
  "message": "If that address has an account, a link to reset the password is on its way.",
  "expiresInMinutes": 30
}
```

With `EXPOSE_VERIFICATION_LINK=true` the response also carries the link, so you can test without a
mailbox - **7c saves it as `resetToken` for you**:

```json
{
  "success": true,
  "message": "If that address has an account, a link to reset the password is on its way.",
  "expiresInMinutes": 30,
  "reset": {
    "sent": false,
    "expiresInMinutes": 30,
    "expiresAt": "2026-11-17T08:14:24.737Z",
    "error": "SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in backend/.env.",
    "resetUrl": "http://localhost:5173/auth/reset-password?token=…",
    "token": "…"
  }
}
```

The message is **identical** for an address with no account and for a suspended one, so this request
cannot be used to discover who is registered. `expiresInMinutes` is `PASSWORD_RESET_TTL_MINUTES`
(default 30) and is what the screen prints as "the link stays open for …". Limit: 10 per 15 minutes
per IP (`RESET_RATE_LIMIT_MAX`).

```http
POST {{baseUrl}}/api/auth/reset-password
Content-Type: application/json

{ "token": "{{resetToken}}", "password": "Kandy@2026", "confirmPassword": "Kandy@2026" }
```

```json
{
  "success": true,
  "message": "Password updated. You can sign in with the new password.",
  "user": {
    "id": "…",
    "email": "kasun.family@example.com",
    "firstName": "Kasun",
    "role": "family-user"
  }
}
```

| Code                | Status | Meaning                                                   |
|---------------------|--------|-----------------------------------------------------------|
| `TOKEN_REQUIRED`    | `400`  | no `token` in the body                                    |
| `TOKEN_INVALID`     | `400`  | a token this server never issued                          |
| `TOKEN_USED`        | `400`  | the link was already used - it works once                 |
| `TOKEN_EXPIRED`     | `410`  | past the 30 minutes - ask for a new link                  |
| `ACCOUNT_SUSPENDED` | `403`  | the account is on hold, so the password cannot be changed |

The password rules are the ones the registration form uses - 8+ characters, upper and lower case, a
number and a symbol - and they come back as field errors, not as one sentence:

```json
{
  "success": false,
  "message": "Validation failed.",
  "errors": {
    "password": "Use at least one upper case letter, one lower case letter, one number and one symbol."
  }
}
```

#### 7e · Checking a link before using it

The reset page does not wait for a submit to find out whether the link is any good - it asks first,
and that is what makes a **second** press on the same email say *already used* instead of showing a
password form that cannot work:

```http
GET {{baseUrl}}/api/auth/reset-password/validate?token={{resetToken}}
```

```json
{
  "success": true,
  "valid": true,
  "expiresAt": "2026-11-17T08:14:24.737Z",
  "expiresInMinutes": 30
}
```

After 7d has saved a password, the same call answers:

```json
{
  "success": false,
  "message": "This reset link has already been used.",
  "code": "TOKEN_USED"
}
```

It **only reads**: run it ten times and 7d still works, because a token is spent by
`POST /api/auth/reset-password` and nowhere else. Opening the email twice therefore costs nothing.
`TOKEN_EXPIRED` (410), `TOKEN_INVALID` (400), `TOKEN_REQUIRED` (400) and `ACCOUNT_SUSPENDED` (403) are
the other answers, and each one is a panel on the page.

Asking for a **new** link invalidates the previous one (`replace`), so the last email always
wins. Afterwards only the new password signs in - tick the table under **6. Checking the result in
pgAdmin** to see it: `SELECT email, email_verified, status FROM public.users WHERE email = '…';`
and `SELECT expires_at, consumed_at FROM public.password_reset_tokens;`

#### 8 · Mail status → `200`

```bash
curl http://localhost:5000/api/auth/mail-status
# {"success":true,"smtpConfigured":true}
```

`false` means `SMTP_HOST`/`SMTP_USER` are missing: registration still succeeds, but the response says
`emailVerification.sent: false` with the reason, and `GET /api/auth/verify-email` will not have a link
to click.

**You still do not need to open the inbox.** Outside production the registration response returns
`verifyUrl` and `token` (`EXPOSE_VERIFICATION_LINK=true`), and the collection saves the token
automatically - so the whole flow can be tested from Postman even when delivery is failing.

If SMTP is down or unconfigured the rest of the flow still works: the token exists, the link is
returned, and step 7 confirms the address.

#### 9 · Current user

```http
GET {{baseUrl}}/api/auth/me
Authorization: Bearer {{token}}
```

Returns the same `user` object, including `emailVerified: true` after step 7. Without the header:
`401 {"success":false,"message":"Missing Authorization: Bearer <token> header."}`.

`password_hash` is never returned by any endpoint.

---

#### Deliberate failures → `400` / `409` / `401`

Five requests that send broken or unauthorised data on purpose. They need no role - the same answers
come back whoever is signed in - and each one asserts the exact message, so a validation change shows
up as a failing test rather than a surprise later.

#### 11 · Weak payload → `400`

```http
POST {{baseUrl}}/api/auth/register
Content-Type: application/json
```

Request body:

```json
{
  "role": "family-user",
  "firstName": "",
  "email": "not-an-email",
  "password": "weak",
  "confirmPassword": "nope",
  "nic": "123",
  "postalCode": "12",
  "agreedToTerms": false
}
```

```json
{
  "success": false,
  "message": "Validation failed.",
  "errors": {
    "firstName": "First name is required.",
    "lastName": "Last name is required.",
    "email": "Enter a valid email address.",
    "phone": "Phone number is required.",
    "password": "Password must be at least 8 characters long. Password must contain both lowercase and uppercase letters. Password must contain at least one number. Password must contain at least one symbol (e.g. @, #, !).",
    "confirmPassword": "Passwords do not match.",
    "agreedToTerms": "You must accept the Terms and Privacy Policy.",
    "templeName": "Enter the name of your temple.",
    "templeCode": "Enter the temple code given by Quick Solutions (PVT) Ltd.",
    "address": "Enter your address.",
    "village": "Enter your village.",
    "district": "Select your district.",
    "postalCode": "Postal code must be exactly 5 digits.",
    "nic": "Enter a valid NIC (e.g. 901234567V or 200901234567)."
  }
}
```

Every bad field is reported at once, with the field name as the key - exactly what a form needs.

#### 12 · Duplicate email → `409`

```http
POST {{baseUrl}}/api/auth/register
Content-Type: application/json
```

Request body:

```json
{
  "success": false,
  "message": "An account with this email already exists.",
  "errors": {
    "email": "This email is already registered."
  }
}
```

A duplicate **NIC** answers the same way with `errors.nic`.

#### 13 · Unknown temple code → `400`

```http
POST {{baseUrl}}/api/auth/register
Content-Type: application/json
```

Request body:

```json
{
  "success": false,
  "message": "Validation failed.",
  "errors": {
    "templeCode": "Temple code not found. Check the code or pick a temple from GET /api/temples."
  }
}
```

#### 13b · Value outside the lists → `400`

```http
POST {{baseUrl}}/api/auth/register
Content-Type: application/json
```

A `district` that is not one of the 25, or a designation that belongs to the other role (`"Chief Incumbent Monk"` on a
committee member):

Request body:

```json
{
  "errors": {
    "district": "District must be one of the 25: Ampara, Anuradhapura, … or Vavuniya.",
    "designation": "Designation must be one of: President, Vice-President, Secretary, Assistant Secretary, Treasurer, Committee Member or Other."
  }
}
```

#### 14 · No token → `401`

```http
GET {{baseUrl}}/api/auth/me
```

Expected `401`:

```json
{
  "success": false,
  "message": "Missing Authorization: Bearer <token> header."
}
```

---

### 3.2 Super Administrator - the review queue

Only this role reviews requests: it reads every record whatever its status, and moves it on with **approve** or **send
back for changes**. The account comes from `npm run seed`
(`SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD`); step **0b** signs it in.

- **Roles** - approving a request or sending it back needs `role: "super-admin"` in the token, which
  step 0b hands out for `superadmin@quicksolution.lk`. An email listed in `SUPER_ADMIN_EMAILS` still
  works for tokens minted before sign-in existed. Anything else is
  `403 Only the system administrator can do that.`

**Getting a `superToken`** - send step **0b** (Sign in - Super Administrator) and the collection stores
`body.token` in `superToken` for you:

```http
POST {{baseUrl}}/api/auth/login
{ "email": "{{superAdminEmail}}", "password": "{{superAdminPassword}}" }
```

If you only want the raw token without Postman:

```bash
curl -s -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"superadmin@quicksolution.lk","password":"super@2026"}'
```

The reads below work for any signed-in account, but they are what the super-admin screens call, so
they live here.

#### 3d · All temple records

```http
GET {{baseUrl}}/api/temple-records
GET {{baseUrl}}/api/temple-records?limit=2&page=1
```

Expected `200` - one summary row per temple, the counts the status chips print, and paging:

```json
{
  "success": true,
  "count": 2,
  "total": 5,
  "page": 1,
  "limit": 2,
  "pages": 3,
  "counts": {
    "all": 5,
    "Pending approval": 1,
    "Active": 2,
    "Changes requested": 1,
    "Deletion requested": 1
  },
  "temples": [
    {
      "id": "t-rec-5",
      "registrationId": "LEN-VIH-0045",
      "name": "Sri Bodhiraja Len Viharaya",
      "type": "Len Viharaya",
      "status": "Deletion requested",
      "village": "Mawanella",
      "district": "Kegalle",
      "submittedOn": "2024-06-11",
      "approvedOn": "2024-07-02",
      "reviewNote": null,
      "deletionRequestedOn": "2026-10-20",
      "coAdminCount": 0,
      "seats": 60
    }
  ]
}
```

Every field here is drawn somewhere on the **All Temples** card: `name`/`type`/`village`/`district` in the
header, `seats` and `submittedOn` in the two figures, `registrationId` (or the "given on approval" chip),
`reviewNote` in the note the Super Administrator leaves, and `deletionRequestedOn` in the red strip under
a temple whose removal is pending.

`counts.all` always equals the four statuses added together, and the counts describe the **whole search** -
selecting one status narrows `temples` and `total`, not the chips. `limit` is capped at 50.

The frontend screen that uses this is **All Temples** (`frontend/src/pages/temple/temple.list.tsx`,
route `/temple`). It sends the status, the search text and the page to the API and draws exactly one page,
so the browser never holds the whole register:

| Signed in as        | Request the screen sends                                                                          |
|---------------------|---------------------------------------------------------------------------------------------------|
| Super Administrator | `GET /api/temple-records?status=…&search=…&page=…&limit=4`                                        |
| Temple Admin        | `GET /api/temple-records/mine?…` - same query, only the temples they own (needs the Bearer token) |
| any other role      | the whole register, read-only                                                                     |

Its row buttons go to `DELETE /api/temple-records/:id` (drop a request that was never approved),
`POST …/:id/request-deletion` and `POST …/:id/cancel-deletion` - the same three calls as 3q/3r below.

#### 3e · Filter, search and page

```http
GET {{baseUrl}}/api/temple-records?status=Active&search=bodhi&page=1&limit=10
```

| Query        | Values                                                                         | Notes                                                              |
|--------------|--------------------------------------------------------------------------------|--------------------------------------------------------------------|
| `status`     | `all`, `Pending approval`, `Active`, `Changes requested`, `Deletion requested` | anything else is a `400`                                           |
| `search`     | any text                                                                       | matches name, village, district, registration id, case-insensitive |
| `ownerEmail` | an email address                                                               | only temples that admin controls                                   |
| `page`       | `1`, `2`, …                                                                    | default `1`                                                        |
| `limit`      | `1`–`50`                                                                       | default `10`                                                       |

The same filter can be written without the collection: `curl "http://localhost:5000/api/temple-records?status=Active"`.

#### 3g · One full record

```http
GET {{baseUrl}}/api/temple-records/{{templeRecordId}}
```

Expected `200` - 33 fields, including the child collections:

```json
{
  "success": true,
  "temple": {
    "id": "t-rec-2",
    "registrationId": null,
    "name": "Sri Wijayarama Purana Viharaya",
    "status": "Pending approval",
    "village": "Horana",
    "district": "Kalutara",
    "submittedOn": "2026-10-24",
    "approvedOn": null,
    "capacity": [
      {
        "id": "t-rec-2-cap-1",
        "label": "Dana hall",
        "seats": "120"
      }
    ],
    "banking": {
      "bank": "People's Bank",
      "branch": "Horana",
      "accountName": "Sri Wijayarama Dayaka Sabha",
      "accountNumber": "1180045672"
    },
    "ownerEmails": [
      "templeadmin02@temple.lk",
      "templeadmin@temple.lk"
    ]
  }
}
```

The full set: `id`, `registrationId`, `name`, `type`, `status`, `established`, `chiefIncumbent`,
`description`, `address`, `village`, `gnDivision`, `dsDivision`, `district`, `province`,
`postalCode`, `phone`, `phoneAlt`, `email`, `website`, `landExtent`, `facilities`, `danaSessions`,
`capacity`, `banking`, `coAdmins`, `committee`, `documents`, `submittedOn`, `approvedOn`,
`deletionRequestedOn`, `reviewNote`, `ownerEmail`, `ownerEmails`. Dates are `YYYY-MM-DD`.

#### 3h · Unknown record → `404`

```http
GET {{baseUrl}}/api/temple-records/does-not-exist
```

```json
{
  "success": false,
  "message": "Temple not found."
}
```

#### 3o–3p · The approval lifecycle (Super Administrator)

```http
POST {{baseUrl}}/api/temple-records/{{templeRecordId}}/request-changes
Authorization: Bearer {{superToken}}
{ "note": "Please attach the land deed." }
```

→ `200`, status `Changes requested`, `reviewNote` stored, and the record is editable again.
A missing note is `400 { "errors": { "note": "Say what needs changing." } }`.

```http
POST {{baseUrl}}/api/temple-records/{{templeRecordId}}/approve
Authorization: Bearer {{superToken}}
```

→ `200`, status `Active`, `approvedOn` stamped, `reviewNote` cleared, and a registration id issued:

```json
{
  "success": true,
  "message": "Approved as SRI-VIH-0046.",
  "registrationId": "SRI-VIH-0046"
}
```

The id is three letters from the temple name, `-VIH-`, then the next free four-digit serial (the seeded records run
0042–0045). Approving an already Active record is `409`.

### 3.3 Temple Admin - the temples you administer

Everything here needs `Authorization: Bearer {{token}}`. Get one from **4** (Register - Temple Admin),
which stores `body.token` in `token`, or sign in with 0b and paste that string. One rule the server
enforces, mirroring the browser store:

- **Ownership** - a Temple Admin may only change temples listed against their email in
  `temple_owners`. Anything else is `403 You can only change temples you administer.`

The writes are rate-limited to 30 per 15 minutes per IP (`WRITE_RATE_LIMIT_MAX`). Dropping a request
with `DELETE` only works while it was never approved - after that it has to go through **request-deletion**.

#### 3f · My temples (needs a token)

```http
GET {{baseUrl}}/api/temple-records/mine
Authorization: Bearer {{token}}
```

`token` is filled automatically by **any successful Register** (4, 4b, 5, 5b or 6) - request 9 only *uses* it. The
server matches the token's email against the `temple_owners` table, so a freshly
registered user legitimately gets `"total": 0`: the five seeded temples belong to
`templeadmin@temple.lk` and `templeadmin02@temple.lk`. To see rows without a token, use 3e with
`?ownerEmail=templeadmin@temple.lk`.

#### 3i · My temples without a token → `401`

```http
GET {{baseUrl}}/api/temple-records/mine
```

```json
{
  "success": false,
  "message": "Missing Authorization: Bearer <token> header."
}
```

A wrong token now explains itself:
`must carry the JWT from the Register response (three dot-separated parts), not the email confirmation token`,
`Session token expired`, or `Token rejected by this server` (different `JWT_SECRET`). The response also
carries `code`: `JsonWebTokenError` or `TokenExpiredError`.

---

#### 3j · Create a temple request

```http
POST {{baseUrl}}/api/temple-records
Authorization: Bearer {{token}}
Content-Type: application/json
```

```json
{
  "name": "Sri Test Viharaya",
  "type": "Purana Viharaya",
  "chiefIncumbent": "Ven. Test Thero",
  "village": "Wattegama",
  "district": "Kandy",
  "phone": "+94 81 234 5678",
  "email": "office@test-viharaya.example",
  "established": "1911",
  "capacity": [
    {
      "label": "Dana hall",
      "seats": "150"
    }
  ],
  "banking": {
    "bank": "People's Bank",
    "branch": "Wattegama",
    "accountName": "Dayaka Sabha",
    "accountNumber": "1234567890"
  }
}
```

Expected `201` - status `Pending approval`, no registration id yet, and the caller becomes the owner:

```json
{
  "success": true,
  "message": "Temple submitted for approval.",
  "temple": {
    "id": "t-rec-6",
    "status": "Pending approval",
    "registrationId": null,
    "submittedOn": "2026-12-01",
    "ownerEmails": [
      "you@example.com"
    ],
    "capacity": [
      {
        "id": "t-rec-6-cap-1",
        "label": "Dana hall",
        "seats": "150"
      }
    ]
  }
}
```

Required: `name`, `type`, `village`, `district`, `phone`, `chiefIncumbent`. `type` must be one of
Maha Viharaya, Purana Viharaya, Pirivena, Dharmayathanaya, Len Viharaya, Other (and `Other` needs a
`description`). Missing or malformed fields come back together as `400` with an `errors` object keyed
by field name.

#### 3k · Update a record

```http
PATCH {{baseUrl}}/api/temple-records/{{templeRecordId}}
Authorization: Bearer {{token}}
Content-Type: application/json

{ "phone": "+94 81 999 0000", "village": "Wattegama Town" }
```

Only the fields you send are validated and written - everything else stays as it was. An empty body
is a `400 Nothing to update.` Editing is allowed while the record is `Active`, `Pending approval` or
`Changes requested`; a temple with a deletion request pending is frozen (`409`).

#### 3l–3n · Co-Administrators (appoint, update, remove)

```http
POST   {{baseUrl}}/api/temple-records/{{templeRecordId}}/co-admins
       { "role": "Designated Technical Administrator", "name": "Test Person", "email": "co@example.com" }
PATCH  {{baseUrl}}/api/temple-records/{{templeRecordId}}/co-admins/{{coAdminId}}
DELETE {{baseUrl}}/api/temple-records/{{templeRecordId}}/co-admins/{{coAdminId}}
```

One person may serve one temple. Appointing the same email again - here or on another temple -
returns `409`:

```json
{
  "success": false,
  "message": "co@example.com is already a Co-Administrator of Sri Sambodhi Maha Viharaya. One Co-Administrator can serve only one temple.",
  "errors": {
    "email": "Already appointed to another temple."
  }
}
```

`appointedOn` is stamped with today's date and returned as `YYYY-MM-DD`.

**The PATCH is partial** - send only what changes. The details screen's status switch sends one field:

```http
PATCH {{baseUrl}}/api/temple-records/{{templeRecordId}}/co-admins/{{coAdminId}}
Authorization: Bearer {{token}}
Content-Type: application/json

{ "status": "Suspended" }
```

→ `200` with the whole person back, everything else untouched:

```json
{
  "success": true,
  "message": "Co-Administrator updated.",
  "coAdmin": {
    "id": "…",
    "role": "Trustee",
    "name": "Nimal Perera",
    "email": "nimal@example.com",
    "phone": "0771234567",
    "appointedOn": "2026-11-17",
    "status": "Suspended"
  }
}
```

`status` is one of `Active`, `Invited`, `Suspended` (`Active` when it is left out of an appointment).
The other keys are `role`, `name`, `email`, `phone` and `reference`. A body with none of them is
`400 {"success": false, "message": "Nothing to update. Send at least one field."}`, an unknown
`coAdminId` is `404`, and changing the email to one already appointed somewhere is the same `409` as
above.

#### 3q–3r · Deletion requests

```http
POST {{baseUrl}}/api/temple-records/{{templeRecordId}}/request-deletion   → "Deletion requested", date stamped
POST {{baseUrl}}/api/temple-records/{{templeRecordId}}/cancel-deletion    → back to "Active", date cleared
```

An approved temple cannot be deleted outright, and a deletion request must be cancelled - not
deleted - before the temple is editable again.

#### Deleting a request

```http
DELETE {{baseUrl}}/api/temple-records/{{templeRecordId}}
Authorization: Bearer {{token}}
```

Only a request that was never approved can be dropped (`Pending approval` or `Changes requested`).
Anything else is `409`:

```json
{
  "success": false,
  "message": "Cannot delete a temple that is \"Active\". Allowed here: Pending approval, Changes requested."
}
```

#### 3s · Writes without a token → `401`

```http
POST {{baseUrl}}/api/temple-records
{ "name": "No token" }
```

Every write is rate-limited to 30 per 15 minutes per IP (`WRITE_RATE_LIMIT_MAX`).

---

#### 4 · Temple admin

```http
POST {{baseUrl}}/api/auth/register
Content-Type: application/json
```

Request body:

```json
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

No `templeName` / `templeCode` - a temple admin registers the temple afterwards.

**201 Created**

```json
{
  "success": true,
  "message": "Registration successful. Check your inbox to confirm your email address.",
  "user": {
    "id": "3087473a-4fa6-4d27-a57c-4ed1b7fade20",
    "role": "temple-admin",
    "firstName": "Sunil",
    "lastName": "Perera",
    "email": "sunil.admin@example.com",
    "phone": "0771234567",
    "templeId": null,
    "templeName": null,
    "templeCode": null,
    "designation": "Chief Incumbent Monk",
    "designationOther": null,
    "committee": null,
    "nic": null,
    "emailVerified": false,
    "status": "pending",
    "createdAt": "2026-11-17T02:53:38.545Z"
  },
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…",
  "emailVerification": {
    "sent": true,
    "expiresInHours": 24,
    "expiresAt": "2026-11-18T07:14:24.649Z",
    "messageId": "<b1c2d3e4.1700000000@gapp.email>",
    "verifyUrl": "http://localhost:5173/auth/verify-email?token=5da3a160…",
    "token": "5da3a1607e69a0bc90a7481c3e9683da582068cb524b3595107324eea70d8813"
  }
}
```

The collection's test script stores `token`, `userId`, `verificationToken` and `verificationUrl` for
the later requests.

When SMTP is not configured the same block comes back as
`{ "sent": false, "error": "SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in backend/.env." }`
and everything else still works - the token and link are there.

`designation: "Other"` requires `designationOther` - that is request **4b**.

#### 4b · Temple admin, designation `Other`

Same request as 4 with `"designation": "Other"` plus `"designationOther": "…"`. Without the second
field the answer is a `400` naming `designationOther` - the server never stores a bare `Other`.

### 3.4 Committee Member

A Committee Member registers *against* an existing temple: `templeCode` is one of the 15 seeded codes (step 2 lists
them) and `committee` is one of `Dayaka Sabhawa`, `Event or Programme Committee`,
`Other`.

#### 5 · Committee member

```http
POST {{baseUrl}}/api/auth/register
Content-Type: application/json
```

Request body:

```json
{
  "role": "committee-member",
  "firstName": "Nimal",
  "lastName": "Fernando",
  "email": "nimal.committee@example.com",
  "phone": "0712345678",
  "templeName": "Sri Sambodhi Maha Viharaya",
  "templeCode": "SMB-VIH-0042",
  "village": "Kadolkele",
  "district": "Gampaha",
  "committee": "Dayaka Sabhawa",
  "designation": "Secretary",
  "password": "Temple@2026",
  "confirmPassword": "Temple@2026",
  "agreedToTerms": true
}
```

`templeCode` must exist in `temples`; `templeId` comes back filled and `templeName` is normalised to
the name stored in the database.

#### 5b · Committee member, `Other` / `Other`

Same request as 5 with `"committee": "Other"` + `"committeeOther": "…"` and `"designation": "Other"` +
`"designationOther": "…"`. Both extra fields are required as soon as the matching value is `Other`.

### 3.5 Family User

A Family User belongs to one temple (`templeCode`) and brings a NIC, unique across the whole table -
`\d{9}[vVxX]` or `\d{12}`.

#### 6 · Family user

```http
POST {{baseUrl}}/api/auth/register
Content-Type: application/json
```

Request body:

```json
{
  "role": "family-user",
  "firstName": "Kasun",
  "lastName": "Silva",
  "email": "kasun.family@example.com",
  "phone": "0755551234",
  "templeName": "Gangaramaya Viharaya",
  "templeCode": "GNG-VIH-0001",
  "nic": "901234567V",
  "address": "45 Temple Road",
  "village": "Hunupitiya",
  "district": "Colombo",
  "postalCode": "00200",
  "password": "Temple@2026",
  "confirmPassword": "Temple@2026",
  "agreedToTerms": true
}
```

`nic` is unique as well: re-running this step with an existing NIC answers
`409 {"success":false,"message":"An account with this NIC already exists.", "errors":{"nic":"This NIC is already registered."}}`.
Change the last character, or run `npm run reset` first.

`nic` is unique, `postalCode` is exactly 5 digits.

**District tip:** send it in English (`Gampaha`) or Sinhala (`ගම්පහ`) - both are accepted and the
English name is stored.

---

---

## 4. Endpoint reference

| Method & path                        | Body                                          | Success                               |
|--------------------------------------|-----------------------------------------------|---------------------------------------|
| `GET /api/health`                    | -                                             | `200`                                 |
| `GET /api/temples`                   | -                                             | `200` · 15 temples                    |
| `GET /api/temples/:code`             | -                                             | `200` · `404`                         |
| `GET /api/registration/options`      | -                                             | `200`                                 |
| `GET /api/registration/districts`    | -                                             | `200` · 25                            |
| `POST /api/auth/register`            | role + role fields                            | `201` · `400` · `409` · `429`         |
| `POST /api/auth/login`               | `email`, `password`                           | `200` · `400` · `401` · `403` · `429` |
| `GET /api/auth/verify-email?token=`  | -                                             | `200` · `400` · `410`                 |
| `POST /api/auth/verify-email`        | `{ "token": "…" }`                            | same                                  |
| `POST /api/auth/resend-verification` | `{ "email": "…" }`                            | `200` (always) · `400` · `429`        |
| `GET /api/auth/me`                   | - (Bearer)                                    | `200` · `401`                         |
| `GET /api/auth/mail-status`          | -                                             | `200` · `smtpConfigured`              |
| `GET /api/temple-records`            | -                                             | `200` · filters, counts, paging       |
| `GET /api/temple-records/mine`       | - (Bearer)                                    | `200` · `401`                         |
| `GET /api/temple-records/:id`        | -                                             | `200` · `404`                         |
| `POST /api/temple-records`           | record fields                                 | `201` · `400` · `401` · `429`         |
| `PATCH /api/temple-records/:id`      | any record fields                             | `200` · `400` · `403` · `409`         |
| `DELETE /api/temple-records/:id`     | -                                             | `200` · `403` · `404` · `409`         |
| `POST …/:id/approve`                 | -                                             | `200` · `403` · `409`                 |
| `POST …/:id/request-changes`         | `{ "note": "…" }`                             | `200` · `400` · `403`                 |
| `POST …/:id/request-deletion`        | -                                             | `200` · `403` · `409`                 |
| `POST …/:id/cancel-deletion`         | -                                             | `200` · `403` · `409`                 |
| `POST …/:id/co-admins`               | role, name, email                             | `201` · `400` · `409`                 |
| `PATCH …/co-admins/:coAdminId`       | any of role/name/email/phone/reference/status | `200` · `400` · `404` · `409`         |
| `DELETE …/co-admins/:coAdminId`      | -                                             | `200` · `404`                         |

That table is the whole surface this collection covers: sign-in, registration and the temple
information endpoints. Both halves read the same schema: the `temple-records` routes read
`public.temples` and its child tables, and the auth/registration routes read `public.users` and the two
token tables. The same backend also serves the admin module on the same port -
`/api/users`, `/api/families`, `/api/audit-logs` - which nothing here calls, so it can be ignored
while testing.

**Rate limits** (per IP): register 30 / 15 min (`REGISTER_RATE_LIMIT_MAX`), sign in 10 / 15 min
(`LOGIN_RATE_LIMIT_MAX`), confirm 30 / 15 min,
resend 10 / 15 min (`RESEND_RATE_LIMIT_MAX`), health 60 / min, reference and temple-record reads
60 / min, temple-record writes 30 / 15 min (`WRITE_RATE_LIMIT_MAX`).

**Validation summary**

| Field             | Rule                                                         |
|-------------------|--------------------------------------------------------------|
| `email`           | `name@domain.tld`, unique, ≤ 255 chars                       |
| `phone`           | required, ≤ 30 chars                                         |
| `password`        | 8–64, upper + lower + digit + symbol, no spaces              |
| `confirmPassword` | must equal `password`                                        |
| `agreedToTerms`   | must be `true` (boolean)                                     |
| `templeCode`      | must exist in `temples`, case-insensitive                    |
| `district`        | one of the 25 names, English or Sinhala                      |
| `designation`     | per role: temple-admin list, or committee list, plus `Other` |
| `committee`       | `Dayaka Sabhawa`, `Event or Programme Committee`, `Other`    |
| `xxxOther`        | required when the matching value is `Other`                  |
| `nic`             | `\d{9}[vVxX]` or `\d{12}`, unique                            |
| `postalCode`      | exactly 5 digits                                             |

---

---

## 5. Writing a request by hand

Every request in sections 3 and 4 already shows its method, URL and headers in a fenced `http` block, so if the
collection is not imported you only have to fill three fields in a new request tab:

- **Method + URL:** copy the first line of the block, e.g. `POST {{baseUrl}}/api/auth/register`
- **Headers:** the lines under it, e.g. `Content-Type: application/json`
- **Body:** raw → JSON → the payload printed under the block

For the token endpoint: **Headers** → `Authorization` = `Bearer <token from the register response>`.

To capture the token automatically, open the Register request → **Scripts → Post-response**:

```js
const body = pm.response.json();
if (body.token) pm.collectionVariables.set('token', body.token);
if (body.emailVerification?.token) pm.collectionVariables.set('verificationToken', body.emailVerification.token);
```

### A fresh email on every run

Register is unique by email, so repeated runs need a new address. Add a **Pre-request** script to a
Register request:

```js
const id = Math.random().toString(36).slice(2, 10);
pm.collectionVariables.set('freshEmail', `test.${id}@example.com`);
```

Then put `{{freshEmail}}` where the email goes:

```json
{
  "role": "temple-admin",
  "email": "{{freshEmail}}",
  "…": "…"
}
```

Other conveniences:

- **Run all:** collection → **Run** → *Run collection* → results per request with assertions.
- **More registrations per minute:** start the API with `REGISTER_RATE_LIMIT_MAX=200 npm run dev`.
- **Hide the token/link in responses:** `EXPOSE_VERIFICATION_LINK=false` in `.env` (production default).
- **New link without a new account:** request 7b, then read `emailVerification.token` from its response.
- **New reset link:** request 7c - it saves `resetToken` for 7d. Ask again for a fresh one; the
  previous link stops working.
- **Is a link still good?** request 7e reads it without spending it - the same call the page makes
  when it opens.

---

---

## 6. Checking the result in pgAdmin

After a run, open a Query Tool on `temple_management`:

Everything is in `public`, so the plain table name works - the schema is written out here anyway so
the queries read the same whatever your default schema is.

```sql
SELECT role,
       first_name,
       email,
       temple_code,
       district,
       email_verified,
       status,
       created_at
FROM public.users
ORDER BY created_at DESC;
```

```sql
SELECT u.email, u.email_verified, t.expires_at, t.consumed_at
FROM public.email_verification_tokens t
         JOIN public.users u ON u.id = t.user_id
ORDER BY t.created_at DESC;
```

`consumed_at` filled + `email_verified = true` = step 7 worked. Clean up with
`npm run reset` when the table gets crowded.

---

---

## 7. Troubleshooting

| What you see                                                   | Why / fix                                                                                                                |
|----------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------|
| `Could not get response` / `ECONNREFUSED`                      | Backend not running, or wrong `baseUrl` port. `npm run dev` in `backend/`.                                               |
| The API exits at startup with `Could not start the API`        | PostgreSQL down or `DATABASE_URL` wrong → [PGADMIN.md](PGADMIN.md).                                                      |
| `400 Validation failed.` with fields you did fill              | Check the lists in `GET /api/registration/options` - a designation from the other role, or a district not in the 25.     |
| `409` on every Register                                        | That email (or NIC) already exists. Change it or `npm run reset`.                                                        |
| `401 Missing Authorization: Bearer` on 3f or 9                 | Nothing is in `{{token}}`. Run request 4 (Register) first - it saves the JWT for you.                                    |
| `401 ...must carry the JWT...not the email confirmation token` | You pasted `emailVerification.token` (64 hex characters, no dots). `{{token}}` must be the 3-part JWT from `body.token`. |
| `401 Session token expired`                                    | JWT is older than 7 days. Run a Register request again.                                                                  |
| `401 Token rejected by this server`                            | The JWT was signed with a different `JWT_SECRET` - usually the server restarted with a new `.env`. Register again.       |
| `429 Too many registration attempts`                           | Limiter: 30 per 15 min per IP. Wait, restart the API, or raise `REGISTER_RATE_LIMIT_MAX`.                                |
| `emailVerification.sent: false`                                | Read `emailVerification.error`. Usually SMTP is not configured, or Gmail rejected the password - use an App Password.    |
| `[mail] SMTP check failed: Invalid login: 535-5.7.8`           | Gmail needs an App Password, not your account password.                                                                  |
| `[mail] SMTP check failed: connect ETIMEDOUT`                  | Port blocked - try 587 (`SMTP_SECURE=false`) or 465 (`true`), or Mailtrap for local testing.                             |
| `403 You can only change temples you administer`               | You are signed in as another admin. Use a token whose email is in `temple_owners` for that record.                       |
| `403 Only the system administrator can do that`                | Approve / send-back need `{{superToken}}`. Run step 0b (Sign in - Super Administrator) so it is filled.                  |
| `401 Email or password is incorrect`                           | Wrong password, or no account with that email. Both answer the same way on purpose.                                      |
| `403 Confirm your email address before signing in`             | That account never opened its confirmation link. Use `/api/auth/resend-verification`, then step 7.                       |
| `403 This account is suspended`                                | `users.status` is `suspended`. `npm run seed` puts the super admin back to `active`.                                     |
| Sign-in works but approve still says `403`                     | You signed in as a temple admin, not the super admin. Check `user.role` in the sign-in response.                         |
| `429 Too many sign-in attempts`                                | Limiter: 10 per 15 min per IP. Wait, restart the API, or raise `LOGIN_RATE_LIMIT_MAX` in `backend/.env`.                 |
| `409 Cannot delete a temple that is "Active"`                  | Active temples must go through `request-deletion`. Only `Pending approval` and `Changes requested` can be dropped.       |
| `429 Too many temple changes`                                  | Write limiter: 30 per 15 min per IP. Wait, or raise `WRITE_RATE_LIMIT_MAX` in `backend/.env`.                            |
| `400 Malformed JSON in request body`                           | A trailing comma or unquoted key in the raw body.                                                                        |
| `404 Route not found: GET /api/...`                            | Typo in the path - compare with section 4.                                                                               |
| Response has `passwordHash`                                    | It never should; if you see it, you are not on this version of the backend.                                              |

---

---

## 8. What is not tested here (yet)

- **Account approval** - `users.status` stays `pending` for registered admins; nothing in the API
  moves an account to `active` apart from the seeded super admin.
- **Sign-out / refresh tokens** - the JWT is the whole session; there is no revocation endpoint.
- **Frontend** - the React app does not call this API yet; the registration form and the temple pages
  still use their in-browser demo stores, and `/auth/login` in the frontend is the mock sign-in.
- **Password reset** - no `forgot-password` endpoint; a forgotten password is reset by re-running
  `npm run seed` (super admin) or re-registering.