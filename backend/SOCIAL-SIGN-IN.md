# Signing in with Google or Facebook

Two third-party sign-in providers are supported: **Google** and **Facebook**. They replace the earlier
placeholder that signed everybody in as a demo Temple Admin without contacting anybody.

They are independent of each other, and each is off until you supply *its* credentials **and** switch *its* flag on:

| Provider | Flag                    | Credentials                                                       |
|----------|-------------------------|-------------------------------------------------------------------|
| Google   | `GOOGLE_AUTH_ENABLED`   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |
| Facebook | `FACEBOOK_AUTH_ENABLED` | `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `FACEBOOK_REDIRECT_URI` |

A provider whose values are incomplete is treated exactly like one whose flag is off: its status
endpoint reports `enabled: false`, its `/start` answers `503 OAUTH_DISABLED`, its callback redirects
with that code, and **the frontend does not draw its button at all**. Nothing else changes, and the
other provider keeps working. You can ship this with Google only, Facebook only, both, or neither.

---

## 1. What happens on a sign-in

Both providers use the authorization-code flow and both end the same way - a single-use code that the
frontend trades for the application's own session. They differ in how the identity is verified, because
Google speaks OpenID Connect and Facebook does not.

### Google

```text
browser                     this API (holds the only secret)              Google
  |  click "Continue with Google"
  |--------------------------> GET /api/auth/google/start
  |                            - new state (43 chars), nonce, PKCE verifier
  |                            - state row stored, hash only, 10 min, single use
  |<-- 200 {authorizationUrl}  - client_id, redirect_uri, scope=openid email profile,
  |                            - state, nonce, code_challenge(S256), prompt=select_account
  |  window.location.assign(authorizationUrl)
  |------------------------------------------------------------------> consent screen
  |<------------------------------------------------------------------ 302 /api/auth/google/callback?code=…&state=…
  |--------------------------> GET /callback
  |                            - state must exist, be unused and unexpired (row is consumed)
  |                            - code -> tokens at Google (with the PKCE verifier)
  |<------------------------------- id_token (RS256) -----------------|
  |                            - signature via Google's JWKS, plus iss / aud / exp / iat
  |                            - nonce must equal the one stored with the state
  |                            - email_verified must be true
  |                            - identity = claims.sub (never the email address)
  |                            - account decision, status gate, then a 2-minute
  |                              single-use exchange code
  |<-- 302 /auth/google/callback?code=<exchange code>&next=…
  |--------------------------> POST /api/auth/google/exchange {code}
  |<-- {token, user, rememberMe, expiresAt, pendingApproval}   <- the normal session token
```

### Facebook

```text
browser                     this API (holds the app secret)                Facebook
  |  click "Continue with Facebook"
  |--------------------------> GET /api/auth/facebook/start
  |                            - new state, 10 min, single use, stored hashed
  |<-- 200 {authorizationUrl}  - client_id, redirect_uri, scope=email,public_profile,
  |                            - state, auth_type=rerequest
  |  window.location.assign(authorizationUrl)
  |------------------------------------------------------------------> consent screen
  |<------------------------------------------------------------------ 302 /api/auth/facebook/callback?code=…&state=…
  |--------------------------> GET /callback
  |                            - state must exist, be unused and unexpired (row is consumed)
  |                            - state must belong to *this* provider
  |                            - code + app secret -> access token, over the back channel
  |                            - /debug_token: is it valid, and was it minted for our app id?
  |                            - /me?fields=id,name,first_name,last_name,email
  |                            - identity = the app-scoped `id`, never the email address
  |                            - account decision, status gate, then a 2-minute
  |                              single-use exchange code
  |<-- 302 /auth/facebook/callback?code=<exchange code>&next=…
  |--------------------------> POST /api/auth/facebook/exchange {code}
  |<-- {token, user, rememberMe, expiresAt, pendingApproval}   <- the normal session token
```

Two differences from Google, both deliberate:

- **No PKCE.** Facebook's dialog does not accept a code challenge, so there is nothing to send. What
  protects the hand-off is the `state` (single use, ten minutes, hashed at rest) plus the app secret in
  the back-channel exchange - the code alone, which is what travels through the browser, is worthless
  to anyone else.
- **No ID token, and no `email_verified` claim.** The token is inspected at `/debug_token`, which
  proves it is valid *and* that it was issued to this app id; `/me` then returns the profile. Facebook
  only returns an `email` when the person has a confirmed address and granted the `email` permission,
  so it is recorded as provider-confirmed. If no address comes back, the sign-in is refused (`OAUTH_NO_EMAIL`) rather
  than creating an account nobody can be contacted at.

Why the extra hop after either provider: a session token must never appear in a URL (server logs,
browser history, the `Referer` header). The one-time code is what travels through the address bar; it
dies after two minutes and after one use.

## 2. Rules the API enforces

| Situation                                                                 | Result                                                                                                                        |
|---------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| New Google account, verified email                                        | A `family-user` account is created - no password, `email_verified` true, `profile_completed` false - and the person signs in. |
| Google account already linked to an account                               | That account signs in.                                                                                                        |
| Google account not linked, but the **email matches an existing account**  | **No sign-in.** `OAUTH_ACCOUNT_LINK_REQUIRED`; the person signs in with their own password once and links Google from there.  |
| Google account linked, but the account is suspended / rejected / inactive | `ACCOUNT_SUSPENDED` (or the matching code). No session, no cookie, nothing cached.                                            |
| Google account linked to a **pending** Temple Admin                       | Signed in, `pendingApproval: true`; every restricted operation still answers `403 ACCOUNT_PENDING_APPROVAL`.                  |
| Email not verified by Google                                              | `EMAIL_NOT_VERIFIED`.                                                                                                         |
| Consent window closed / `error=access_denied` from Google                 | `OAUTH_CANCELLED`; the visitor stays signed out.                                                                              |
| `state` unknown, replayed or older than 10 minutes                        | `OAUTH_STATE_INVALID`; no token request is made.                                                                              |
| ID token expired / wrong signature / wrong audience / nonce mismatch      | `OAUTH_TOKEN_INVALID` / `OAUTH_NONCE_MISMATCH`.                                                                               |
| Linking a Google or Facebook account that belongs to somebody else        | `OAUTH_ACCOUNT_ALREADY_LINKED`.                                                                                               |
| Facebook returns no email (permission declined, or unconfirmed address)   | `OAUTH_NO_EMAIL`; no account is created.                                                                                      |
| A Facebook token minted for a different app id                            | `OAUTH_INVALID_TOKEN`.                                                                                                        |
| A Google `state` presented to the Facebook callback, or the reverse       | `OAUTH_STATE_INVALID`; the attempt is consumed and nothing else happens.                                                      |
| Link attempt without a signed-in session                                  | `OAUTH_LINK_REQUIRED`.                                                                                                        |

A failed or cancelled attempt has no side effect on the account: the state row is consumed, no
session is created, and no profile field is written.

Two deliberate omissions:

- **A provider's token is not the application's session.** It is verified and then discarded; the
  application issues its own JWT through the same code path as the password form.
- **Nothing the browser says is trusted.** Google's profile is read only out of the signed ID token, and
  Facebook's only from `/me` using a token this server obtained itself. The frontend never posts a name
  or an email as proof of anything.

## 3. Account linking

- [x] A link is made only against the provider's stable id - Google's `sub`, Facebook's app-scoped
  `id` - and only after the provider has confirmed the identity.
- [x] An email match alone never links (that would be silent takeover). The person has to sign in
  with their own password first: `/auth/google/start?mode=link` requires a session.
- [x] An unverified provider email can never be linked.
- [x] One provider account can be linked to one account only (unique on provider + id).
- [x] An account may hold one Google link *and* one Facebook link; each is proved separately.
- [x] Unlinking is refused while the account has no password, because that would leave no way in
  (`409 OAUTH_ONLY_LOGIN_METHOD`).
- [x] The stored `providerEmail` is a record of the address at link time. It is **not** copied into
  `users.email`, and an address changed at Google does not rewrite the account. The account email
  stays the temple office's record of truth.

## 4. Profile completion

After the first Google sign-in the account is deliberately thin: a name and a verified email address.
Everything else is asked on `/auth/complete-profile` and stored **against the account**:

| Method | Path                           | Notes                                                                                      |
|--------|--------------------------------|--------------------------------------------------------------------------------------------|
| `GET`  | `/api/auth/profile-completion` | Returns the saved draft, what is still missing, and the provider name / email (read-only). |
| `PUT`  | `/api/auth/profile-completion` | Validates and saves; returns the same shape. Sending a different email is refused.         |

- Name and email come from the provider and are rendered read-only. There is no field to change them
  and no endpoint accepts a different value.
- `role` may only be a role the person is allowed to choose. `super-admin` (and any other privileged
  role) is rejected: privileged accounts are never created through Google.
- A Temple Admin who applies through Google stays `pending` until Quick Solutions approves the
  account, exactly as an applicant who used the form.
- Nothing is kept in `localStorage`; the draft travels with the account to another device.
- Skipping is allowed. The screens that need the details call `RequireCompleteProfile` and send the
  person back here first.

## 5. Database

`db/oauth.sql` (applied by `npm run seed`, every statement `IF NOT EXISTS`):

| Object                        | Purpose                                                                                                                                                                          |
|-------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `public.oauth_accounts`       | one row per linked provider account: `provider` (`google` \| `facebook`), `providerAccountId` (`sub` / app-scoped `id`), `providerEmail`, `providerEmailVerified`, `lastLoginAt` |
| `public.oauth_states`         | pending authorisations: state hash, **`provider`**, nonce, PKCE verifier (null for Facebook), mode, `userId` (link mode), `returnTo`, `remember`, 10-minute expiry               |
| `public.oauth_exchange_codes` | 2-minute single-use codes that turn a redirect into a session                                                                                                                    |
| `public.users` columns        | `profile_completed`, `profile_completed_at`                                                                                                                                      |

The file is idempotent, and it upgrades a database that ran the Google-only version: the check
constraint on `oauth_accounts.provider` is dropped and re-added with both providers, `oauth_states`
gains its `provider` column (existing attempts default to `google`), and `codeVerifier` becomes
nullable for the provider that has no PKCE. `npm run seed` applies it.

`password_hash` became nullable: an account created through Google has no password until one is set.
`/auth/google/link` (DELETE) therefore refuses to unlink the only way in, answering
`409 OAUTH_ONLY_LOGIN_METHOD`; the same refusal appears when changing a password that does not exist
(`409 PASSWORD_NOT_SET`).

## 6. Configuration

```dotenv
# backend/.env - never in the frontend, never in git
GOOGLE_AUTH_ENABLED=true
GOOGLE_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-xxxxxxxx
GOOGLE_REDIRECT_URI=https://api.example.com/api/auth/google/callback

FACEBOOK_AUTH_ENABLED=true
FACEBOOK_APP_ID=1234567890
FACEBOOK_APP_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
FACEBOOK_REDIRECT_URI=https://api.example.com/api/auth/facebook/callback
FACEBOOK_GRAPH_VERSION=v27.0

# Attempts per 15 minutes per IP, shared by both providers (start, callback, exchange).
OAUTH_RATE_LIMIT_MAX=30
```

Each provider is enabled only when *its* flag is `true` **and** all three of *its* credential values are
non-empty. The client secret and the app secret are used once each, server-side, in their token
requests; neither ever reaches the browser. `FACEBOOK_GRAPH_VERSION` is optional and defaults to
`v27.0` - Meta retires a Graph version roughly two years after the next one ships, so it is worth
revisiting once a year.

### In the Google Cloud console

1. **APIs & Services → OAuth consent screen**: choose *External*, add the app name, support email and
   the two links to the privacy policy and terms of use (`/privacy`, `/terms`).
2. Scopes: `openid`, `email`, `profile` only - nothing else is requested.
3. **Credentials → Create credentials → OAuth client ID → Web application**:
    - *Authorised JavaScript origins*: `https://temple-app.vercel.app`, `http://localhost:5173`
    - *Authorised redirect URIs*: `https://<api-host>/api/auth/google/callback` and
      `http://localhost:5000/api/auth/google/callback`
4. While the consent screen is in *Testing*, add the Google addresses that may try it under *Test users*.
5. Copy the client ID and secret into the API environment, redeploy, then check
   `GET /api/auth/google/status`.

### In the Meta / Facebook developer console

1. **developers.facebook.com → My Apps → Create app**. Choose the **Consumer** use case (or "Authenticate
   and request data from users with Facebook Login").
2. Add the **Facebook Login** product → *Settings*:
    - *Client OAuth Login* and *Web OAuth Login*: on.
    - *Valid OAuth Redirect URIs*: `https://<api-host>/api/auth/facebook/callback` and
      `http://localhost:5000/api/auth/facebook/callback`. **Exact match**, including the scheme and the
      absence of a trailing slash.
3. *Settings → Basic*: add the frontend origin under **App Domains** and set the **Privacy Policy URL**
   (`/privacy`) and **Terms of Service URL** (`/terms`). The app must be in **Live** mode for anybody
   outside its test roles to use it; until then add testers under *App Roles*.
4. Request the **`email`** permission (App Review → Permissions and features). Without it, Facebook
   returns no address and every sign-in is refused with `OAUTH_NO_EMAIL` - which is the honest answer,
   because an account here is keyed on an email address.
5. Copy the **App ID** and **App Secret** (*Settings → Basic*) into the API environment, redeploy, then
   check `GET /api/auth/facebook/status`.

There is no PKCE setting to configure: Facebook's dialog does not support it.

### HTTPS

Both providers only redirect to `https` origins in production (Facebook refuses `http` except on
localhost), and a session over plain HTTP can be read by anyone on the network. Keep the API and the frontend on HTTPS
(Vercel does this by default) and send
`Secure; HttpOnly; SameSite` cookies - already the default for the session cookie in this codebase.
Localhost is the single exception, for development.

## 7. Turning it on safely

1. Merge with both flags `false` (the defaults). Deploy, run `npm run seed`: the tables and columns
   appear, and nothing else changes.
2. Add one provider's credentials - whichever you have. Redeploy.
3. `curl https://<api-host>/api/auth/social/providers` → that provider `enabled: true`, the other
   `false`. Then `.../api/auth/<provider>/status` for the detail.
4. Sign in with a personal Google account that is **not** a temple account: expect the profile
   completion screen, then a working devotee session.
5. Sign in with an address that already has a temple account: expect *"sign in with your password to
   connect Google"*, no session, and no change to the account.
6. Close the Google window mid-way: expect the sign-in screen with *"you are signed out"*, and no new
   session.
7. Only then move `GOOGLE_AUTH_ENABLED` to `true` for everybody.

Rolling back one provider: set its flag to `false` and redeploy. The other keeps working, its buttons
disappear, and its endpoints answer `503`. Accounts created through it can still sign in only if they
set a password first - so tell those users (or leave password reset available, which it is); an account
whose only way in is a provider you switched off cannot sign in until it sets a password, which the
forgot-password link does because the address is already confirmed.

## 8. Verifying it locally

There is no separate unit suite for the provider code; the checks below are the way to verify it,
and they do not need a real Google or Facebook account until the last step (the consent screen).

```bash
# 1. which providers this deployment has - the buttons are drawn from this
curl -s localhost:5000/api/auth/social/providers
# {"success":true,"providers":[{"key":"google","label":"Google","enabled":true,…},
#                              {"key":"facebook","label":"Facebook","enabled":false,…}]}

# 2. one provider in detail; enabled:false and no redirectUri when its secrets are missing
curl -s localhost:5000/api/auth/facebook/status

# 3. a provider that is switched off refuses to start, and says why
curl -s localhost:5000/api/auth/facebook/start
# {"success":false,"message":"Facebook sign-in is not switched on for this deployment yet.","code":"OAUTH_DISABLED"}

# 4. Google's URL carries state + nonce + PKCE, never the client secret
curl -s 'localhost:5000/api/auth/google/start?remember=1&returnTo=/dashboard' | head -c 300

# 5. Facebook's URL carries state only - no challenge, and no app secret
curl -s 'localhost:5000/api/auth/facebook/start' | head -c 300

# 6. a wrong state is refused before any token request
curl -si 'localhost:5000/api/auth/google/callback?code=x&state=nonsense' | grep -i location
# Location: http://localhost:5173/auth/google/callback?error=OAUTH_STATE_INVALID

# 7. a state cannot cross providers: a Google state on the Facebook callback is refused
curl -si 'localhost:5000/api/auth/facebook/callback?code=x&state=<google state>' | grep -i location
# Location: http://localhost:5173/auth/facebook/callback?error=OAUTH_STATE_INVALID

# 8. cancelling consent leaves the visitor signed out
curl -si 'localhost:5000/api/auth/facebook/callback?error=access_denied&state=<state>' | grep -i location
# Location: http://localhost:5173/auth/facebook/callback?error=OAUTH_CANCELLED

# 9. an exchange code is single use
curl -s -X POST localhost:5000/api/auth/facebook/exchange -H 'content-type: application/json' -d '{"code":"…"}'
```

The frontend maps every `error` code to its own sentence (English and Sinhala) in
`src/i18n/locales.ts`, so an unexpected code never shows a raw string to a visitor.

## 9. Where the code lives

| File                                               | Role                                                                                                                                                                     |
|----------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/services/socialProviders.ts`                  | the registry: which providers exist, which are enabled, and `completeHandoff` (the only provider-specific branch in the flow)                                            |
| `src/services/oauthCore.ts`                        | the shared half: error type, `state` helpers, lifetimes, flag reading                                                                                                    |
| `src/services/googleOAuth.ts`                      | Google: config + flag, authorisation URL, token request, ID-token verification (JWKS cached)                                                                             |
| `src/services/facebookOAuth.ts`                    | Facebook: config + flag, dialog URL, code exchange, `/debug_token` inspection, `/me` + profile parsing                                                                   |
| `src/utils/oauthRules.ts`                          | state / nonce / PKCE helpers, the account decision, provider error mapping                                                                                               |
| `src/utils/profileCompletion.ts`                   | which fields each role must supply, validation, provider-locked fields                                                                                                   |
| `src/models/OAuthAccount.ts`                       | `oauth_accounts`, `oauth_states`, exchange codes                                                                                                                         |
| `src/controllers/socialAuth.ts`                    | `providers`, `status`, `start`, `callback`, `exchange`, `linkStatus`, `unlink`, `readProfileCompletion`, `saveProfileCompletion` - all keyed by the provider in the path |
| `src/middleware/auth.ts`                           | the pending-approval gate, now also waiving `/auth/profile-completion`                                                                                                   |
| `frontend/src/pages/auth/auth.social.tsx`          | launcher screen ("Taking you to Google/Facebook"), one component for both                                                                                                |
| `frontend/src/pages/auth/auth.social-callback.tsx` | finishes the hand-off, maps error codes, routes the person onwards                                                                                                       |
| `frontend/src/data/profileCompletion.ts`           | server-backed completion store (no `localStorage`)                                                                                                                       |
# Current database support

Provider sign-in is disabled until the existing `public` schema has OAuth account, state, and
exchange-code storage that references `public.users`. This application does not create those tables
or fall back to another schema. The controllers answer with `OAUTH_STORAGE_UNAVAILABLE`.
