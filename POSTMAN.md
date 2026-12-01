# Postman guide - testing the registration API

Everything needed to test the registration backend with **Postman**: import the collection, run the
19-request flow, read the responses, and check the result in PostgreSQL. No frontend is involved.

Collection file: **`POSTMAN-COLLECTION.json`** (repository root)
Base URL: **`http://localhost:5000`**

---

## 0. Before you start

| Need                                   | How                                                                                              |
|----------------------------------------|--------------------------------------------------------------------------------------------------|
| PostgreSQL running + database + tables | [PGADMIN.md](PGADMIN.md) steps 1–4                                                               |
| Registration tables created            | `cd backend && npm run seed` → `Done. temples: 15, users: 0` (creates the `registration` schema) |
| Backend running                        | `cd backend && npm run dev` → `Server running at http://localhost:5000`                          |
| Postman installed                      | <https://www.postman.com/downloads/> (desktop app or web)                                        |

Confirm the server is alive before touching Postman:

```bash
curl http://localhost:5000/api/health
# {"success":true,"message":"Backend and PostgreSQL are connected"}
```

The server refuses to start at all if PostgreSQL is unreachable, so a healthy `/api/health` means both are up.

---

## 1. Import the collection

1. Postman → **Import** (top left) → **Files** → choose `POSTMAN-COLLECTION.json` from the repo root.
2. The collection **"Temple Management System - Registration API"** appears in the left sidebar with
   20 requests in run order.
3. Click the collection name → **Variables** tab. Everything is pre-filled; you only need to check
   `baseUrl`:

| Variable            | Default                 | Used for                                              |
|---------------------|-------------------------|-------------------------------------------------------|
| `baseUrl`           | `http://localhost:5000` | every request                                         |
| `token`             | *(empty)*               | JWT - filled automatically by any successful Register |
| `userId`            | *(empty)*               | filled automatically by Register                      |
| `templeCode`        | `SMB-VIH-0042`          | committee / family registrations                      |
| `verificationToken` | *(empty)*               | filled automatically by Register                      |
| `verificationUrl`   | *(empty)*               | the exact link that was emailed                       |
| `district`          | `Colombo`               | a valid district, refreshed by request 3b             |
| `committee`         | `Dayaka Sabhawa`        | a valid committee, refreshed by request 3b            |

> Every variable lives on the **collection**, so nothing needs saving and nothing leaks between
> collections. If you prefer environments: duplicate them into a Postman Environment with the same
> names.

---

## 2. Run order

Send them top to bottom (or use **Run collection**). Expected outcomes:

| #   | Request                                   | Method & path                        | Expect                       |
|-----|-------------------------------------------|--------------------------------------|------------------------------|
| 1   | Health                                    | `GET /api/health`                    | `200`                        |
| 2   | Temples – List                            | `GET /api/temples`                   | `200`, 15 temples            |
| 3   | Temples – Get by code                     | `GET /api/temples/SMB-VIH-0042`      | `200`                        |
| 3b  | Registration options                      | `GET /api/registration/options`      | `200`, 3 roles, 25 districts |
| 3c  | Registration districts                    | `GET /api/registration/districts`    | `200`, 25 districts          |
| 4   | Register – Temple Admin                   | `POST /api/auth/register`            | `201`                        |
| 4b  | Register – Temple Admin (Other)           | `POST /api/auth/register`            | `201`                        |
| 5   | Register – Committee Member               | `POST /api/auth/register`            | `201`                        |
| 5b  | Register – Committee Member (Other/Other) | `POST /api/auth/register`            | `201`                        |
| 6   | Register – Family User                    | `POST /api/auth/register`            | `201`                        |
| 7   | Verify email                              | `GET /api/auth/verify-email?token=…` | `200` `EMAIL_VERIFIED`       |
| 7b  | Resend verification                       | `POST /api/auth/resend-verification` | `200`                        |
| 8   | Mail status                               | `GET /api/auth/mail-status`          | `200`, `smtpConfigured`      |
| 9   | Get current user                          | `GET /api/auth/me` + Bearer          | `200`                        |
| 11  | Errors – weak payload                     | `POST /api/auth/register`            | `400` + `errors`             |
| 12  | Errors – duplicate email                  | `POST /api/auth/register`            | `409`                        |
| 13  | Errors – unknown temple                   | `POST /api/auth/register`            | `400`                        |
| 13b | Errors – district/designation             | `POST /api/auth/register`            | `400`                        |
| 14  | Errors – no token                         | `GET /api/auth/me`                   | `401`                        |

**Every email and every NIC must be unique.** Re-running a Register request returns `409` - change the
address (and the `nic` on the family-user payload), or reset the database (`npm run reset`).

The collection ships **tests** on most requests, so the **Test Results** tab tells you pass/fail
instead of you reading JSON by eye.

---

## 3. Step by step

Every step below stands on its own - method, URL, headers, body and the response to expect - so you
can work through it **without importing anything**. Set one Postman variable, `baseUrl` =
`http://localhost:5000` (or paste the URL directly), and copy the two tokens the responses hand you:
`token` → `/api/auth/me`, `emailVerification.token` → verification.

### 1 · Health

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

### 2 · Temples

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

### 3 · One temple

```http
GET {{baseUrl}}/api/temples/smb-vih-0042
```

Case-insensitive. `404` with `"Temple not found."` for an unknown code.

### 3b · Registration options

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

### 3c · Districts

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

## 4. Registering each role

### 4 · Temple admin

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

### 5 · Committee member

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

### 6 · Family user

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

## 5. Email verification (SMTP)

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

**Check it before anything else**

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

### 7 · Verify email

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

### 7b · Resend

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

### 8b · Current user

```http
GET {{baseUrl}}/api/auth/me
Authorization: Bearer {{token}}
```

Returns the same `user` object, including `emailVerified: true` after step 7. Without the header:
`401 {"success":false,"message":"Missing Authorization: Bearer <token> header."}`.

`password_hash` is never returned by any endpoint.

---

## 6. Deliberate failures

### 11 · Weak payload → `400`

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
    "templeCode": "Enter the temple code given by the temple office.",
    "address": "Enter your address.",
    "village": "Enter your village.",
    "district": "Select your district.",
    "postalCode": "Postal code must be exactly 5 digits.",
    "nic": "Enter a valid NIC (e.g. 901234567V or 200901234567)."
  }
}
```

Every bad field is reported at once, with the field name as the key - exactly what a form needs.

### 12 · Duplicate email → `409`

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

### 13 · Unknown temple code → `400`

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

### 13b · Value outside the lists → `400`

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

### 14 · No token → `401`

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

## 7. Endpoint reference

| Method & path                        | Body               | Success                        |
|--------------------------------------|--------------------|--------------------------------|
| `GET /api/health`                    | -                  | `200`                          |
| `GET /api/temples`                   | -                  | `200` · 15 temples             |
| `GET /api/temples/:code`             | -                  | `200` · `404`                  |
| `GET /api/registration/options`      | -                  | `200`                          |
| `GET /api/registration/districts`    | -                  | `200` · 25                     |
| `POST /api/auth/register`            | role + role fields | `201` · `400` · `409` · `429`  |
| `GET /api/auth/verify-email?token=`  | -                  | `200` · `400` · `410`          |
| `POST /api/auth/verify-email`        | `{ "token": "…" }` | same                           |
| `POST /api/auth/resend-verification` | `{ "email": "…" }` | `200` (always) · `400` · `429` |
| `GET /api/auth/me`                   | - (Bearer)         | `200` · `401`                  |
| `GET /api/auth/mail-status`          | -                  | `200` · `smtpConfigured`       |

That table is the registration surface. The same backend also serves the admin module on the same
port - `/api/health` (used above), `/api/users`, `/api/families`, `/api/audit-logs` - backed by the
`public` schema. Nothing in this collection calls those, so they can be ignored while testing
registration.

**Rate limits** (per IP): register 30 / 15 min (`REGISTER_RATE_LIMIT_MAX`), confirm 30 / 15 min,
resend 10 / 15 min (`RESEND_RATE_LIMIT_MAX`), health 60 / min, reference data 60 / min.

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

## 8. Writing a request by hand

Every request in sections 3–6 already shows its method, URL and headers in an ```http block, so if the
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

---

## 9. Checking the result in pgAdmin

After a run, open a Query Tool on `temple_management`:

The registration tables live in their own schema, so qualify them - `public.users` belongs to the
admin module and has a different shape.

```sql
SELECT role,
       first_name,
       email,
       temple_code,
       district,
       email_verified,
       status,
       created_at
FROM registration.users
ORDER BY created_at DESC;
```

```sql
SELECT u.email, u.email_verified, t.expires_at, t.consumed_at
FROM registration.email_verification_tokens t
         JOIN registration.users u ON u.id = t.user_id
ORDER BY t.created_at DESC;
```

`consumed_at` filled + `email_verified = true` = step 7 worked. Clean up with
`npm run reset` when the table gets crowded.

---

## 10. Troubleshooting

| What you see                                            | Why / fix                                                                                                             |
|---------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------|
| `Could not get response` / `ECONNREFUSED`               | Backend not running, or wrong `baseUrl` port. `npm run dev` in `backend/`.                                            |
| The API exits at startup with `Could not start the API` | PostgreSQL down or `DATABASE_URL` wrong → [PGADMIN.md](PGADMIN.md).                                                   |
| `400 Validation failed.` with fields you did fill       | Check the lists in `GET /api/registration/options` - a designation from the other role, or a district not in the 25.  |
| `409` on every Register                                 | That email (or NIC) already exists. Change it or `npm run reset`.                                                     |
| `401 Invalid or expired token` on `/me`                 | `{{token}}` is empty or older than 7 days - run a Register request again.                                             |
| `429 Too many registration attempts`                    | Limiter: 30 per 15 min per IP. Wait, restart the API, or raise `REGISTER_RATE_LIMIT_MAX`.                             |
| `emailVerification.sent: false`                         | Read `emailVerification.error`. Usually SMTP is not configured, or Gmail rejected the password - use an App Password. |
| `[mail] SMTP check failed: Invalid login: 535-5.7.8`    | Gmail needs an App Password, not your account password.                                                               |
| `[mail] SMTP check failed: connect ETIMEDOUT`           | Port blocked - try 587 (`SMTP_SECURE=false`) or 465 (`true`), or Mailtrap for local testing.                          |
| `400 Malformed JSON in request body`                    | A trailing comma or unquoted key in the raw body.                                                                     |
| `404 Route not found: GET /api/...`                     | Typo in the path - compare with section 7.                                                                            |
| Response has `passwordHash`                             | It never should; if you see it, you are not on this version of the backend.                                           |

---

## 11. What is not tested here (yet)

- **Login** - `POST /api/auth/login` does not exist; registration returns a JWT directly.
- **Approval** - `users.status` stays `pending`; nothing in the API approves an account yet.
- **Frontend** - the React app does not call this API; the registration form still uses its demo submit.
