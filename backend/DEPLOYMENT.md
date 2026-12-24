# Deploying: Supabase (Mumbai) for the database, Vercel for the API

Two hosted pieces:

| Piece                     | Host                                  | Region                                                      |
|---------------------------|---------------------------------------|-------------------------------------------------------------|
| PostgreSQL database       | **Supabase**                          | **South Asia (Mumbai) - `ap-south-1`**                      |
| Express API (``)          | **Vercel** (Node serverless function) | `bom1` (Mumbai) - the closest Vercel region to the database |
| React app (`../frontend`) | anywhere static (Vercel works)        | -                                                           |

Everything below was checked against this repo: the API runs through a serverless entry (`backend/api/index.mjs`), reads
Supabase over SSL, and answers `/api/health` even as a cold start.

---

## 1. Create the Supabase project (Mumbai)

1. <https://supabase.com/dashboard> → **New project**.
2. **Region:** `South Asia (Mumbai)` - `ap-south-1`. Do not pick Singapore or Tokyo; the API is in Mumbai too.
3. Save the database password somewhere safe. Supabase shows it once.

### Copy the right connection string

**Project Settings → Database → Connection string → Connection pooling → Transaction mode (port 6543):**

```
postgresql://postgres.<project-ref>:<PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres
```

Two traps here:

* **Use the pooler host** (`aws-0-ap-south-1.pooler.supabase.com`), not `db.<ref>.supabase.co`. The
  direct host is IPv6-only and a Vercel function will simply time out.
* **Transaction mode (6543)** for the running API. Session mode (5432) is fine for the one-off schema
  load in step 2, and is what you should use if a script complains about a closed connection.

SSL is switched on automatically for a `supabase.com` host by `src/config/database.ts`, so the
URL does not need `?sslmode=require` - adding it is harmless.

## 2. Build the tables in Supabase

The same files `npm run seed` applies are in `db`. Fastest path is to run the seed from
your machine against Supabase - it creates every table **and** the Super Administrator.

**PowerShell** (from ``):

```powershell
$env:DATABASE_URL = "postgresql://postgres.<ref>:<PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
npm run seed
```

Note the port: **5432** (session mode) for this step, so one connection runs every file in order.
It prints `Applying db/schema.sql … Done. temples: 15, users: 1`. Then, if you want the demo data:

```powershell
npm run seed:demo; npm run seed:requests; npm run seed:temples; npm run seed:families; npm run seed:audit
```

The seed applies, in this order:

```
db/schema.sql                             module tables (public.users, public."temples", ...)
db/oauth.sql                              Google sign-in: oauth_accounts, oauth_states, exchange codes,
                                          plus profile_completed / profile_completed_at on public.users
db/temple-records.sql                     temple record columns and the temple register
db/communications.sql                     announcements, events, notifications
db/announcement.cancellation.history.sql  cancellation history + dispatch retry columns
db/20261216_notification_recovery.sql     notification recovery metadata
db/20261217_notification_dispatch_attempts.sql  dispatch attempts table
db/20261220_activities_schema_repair.sql  activity/event lifecycle columns
db/seed-temples.sql                       the 15 temples
```

Prefer the dashboard? Run the same files, in that order, in the **SQL Editor** - then
`npm run seed:admin` for the Super Administrator.

### One schema: `public`

Everything lives in `public` - `users`, `"temples"`, the token tables, the communications tables. There
is no second `registration` schema, and the code does not read one.

A database built by an earlier release may still carry that schema. Folding it in is a one-off copy;
no row is dropped and no password changes:

```powershell
npm run migrate:unified
```

`script/migrate-unified-schema.ts` copies `registration.users` / `registration.temples` into
`public.users` / `public."temples"` (matching temples by code so nobody loses a temple), moves the
verification and reset tokens across, then drops the `registration` schema. It prints how many rows
moved and which schemas remain - expect just `public`. Running it twice is a no-op.

### Upgrading a database that predates the dated migrations

Later releases select columns and a table that only the dated files in `db/` add. On a database built
before they were part of the seed, that shows up as `500 Internal server error` on the notification or
activity screens (`column ... does not exist`). `npm run seed` now applies them, and every statement is
`IF NOT EXISTS`, so running it against a populated database adds only what is missing:

```powershell
npm run seed
```

## 3. Deploy the API to Vercel

The API is its own Vercel project. `backend/vercel.json` is already in the repo:

```json
{
  "framework": null,
  "installCommand": "npm install --include=dev",
  "buildCommand": "npm run build",
  "outputDirectory": "public",
  "rewrites": [
    {
      "source": "/(.*)",
      "destination": "/api/index"
    }
  ],
  "functions": {
    "api/index.mjs": {
      "maxDuration": 30,
      "includeFiles": "{dist/**,node_modules/bcrypt/**}"
    }
  },
  "crons": [
    {
      "path": "/api/cron/retention",
      "schedule": "0 3 * * *"
    }
  ]
}
```

`"installCommand": "npm install --include=dev"` is not decoration. The build needs `tsc`, and
`typescript` is a **devDependency**; because `NODE_ENV=production` is set in the project's environment
variables, npm would otherwise skip devDependencies and the build would die with
`sh: line 1: tsc: command not found` / `BUILD_UTILS_SPAWN_127`.

`"outputDirectory": "public"` plus the committed `backend/public/robots.txt` satisfy a check Vercel
runs *after* a successful build: with the framework preset on "Other" and a build command set, it
requires a static output directory and fails with `STATIC_BUILD_NO_OUT_DIR` when there is none. This
API has no static assets, so `public/` holds a single `robots.txt` that disallows everything. Static
files are served before rewrites, so only `/robots.txt` comes from disk and every other path still
reaches the function. Do **not** point the output directory at `dist` - that would publish the
compiled server code as downloadable files.

`"includeFiles": "{dist/**,node_modules/bcrypt/**}"` ships two things the file tracer cannot always
find for you: the compiled app, and bcrypt's native binary. `bcrypt` loads
`prebuilds/linux-x64/bcrypt.glibc.node` through `node-gyp-build`, which scans the folder with `fs` at
runtime, so the binary is invisible to Vercel's tracer and the function dies on load (`500 FUNCTION_INVOCATION_FAILED`
on every path) if it is left out. The glob must be **one string**:
Vercel rejects an array with `functions.api/index.mjs.includeFiles should be string`.

`api/index.mjs` is the serverless entry: it imports the compiled Express app lazily, inside
`try/catch`, so a boot failure answers with JSON (`{"success":false,...,"detail":"..."}`) instead of
Vercel's opaque error page. It connects once per cold start, then hands every request to the app in
`dist/app.js`. Nothing calls `app.listen()` there - a serverless function has no port.

**CLI** (recommended, from ``):

```powershell
npm i -g vercel
vercel login
vercel link          # create a new project, name it e.g. temple-api
vercel --prod
```

The `vercel link` wizard asks about the directory: run it **inside ``**, and answer *“No”* to “Link to existing
project?”. That makes `` the project root, which is what the
`api/` folder and the config file assume.

**Dashboard alternative:** Add New → Project → import the repo → **Root Directory: `backend`** →
Framework preset **Other** → build command `npm run build` → deploy.

### Environment variables (Vercel → Project → Settings → Environment Variables)

Production **and** Preview:

| Key                                                                       | Value                                                                                                                                                                           |
|---------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `DATABASE_URL`                                                            | Supabase **pooler**, port **6543**, transaction mode                                                                                                                            |
| `NODE_ENV`                                                                | `production`                                                                                                                                                                    |
| `JWT_SECRET`                                                              | long random string - `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`                                                                                 |
| `JWT_EXPIRES_IN`                                                          | `90d` for three months, or `30d` / `12h` / a bare number of days. Default `7d`, hard ceiling `90d`                                                                              |
| `JWT_SESSION_EXPIRES_IN`                                                  | lifetime of a sign-in where **Remember me** was unticked. Default `12h`, never longer than `JWT_EXPIRES_IN`                                                                     |
| `SUPER_ADMIN_TEMPLE_WRITE`                                                | `false`. Off = the Super Administrator reviews and sets status but cannot edit a temple's own information (§14.3). On = allowed, and every use is audit-logged (§14.4 rule 12). |
| `DB_POOL_MAX`                                                             | `3` (a function instance should not hold ten pooled connections)                                                                                                                |
| `CORS_ORIGIN`                                                             | the frontend URL(s), comma separated - e.g. `https://temple-app.vercel.app,http://localhost:5173`                                                                               |
| `FRONTEND_URL`                                                            | `https://temple-app.vercel.app` - base for the verification, password-reset and approval links sent by email                                                                    |
| `SUPER_ADMIN_EMAILS`                                                      | your email(s)                                                                                                                                                                   |
| `CRON_SECRET`                                                             | random string - Vercel sends it to the retention cron job as a Bearer token                                                                                                     |
| `EXPOSE_VERIFICATION_LINK`                                                | `false` (with SMTP configured, links go by email only)                                                                                                                          |
| `SMTP_HOST` `SMTP_PORT` `SMTP_SECURE` `SMTP_USER` `SMTP_PASS` `MAIL_FROM` | your mail provider                                                                                                                                                              |
| `CLOUDINARY_CLOUD_NAME` `CLOUDINARY_API_KEY` `CLOUDINARY_API_SECRET`      | profile pictures; without them uploads answer 503 and nothing else breaks                                                                                                       |
| `GOOGLE_AUTH_ENABLED`                                                     | `false` until the credentials below are in place. `true` = **Continue with Google** is live. See [SOCIAL-SIGN-IN.md](SOCIAL-SIGN-IN.md).                                        |
| `GOOGLE_CLIENT_ID` `GOOGLE_CLIENT_SECRET`                                 | the Web application client from the Google Cloud console. The secret is used server-side only.                                                                                  |
| `GOOGLE_REDIRECT_URI`                                                     | `https://<api-host>/api/auth/google/callback` - must match the console **exactly** (no trailing slash)                                                                          |
| `FACEBOOK_AUTH_ENABLED`                                                   | `false` until the values below are in place. `true` = **Continue with Facebook** is live. Independent of Google.                                                                |
| `FACEBOOK_APP_ID` `FACEBOOK_APP_SECRET`                                   | the Meta app's id and secret (Settings → Basic). The secret is used server-side only.                                                                                           |
| `FACEBOOK_REDIRECT_URI`                                                   | `https://<api-host>/api/auth/facebook/callback` - must match the console **exactly**                                                                                            |
| `FACEBOOK_GRAPH_VERSION`                                                  | optional, default `v27.0`. Meta retires a version about two years after the next ships.                                                                                         |
| `OAUTH_RATE_LIMIT_MAX`                                                    | requests per window on the sign-in endpoints, shared by both providers. Default `30`                                                                                            |

You do **not** need `PORT` (Vercel ignores it) or `UPLOAD_DIR` (it defaults to `/tmp/uploads` there).

Redeploy after changing variables: `vercel --prod`, or *Deployments → … → Redeploy*.

## 4. Check it

```powershell
curl https://temple-api.vercel.app/api/health
# {"success":true,"message":"Backend and PostgreSQL are connected"}

curl -X POST https://temple-api.vercel.app/api/auth/login `
  -H "Content-Type: application/json" `
  -d '{"email":"superadmin@quicksolution.lk","password":"super@2026"}'
```

`/api/health` answering **503** with *“The API cannot reach its database right now”* means Vercel
cannot reach Supabase - almost always the direct `db.…supabase.co` host instead of the pooler, or a
password with `@`/`#` in it that needs URL-encoding (`@` → `%40`).

## Google and Facebook sign-in

Both providers ship **off**, and each one can be turned on without the other. The steps are the same
three: run `npm run seed` (adds `db/oauth.sql`), set that provider's flag plus its three credentials,
and register its exact redirect URI in the provider's console (Google Cloud / Meta for Developers).
Facebook also needs the `email` permission approved, or sign-in is refused with `OAUTH_NO_EMAIL`. Full
instructions, including both consent screens and the acceptance checks:

- [`backend/SOCIAL-SIGN-IN.md`](SOCIAL-SIGN-IN.md)

## Troubleshooting

| Symptom in the Vercel log                                                                        | Cause                                                                                                                                                                                                                                                   | Fix                                                                                                                                                                                                                      |
|--------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `sh: line 1: tsc: command not found`, `BUILD_UTILS_SPAWN_127`, `added ~110 packages` just before | `NODE_ENV=production` in the env vars makes `npm install` skip devDependencies, so `typescript` is never installed                                                                                                                                      | keep `"installCommand": "npm install --include=dev"`, or remove `NODE_ENV` from the dashboard - Vercel sets it for you                                                                                                   |
| `[STATIC_BUILD_NO_OUT_DIR] No Output Directory named "public" found after the Build completed`   | the "Other" preset demands a static output dir once a build command is set                                                                                                                                                                              | keep `"outputDirectory": "public"` and the committed `backend/public/robots.txt`                                                                                                                                         |
| `500 FUNCTION_INVOCATION_FAILED` on **every** path, including `/`                                | the function died while loading, before any of our code ran. Two known causes: `mkdirSync()` on the read-only filesystem (an upload config that resolves against `process.cwd()` instead of `/tmp`), and bcrypt's native binary missing from the bundle | upload paths must go through `src/config/paths.ts` (`uploadDirFor`), and `includeFiles` must ship `node_modules/bcrypt/**`. If you would rather delete the class of problem, swap native `bcrypt` for pure-JS `bcryptjs` |
| `500` with `{"detail": "..."}` in the body                                                       | `api/index.mjs` could not boot and is telling you why                                                                                                                                                                                                   | `Cannot find module '/var/task/dist/app.js'` → build output missing; `No native build was found` → the bcrypt line above; `JWT_SECRET is not set` → add the variable and redeploy                                        |
| `ENOTFOUND` / `ETIMEDOUT` on the database, or `/api/health` → 503                                | the direct `db.<ref>.supabase.co` host (IPv6-only), a missing `DATABASE_URL`, or a password with `@` `#` `/` that needs URL-encoding                                                                                                                    | use the pooler host on port 6543, re-check the variable, redeploy                                                                                                                                                        |
| Browser shows a CORS error, API itself responds fine                                             | frontend origin not in `CORS_ORIGIN`                                                                                                                                                                                                                    | add it (comma separated) and redeploy                                                                                                                                                                                    |
| `Removed N ignored files` mentioning `.env.example`                                              | `.vercelignore` drops `.env.*`                                                                                                                                                                                                                          | expected - env vars come from the dashboard, and the files stay in git                                                                                                                                                   |
| Announcement attachment uploads vanish after a while                                             | `/tmp` is per-instance on Vercel                                                                                                                                                                                                                        | expected; move attachments to Cloudinary / Supabase Storage                                                                                                                                                              |
| `Warning: Due to "engines": { "node": "22.x" } … Project Settings ("26.x") will not apply`       | `engines` wins over the dashboard                                                                                                                                                                                                                       | harmless - 22.x is deliberate (prebuilt `bcrypt`)                                                                                                                                                                        |

## 5. Point the frontend at it

The React app already reads `VITE_API_URL` (five services fall back to `/api` when it is unset):

```
VITE_API_URL=https://temple-api.vercel.app/api
```

Build the frontend with that value in the environment (Vercel: *Settings → Environment Variables* on
the frontend project, then redeploy), and add the frontend domain to `CORS_ORIGIN` on the API project.
Both must be done together - a mismatch shows up as a CORS error in the browser console and a blocked
sign-in.

---

## What behaves differently from localhost

| Local                                                                 | On Vercel                                    | Effect                                                                                                                                                                   |
|-----------------------------------------------------------------------|----------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `setInterval` sweeps deletion windows hourly (`startTempleRetention`) | no long-lived process                        | `vercel.json` cron calls `GET /api/cron/retention` daily at 03:00 UTC. Hobby plans allow daily crons; anything finer needs Pro.                                          |
| One pool, many connections                                            | many short-lived function instances          | the pool is capped by `DB_POOL_MAX`, and Supabase's pooler does the real multiplexing                                                                                    |
| `backend/uploads/**` on disk                                          | `/tmp/uploads/**`, wiped on every cold start | **announcement attachments do not survive.** Profile pictures are fine (Cloudinary). Move attachments to Cloudinary or Supabase Storage before using them in production. |
| `express-rate-limit` counters in RAM                                  | one counter per instance                     | limits still work but are per-instance, so treat them as a courtesy, not a security control                                                                              |
| `npm run seed` / `reset` against localhost                            | run from your machine, pointed at Supabase   | never expose those scripts as routes                                                                                                                                     |

Other things worth knowing:

* **Supabase free tier pauses** a project after ~1 week of no queries. The first request after that
  takes a few seconds and the API may answer 503 once. A daily cron keeps it warm.
* **Cold starts** (~1 s) are normal; the first request after a deploy is the slowest.
* **bcrypt** is a native module. Vercel's Node 22 image has a matching prebuild; if a build ever fails
  on it, `npm i bcryptjs` and swap the import in `src/utils/password.ts` - nothing else changes.
* **`npm start` is not used by Vercel** - it runs `npm run build` and then the function in `api/`.
  `npm start` still works locally.

## Files this deployment added or changed

```
backend/vercel.json                     build + rewrite + function config + retention cron
backend/api/index.mjs                   serverless entry (no app.listen, connects once per cold start)
backend/.vercelignore                   uploads/, test/, .env are not uploaded
backend/public/robots.txt               placeholder static output dir Vercel's post-build check needs
backend/src/config/paths.ts             upload root: env UPLOAD_DIR -> /tmp on Vercel -> ./uploads locally
backend/src/config/database.ts          SSL for Supabase hosts, pool cap, ensureDB() for cold starts
backend/src/routes/cron.routes.ts       GET /api/cron/retention, guarded by CRON_SECRET
backend/src/config/announcementUpload.ts uses the shared upload root
backend/src/app.ts                      CORS_ORIGIN as a comma-separated list, cron routes mounted
backend/.env.example                    the production variables, documented
backend/package.json                    "engines": { "node": "22.x" }
```

## Temple access control (§14.3 / §14.4)

The temple-record endpoints are authorized on the server, not in the browser. The mapping is:

| Endpoint                                                                     | Who                                                                                                                                                                                |
|------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `GET /api/temple-directory`                                                  | **Public.** Approved temples, public fields only (name, village, district, contact, description, facilities, Dana sessions). No banking, owners, committee, documents or capacity. |
| `GET /api/temple-records`                                                    | Signed in. Super Administrator: the whole register. Temple Admin / Co-Administrator: only the temples they own or are appointed to. Everyone else: 403.                            |
| `GET /api/temple-records/mine`                                               | Signed in. Owned temples **and** temples the caller is an active Co-Administrator of.                                                                                              |
| `GET /api/temple-records/:id`                                                | Signed in **and** attached to that temple (owner, active Co-Administrator, or the platform role for review - every platform read is audit-logged).                                 |
| `POST /api/temple-records`                                                   | `temple-admin` only, approved account, one open registration per temple.                                                                                                           |
| `PATCH /api/temple-records/:id`                                              | Owner, or a Co-Administrator with `"templeProfile": "full"`. The Super Administrator gets 403 unless `SUPER_ADMIN_TEMPLE_WRITE=true`.                                              |
| `POST /:id/approve`, `/reject`, `/suspend`, `/reinstate`, `/request-changes` | Super Administrator only (FR-06).                                                                                                                                                  |
| `POST /:id/co-admins…`                                                       | The temple's own Temple Admin only (§14.4 rule 4).                                                                                                                                 |
| `POST /:id/request-deletion`, `/cancel-deletion`, `/restore`                 | The temple's own administrators (a request, not an erasure).                                                                                                                       |
| `POST /:id/confirm-deletion`                                                 | Super Administrator only, and only while `TEMPLE_DELETION_FLOW` is not `disabled`.                                                                                                 |

Registration statuses are `Pending approval`, `Active` (shown as **Approved** - FR-06's word), `Changes requested`,
`Rejected`, `Suspended`, plus the two deletion states. The columns are plain `TEXT`, so no migration is needed.

Every status change, Co-Administrator change, deletion step and platform read of a temple record is written to
`audit_logs` (§14.4 rules 7 and 12, FR-14).