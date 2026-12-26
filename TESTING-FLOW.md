# Manual testing flow

A click-by-click walkthrough of registration, sign-in, email verification, password reset and the
temple register, starting from a clean database. Every step says what you should see, so a failure points at the step it
happened in.

Two terminals: **A** for the backend, **B** for the frontend. All paths are relative to
`Temple-Management-System\`.

---

## 0. Before you start

- PostgreSQL is running and `backend\.env` has `DATABASE_URL` pointing at it.
- `backend\.env` should contain (these are what the flow below assumes):

  ```ini
  PORT=5000
  NODE_ENV=development
  FRONTEND_URL=http://localhost:5173
  CORS_ORIGIN=http://localhost:5173
  EXPOSE_VERIFICATION_LINK=true
  ```

  `EXPOSE_VERIFICATION_LINK=true` is what makes the API echo the confirmation link in the
  registration response, so the email step can be finished without a mailbox. Without SMTP
  settings the email is not sent at all (`sent: false`) and the link is the only way through.

- `npm install` has been run once in both `backend\` and `frontend\`.

---

## 1. Reset the database

**Terminal A**

```bat
cd backend
npm run reset
```

Expected output:

```text
Dropping email_verification_tokens, users, temples ...
Applying db/schema.sql ...
Done. temples: 15, users: 1
Super Administrator: superadmin@quicksolution.lk (password from SUPER_ADMIN_PASSWORD in backend/.env)
```

- `temples: 15` - the 15 registration temples the sign-up form offers.
- `users: 1` - only the Super Administrator.
- `reset` drops every table in `public` and re-creates them, so the temple records, families and
  communications start empty too. That is why it is the "start again from zero" step - run it on a
  test database, never on one holding real records.

If the counts look different, somebody has registered since; re-run `npm run reset` and it is clean
again.

---

## 2. Optional - temple records for the temple-admin dashboards

Only needed if you want `/temple-records` to have data behind it. Once per database:

```bat
psql "%DATABASE_URL%" -f db\schema.sql
psql "%DATABASE_URL%" -f db\temple-records.sql
npm run seed:temples
```

(or run the two `.sql` files in pgAdmin, then `npm run seed:temples`.)

Expected: `Done. 5 temple records:` - 1 Pending approval, 2 Active, 1 Changes requested,
1 Deletion requested. Both Temple Admin accounts are registered as owners of all five, so
`GET /api/temple-records/mine` returns all five.

---

## 3. Create the demo sign-in accounts

**Terminal A**

```bat
npm run seed:demo
```

Expected:

```text
family@temple.lk         family-user
templeadmin@temple.lk    temple-admin
templeadmin02@temple.lk  temple-admin
coadmin@temple.lk        committee-member
committee@temple.lk      committee-member
monk@temple.lk           committee-member

Done. 6 demo accounts are verified and active on Sri Sambodhi Maha Viharaya.
```

All six are already `email_verified = true` and `status = 'active'`, so they skip step 10 entirely -
they exist to test sign-in, not registration.

---

## 4. Start the API

**Terminal A**

```bat
npm run dev
```

Expected: `Server running at http://localhost:5000`.

Check it in a browser: <http://localhost:5000/api/health> → `Backend and PostgreSQL are connected`.

---

## 5. Start the frontend

**Terminal B**

```bat
cd frontend
npm run dev
```

Expected: `Local: http://localhost:5173/`.

Now prove the proxy is working - open <http://localhost:5173/api/health>. It must print the same
`Backend and PostgreSQL are connected` JSON. If it 404s or hangs, `vite.config.ts` is not proxying or
the API is not running; the app will show "Cannot reach the server" on sign-in.

---

## 6. Test A - sign in as each role

Open <http://localhost:5173/auth/login>. Passwords are in [login-credentials.md](login-credentials.md).

| Email                         | Password         | Should land on           |
|-------------------------------|------------------|--------------------------|
| `family@temple.lk`            | `family@2026`    | `/dashboard`             |
| `templeadmin@temple.lk`       | `temple@2026`    | `/dashboard`             |
| `templeadmin02@temple.lk`     | `temple@2026`    | `/dashboard`             |
| `coadmin@temple.lk`           | `coadmin@2026`   | `/co-admin/dashboard`    |
| `committee@temple.lk`         | `committee@2026` | `/co-admin/dashboard`    |
| `monk@temple.lk`              | `monk@2026`      | `/co-admin/dashboard`    |
| `superadmin@quicksolution.lk` | `super@2026`     | `/super-admin/dashboard` |

For each one, also check the top bar: the name comes from the database (`Nimal Perera`,
`Kamburugamuwa Dhammika Thero`…), the temple reads **Sri Sambodhi Maha Viharaya**, and the side menu only shows
that role's rows.

DevTools → Application → Local Storage (with **Remember me** ticked) or Session Storage (unticked)
should hold two keys after signing in:

```text
tms.session.user    {"id":"…","identifier":"family@temple.lk","role":"family","roleLabel":"Family Member",…}
tms.session.token   eyJhbGciOiJIUzI1Ni…
```

There is no password in either. Sign out and both are gone.

---

## 7. Test B - sign-in failures

| Do this                                                                                             | Expected                                                                                                                                                       |
|-----------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Correct email, wrong password                                                                       | Red banner: **Email or password is incorrect.**                                                                                                                |
| An email that was never registered                                                                  | The same banner, word for word (the API will not say which emails exist)                                                                                       |
| Email box contains only `family` (no `@`)                                                           | The same banner - the pre-`@` shortcut is gone                                                                                                                 |
| Sign in an account that has not confirmed its address (make one in step 8, then try before step 10) | **Confirm your email address before signing in.** plus a **Send a new confirmation link** button                                                               |
| Click that button                                                                                   | A line under it: *If that address has an unconfirmed account, a new link is on its way. Check your inbox in a minute.* - the same wording whatever the address |
| Suspend an account, then sign in (SQL below)                                                        | **This account is suspended. Contact Quick Solutions (PVT) Ltd.**                                                                                              |

```sql
-- suspend / restore, e.g. for coadmin@temple.lk
UPDATE public.users
SET status = 'suspended'
WHERE email = 'coadmin@temple.lk';
UPDATE public.users
SET status = 'active'
WHERE email = 'coadmin@temple.lk';
```

Note: sign-in is rate limited to **10 attempts per 15 minutes** per IP. If you trip it the banner
says *Too many sign-in attempts. Please wait 15 minutes and try again.* Restarting the API clears the
counter; so does `LOGIN_RATE_LIMIT_MAX` in `backend\.env`.

---

## 8. Test C - register the three account types

Each form keeps what you typed while you switch between them (the role is part of the URL).

### 8.1 Temple administrator - <http://localhost:5173/register/admin>

No temple fields: a temple administrator registers the temple. Fill first/last name, email, phone, **Designation**
(`Chief Incumbent Monk` here), password and confirm, tick the terms box, **Register**.

Password must be 8-64 characters with an upper case, a lower case, a number, a symbol and no spaces

- e.g. `Temple@2026`.

Expected: the card is replaced by **Check your inbox**, showing the address you typed, "The link
stays open for 24 hours", and - because SMTP is not configured here - the amber line *The account was
saved, but the confirmation email could not be sent…*. There is no shortcut on the page - the address
is only ever confirmed from the emailed link (step 10.1 shows how to get that link without a mailbox).

### 8.2 Committee member - <http://localhost:5173/register/committeemember>

Type **Temple code** `SMB-VIH-0042` → the name `Sri Sambodhi Maha Viharaya`, the district and the
village fill themselves in. Pick **Committee** `Dayaka Sabhawa`, **Designation** `Secretary`.
Register.

### 8.3 Family user - <http://localhost:5173/register/familyuser>

Needs the extra fields: NIC (`199012345678`), address, village, district, postal code (`11850`).
Register.

Use a different email for each (`smoke.admin@example.com`, `smoke.committee@example.com`,
`smoke.family@example.com`), or they will collide with the duplicate check in step 9.

---

## 9. Test D - what the forms must refuse

Submit an empty form first: every required field shows a message at once, the terms line reads *Please accept the terms
and the privacy policy.*, and nothing is sent.

| Do this                                                        | Expected (under the field, or as a banner)                                                 |
|----------------------------------------------------------------|--------------------------------------------------------------------------------------------|
| Email that already exists (`family@temple.lk`)                 | **This email is already registered.**                                                      |
| NIC that already exists (`198512304567`, the demo family user) | **This NIC is already registered.**                                                        |
| Temple code `ZZZ-000-0000`                                     | **Temple code not found. Check the code or pick a temple from GET /api/temples.**          |
| Password `temple2026`                                          | It must contain an upper case letter / a symbol (the rules list updates as you type)       |
| Confirm password that differs                                  | **Passwords do not match.**                                                                |
| Terms unticked                                                 | Nothing submits; *Please accept the terms and the privacy policy.* sits under the checkbox |

The server is the authority: it returns all bad fields in one answer and the form highlights them
together. Registration is limited to 30 attempts per 15 minutes.

---

## 10. Test E - email verification (one URL)

The email link is always `http://localhost:5173/auth/verify-email?token=…` - one address, no
`/success`, `/expired` or `/invalid` pages. The outcome is rendered on that page.

### 10.1 Without SMTP (the default here)

The page offers no shortcut: the address is confirmed from the emailed link and nowhere else. To get
that link without a mailbox, read it from the register response - the API echoes it because
`EXPOSE_VERIFICATION_LINK=true`.

1. Open DevTools → **Network**, then register an account (step 8).
2. Click the `register` request → **Response**. The JSON ends with
   `"emailVerification": { … "verifyUrl": "http://localhost:5173/auth/verify-email?token=…" }`.
3. Copy that `verifyUrl` into the address bar (it is the single verification URL, step 10).
4. Expected: the page spends the token and shows **Your email is confirmed** with **Continue to sign in**.
5. Press **F5**. The API answers `ALREADY_VERIFIED` and the same page reads **Already confirmed**
    - *This link had been used before - there is nothing more to do.*
6. Click **Continue to sign in**, sign in with the account you just made.

Prefer Postman? Section 5 of [POSTMAN.md](POSTMAN.md) sends the same call and returns the same
`verifyUrl`.

### 10.2 With SMTP

Put `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` in `backend\.env`, restart the API, register
again. The panel no longer shows the amber "could not be sent" line; open the real email and click
the button. Everything else is identical.

Check what the server thinks it did: <http://localhost:5000/api/auth/mail-status>.

### 10.3 A tampered token

Take a working link and change the last characters of `token=` in the address bar, then load it.
Expected: **This link did not open** + the resend form.
Type the account's email, press **Send a new link** → *A fresh link is on its way to
`sm……@example.com`. It stays open for 24 hours.* (the address is masked) and the button counts down
from 30.

### 10.4 No token at all

Open <http://localhost:5173/auth/verify-email> (no query string).
Expected: **This link is incomplete** + the resend form.

### 10.5 An expired link

Register an account, copy the `verifyUrl` from the `register` response (step 10.1), then back-date
its token:

```sql
UPDATE public.email_verification_tokens
SET expires_at = now() - interval '2 hours'
WHERE user_id = (SELECT id FROM public.users WHERE email = 'smoke.admin@example.com');
```

Open the link again. Expected: **This link has lapsed** + the resend form; **Send a new link** gets a
fresh 24-hour token (resend is limited to 10 per 15 minutes).

### 10.6 The server is down

Stop the API (Ctrl+C in terminal A) and refresh a verification link.
Expected: **The link was not checked** with a **Try again** button - the page does not claim the link
is bad when nothing was checked. Start the API, press **Try again**, the confirmation completes.

---

## 11. Test F - the session

| Do this                                                            | Expected                                                              |
|--------------------------------------------------------------------|-----------------------------------------------------------------------|
| Sign in **with** *Remember me*, close the tab, reopen `/dashboard` | Still signed in (localStorage)                                        |
| Sign in **without** it, close the tab, reopen `/dashboard`         | Back at `/auth/login` (sessionStorage died with the tab)              |
| With *Remember me* ticked, sign in again without ticking it        | The remembered copy is cleared; only sessionStorage holds the session |
| Sign out from the top bar                                          | `/auth/login`; both storage keys removed                              |
| Open `/dashboard` while signed out                                 | Redirected to `/auth/login`                                           |
| Sign in as `family@temple.lk`, then open `/super-admin/dashboard`  | Access-denied screen - the guard checks the role from the session     |

---

## 12. Test G - forgot and reset password

Two screens and one emailed link, with no sign-in in between. The link is always
`http://localhost:5173/auth/reset-password?token=…` - a single address, token in the query string.

The page checks the link the moment it opens (`GET /api/auth/reset-password/validate`), so a link
that has been used, has lapsed or was never real shows its panel **before** anything is typed - and
because that check only reads, opening the same email twice never costs the link.

### 12.1 Ask for a link (no SMTP)

1. Open <http://localhost:5173/auth/login> and press **Forgot password?** under the password field.
2. The screen reads **Forgot Password?** / *Enter the email you registered with and we will send a
   reset link.* Type `monk@temple.lk` and press **Send reset link**.
3. Expected: the panel is replaced by **Check your inbox**, *If an account matches
   mo***@temple.lk, a password reset link is on its way.* (the address is masked), then *The link can
   be used once and expires in **30** minutes. If it has not arrived in a few minutes, check the spam
   folder.* The 30 comes from the API, so it cannot drift from `PASSWORD_RESET_TTL_MINUTES`.
4. The panel offers **Send the link again** (counts down from 30 s), **Use a different address** and **Back to sign
   in**. Nothing on it confirms whether the account exists.
5. To get the link without a mailbox, read it from the response: DevTools -> **Network** ->
   `forgot-password` -> **Response** ->
   `"reset": { … "resetUrl": "http://localhost:5173/auth/reset-password?token=…" }`
   (present because `EXPOSE_VERIFICATION_LINK=true`). `"sent": false` means SMTP is not configured,
   and `reset.error` says why.

### 12.2 Set a new password

1. Paste that `resetUrl` into the address bar.
2. Expected: **Set a New Password** / *Choose a new password for your account.*, with **New Password**
   and **Confirm Password** (each with a show/hide eye), and the note *The link can be used once, and
   only the new password will sign you in.*
3. Type `kandy2026` in both fields and press **Update password**. Expected: the server's rule appears **under the first
   field** - *Password must contain both lowercase and uppercase letters. Password
   must contain at least one symbol (e.g. @, #, !).* - and nothing is saved.
4. Type `Kandy@2026` twice and press **Update password**. Expected: **Reset password** / *Your new
   password is active from now. Use it the next time you sign in.*, a green note *The link you used
   has been spent and cannot be used again.*, and one button: **Continue to sign in**.
5. Sign in with `monk@temple.lk` / `Kandy@2026` -> dashboard. `monk@2026` now fails with the ordinary *Email or password
   is incorrect.* line under the password field.

Restore the demo password afterwards: `npm run seed:demo`.

### 12.3 The link only works once (press it again after a reset)

Paste the same `resetUrl` into the address bar again, right after 12.2 succeeded. Expected: a brief *Checking this
link...*, then straight to **This link has already been used** - *A reset link works
once. This one was already used to set a password, so it cannot be used a second time.* - with the
note *If that was not you, ask for a new link and change the password straight away.* and one button, **Request a new
link**, which leads back to the request screen. No password field appears at all.

The API answers `400 TOKEN_USED` for that link, on the check and on a submit alike:

```
GET  /api/auth/reset-password/validate?token=…   -> 400 TOKEN_USED
POST /api/auth/reset-password                    -> 400 TOKEN_USED
```

To prove the reset in 12.2 really took, sign in with `Kandy@2026` (works) and then with `monk@2026`
(fails with the ordinary line under the password field).

### 12.4 An address with no account looks the same

Press **Forgot password?** again and type `nobody@example.com`. Expected: the same **Check your
inbox** panel and the same wording; only the response differs - no `"reset"` key, no email. Nothing
can be learned from it, which is the point.

### 12.5 A lapsed link

Ask for a link for `monk@temple.lk`, then back-date it:

```sql
UPDATE public.password_reset_tokens
SET expires_at = now() - interval '2 hours'
WHERE user_id = (SELECT id FROM public.users WHERE email = 'monk@temple.lk');
```

Open the link. Expected, without typing anything: **This link has expired** - *Reset links can be
used once and expire soon after they are sent - 30 minutes by default.* - the note *Open the link from
the most recent email, or request a new one and use it straight away.*, and **Request a new link**.
The API answered `410 TOKEN_EXPIRED`.

### 12.6 No token at all, and a tampered one

- Open <http://localhost:5173/auth/reset-password> with no query string -> **This link is not valid**
  straight away: there is nothing to submit.
- Change the last few characters of `token=` in a working link and load it -> the same panel, again
  before anything is typed (`400 TOKEN_INVALID`); a real link would have shown the form.

Either way the panel offers **Request a new link**, and nothing on the account has changed.

### 12.7 Asking again replaces the old link

Request a link, request a second one, then open the **first**. Expected: **This link is not valid**
as soon as it opens - issuing a link deletes the older ones, so the newest email is the only one that
works. The second link still opens the password form, which proves it was the first that was replaced.

---

## 13. Test H - the All Temples screen, the Add Temple form and the details page (API-backed)

The list page, the add/edit form and the temple details page read their rows from
`GET /api/temple-records` instead of the in-browser demo store. 13.1–13.5 are checked on
<http://localhost:5173/temple>; 13.6–13.8 cover the form and the details page.

**Before you start:** step 2 (`npm run seed:temples`) must have run, and both terminals must be up.
Re-run it after pulling this change: the script also applies the new `typeOther` column
(`ALTER TABLE … ADD COLUMN IF NOT EXISTS`), which the **Other** temple type needs.
The five seeded records - one per status, two Active - are what these numbers assume.

### 13.1 A Super Administrator sees the whole register

1. Sign in as `superadmin@quicksolution.lk` / `super@2026` and open <http://localhost:5173/temple>.
2. Expected: a skeleton for a moment, then **four** cards in name order - Sri Bodhiraja Len Viharaya,
   Sri Dharmarama Viharaya, Sri Sambodhi Maha Viharaya, Sri Vijayodaya Pirivena.
3. The header figures read **Temples 5**, **Active 2**, **Awaiting 2**; the chips read 5 / 2 / 1 / 1 / 1;
   the pager says *Showing 1-4 of 5* with pages **1** and **2**, and draws no more than five page buttons.
4. DevTools -> **Network**: the page asked `temple-records?limit=4` - one page, not the whole register.

### 13.2 A Temple Admin asks for their own temples

Sign in as `templeadmin@temple.lk` / `temple@2026`. Expected: the same five cards, but the request in
DevTools is now **`/api/temple-records/mine?limit=4`** with an `Authorization: Bearer …` header. (The
demo data gives both temple-admin accounts all five temples; an account that owns none gets the empty
panel instead.) A Co-Administrator or committee member sees the register read-only, as before.

### 13.3 Filter, search and page are answered by the server

| Do this                                         | Expected                                                                                                                                      |
|-------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------|
| Click the **Active** chip                       | Two cards; *Showing 1-2 of 2*; the chips keep their numbers (5 / 2 / 1 / 1 / 1), because the counts describe the search, not the selected tab |
| Type `kegalle` in the search box, wait a moment | One card, Sri Bodhiraja Len Viharaya; DevTools shows one request with `search=kegalle`, not one per keystroke                                 |
| Type `SMB-VIH` instead                          | Sri Sambodhi Maha Viharaya - the search covers the registration ID too                                                                        |
| Press the **x** in the search box               | Back to the full list                                                                                                                         |
| Go back to **All** and press page **2**         | One card, Sri Wijayarama Purana Viharaya; *Showing 5-5 of 5*                                                                                  |
| Search `zzz`                                    | The dashed **nothing matches** panel - not the "no temples yet" one, and no Add button                                                        |

### 13.4 A row button is a real write

1. On the **Pending approval** card, press **Remove** then **Remove** again to confirm (as
   `templeadmin@temple.lk`).
2. Expected: the button waits, the card disappears, a green line confirms, and the chips drop to 4.
   DevTools: `DELETE /api/temple-records/t-rec-2` -> `200`.
3. Restore it with `cd backend && npm run seed:temples`.
4. On an **Active** card press **Ask to delete**. Expected: the status pill turns *Deletion requested*, a red strip
   dates the request, the chips move by one, and DevTools shows
   `POST …/request-deletion`. Press **Keep it** -> back to Active (`POST …/cancel-deletion`).

A refusal (for example a second person changing the same temple first) arrives as a red banner above
the list and leaves the cards in place - the page does not empty itself.

### 13.5 The API is down

Stop terminal A, then press a chip or **Try again**. Expected: the red banner *Cannot reach the server.
Check that the API is running, then try again.* with a **Try again** button, and the page never claims
the register is empty. Start the API, press **Try again** -> the list returns.

### 13.6 Add a temple - the form writes to the database

Sign in as `templeadmin@temple.lk` / `temple@2026`, open <http://localhost:5173/temple> and press **Add temple**.

1. Press **Submit now** on the empty form. Expected: it scrolls to the form, the red line says how many
   fields need attention, and *Temple name*, *Temple type*, *Village*, *District*, *Phone* and *Chief incumbent* are
   marked - no request has been sent yet.
2. Fill: name **Sri Integration Viharaya**, type **Purana Viharaya**, chief incumbent **Ven. Test Thero**,
   village **Wattegama**, phone **081 234 5678**. Fill a second phone as `12` to see the server check,
   then correct it.
3. Pick district **Kandy**. Expected: **Province** switches to *Central* on its own, without a click.
   Change the district to **Galle** -> *Southern*; **Jaffna** -> *Northern*; **Ratnapura** ->
   *Sabaragamuwa*. The province list stays editable, with the note *Filled in from the district*.
4. Expected: the button reads **Saving...** while it waits, then the details page opens with *Temple sent. The office
   will check it and give the registration ID.* and the status **Pending
   approval**. DevTools: `POST /api/temple-records` -> `201`.
5. Back on **All Temples**, the new temple is in the list (DevTools: `…/mine?limit=4`) and every chip
   went up by one - re-search for it by name if the page is full.
6. Reload the details page: the values are still there - they are in PostgreSQL, not in the browser,
   and the details page shows the province the district filled in.

### 13.7 Edit a temple, and the server's own validation

1. On the details page of the temple you just made, press **Edit temple** (it opens
   `…/temple/new?mode=edit&id=…`). Expected: a brief *Loading this temple from the server...*, then the
   form filled from the record - nothing typed in by hand.
2. Change the village, the phone and a capacity row, then **Save**. Expected: `PATCH
   /api/temple-records/:id` -> `200`, *Temple details saved.* on the details page, and the new values
   shown there.
3. Re-open **Edit**, clear **Temple name**, and save. Expected: the field is marked with the server's
   own sentence (*Temple name is required.*) and the record is untouched. Put the name back.
4. Choose type **Other** and leave the new *Other type* box empty. Expected: *Describe the temple type
   when you choose Other.* beside it, and no request body is sent that could store half an answer. Type **Cave
   hermitage** and save -> the details page shows `Other - Cave hermitage`.
5. Try the same with an account that does not administer the temple (`coadmin@temple.lk` /
   `coadmin@2026`): the **Edit temple** button is not offered, and a hand-typed edit URL shows a red
   panel - *You can change only a temple you administer* - with a link back to the temple. The same
   panel explains a temple whose deletion request is still waiting.
6. Open the edit URL of a temple you just created by hand,
   `http://localhost:5173/temple/add?mode=edit&id=<id>`. Expected: the form opens and fills. (It used
   to bounce back to All Temples for any record that was not one of the five demo ones.)

### 13.8 Co-Administrators, and the details page buttons

1. Open **Edit** on your temple again, open the **Co-Administrators** section, appoint one (designation,
   name, email) and save. Expected after the save: the person is listed on the details page, and
   DevTools shows `POST …/:id/co-admins` -> `201` **after** the `PATCH`.
2. Press **Suspend**, then **Resume** on that person. Expected: the pill changes each time
   (`PATCH …/co-admins/:id { "status": … }`), and the page re-reads the record before painting.
3. Appoint the same email again. Expected: the API's own refusal appears on the details page as a
   warning (*… is already a Co-Administrator of this temple.*) and the temple itself is still saved.
4. Remove that person in the form and save. Expected: `DELETE …/co-admins/:id` -> `200` and the list is
   shorter.
5. On an **Active** temple press **Ask to delete** -> the red strip appears dated today; press **Keep
   it** -> back to Active. On a **Pending approval** temple press **Remove request** -> you land back on
   All Temples and the row is gone (`DELETE /api/temple-records/:id` -> `200`). Restore the seeded data
   with `cd backend && npm run seed:temples`.
6. Stop the API (terminal A) and press a details-page button. Expected: a red banner with the reason and
   the page left as it was - never a blank screen.

> The family-transfer card is the only temple surface still on the local demo store.

---

## 14. Regression - the API test suite

**Terminal A** (stop `npm run dev` first, or open a third terminal)

```bat
npm test
```

Expected: `# pass 36` / `# fail 0` across `test/temple-records.test.mjs`, `test/auth-login.test.mjs`
and `test/auth-password-reset.test.mjs` - the last one covers forgot/reset: the same answer for an
unknown address, the password rules, `TOKEN_USED` on a second attempt, the check endpoint reading a
link three times without spending it, and the new password signing in. `test/temple-records.test.mjs`
also checks the summary fields the list card draws (`reviewNote`, `deletionRequestedOn`), that the
status counts stay whole while one status is selected, and the `typeOther` rule behind the form's **Other** option (kept
and trimmed, cleared when a listed type is chosen, refused when it is missing). It needs
`EXPOSE_VERIFICATION_LINK=true` to read the token, and it **skips** - it does not fail - when the reset
mail limit has been used up (10 per 15 minutes; restart the API to clear it).

Heads-up: the suite writes real rows and leaves its test temples behind (`Sri Test Viharaya …`,
`Sri Login Test Viharaya …`), plus throw-away accounts (`reset.…@example.com`). The cleanup in
step 15 removes them.

---

## 14b. Test I - signing in with Google or Facebook

These sections need real credentials, so they only run when you have them. Put them in `backend/.env`
(see [backend/SOCIAL-SIGN-IN.md](backend/SOCIAL-SIGN-IN.md) for both consoles), switch that provider's
flag on, restart the API, then:

```bat
curl http://localhost:5000/api/auth/google/status
```

Expect `{"success":true,"enabled":true,...}`. With the flag off it answers `"enabled":false` and the
sign-in screen shows no Google button - that is **14b.0**:

| #      | Do this                                                                                   | Expect                                                                                                                        |
|--------|-------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| 14b.0  | Both flags off, open `/login`                                                             | No provider buttons at all; `/auth/google/start` and `/auth/facebook/start` answer `503 OAUTH_DISABLED`                       |
| 14b.1  | Flag on, **Continue with Google**, use a Google address that has no account here          | Google's screen, then `/auth/complete-profile` asking for the rest; the name and email are shown but not editable             |
| 14b.2  | Fill the form, save                                                                       | Saved without a reload error, then the devotee home screen; `GET /api/auth/profile-completion` shows `completed: true`        |
| 14b.3  | Sign out, sign in with Google again                                                       | Straight to the home screen - no completion form a second time                                                                |
| 14b.4  | **Continue with Google**, then close the Google window                                    | Back on `/login` saying you are signed out; `localStorage` holds no token; nothing changed on the account                     |
| 14b.5  | Cancel at Google (*Cancel* / *Back*)                                                      | Same as 14b.4 - `OAUTH_CANCELLED` is explained in words, not as a code                                                        |
| 14b.6  | Tamper with the callback: open `/api/auth/google/callback?code=x&state=nonsense`          | Redirect to `/auth/google/callback?error=OAUTH_STATE_INVALID`; no session, and Google is never called                         |
| 14b.7  | Re-open the same callback URL a second time                                               | The state is spent - `OAUTH_STATE_INVALID` again                                                                              |
| 14b.8  | Use a Google account whose email is **unverified** (a Workspace/admin can arrange it)     | `EMAIL_NOT_VERIFIED`; no account is created, no session                                                                       |
| 14b.9  | Sign in with Google using an address that **already has a password account**              | `OAUTH_ACCOUNT_LINK_REQUIRED`: sent to `/login?link=google`, told to sign in with the password first                          |
| 14b.10 | At that screen, sign in with the password                                                 | Google consent appears again; afterwards *Settings* shows Google connected, and signing in with Google opens the same account |
| 14b.11 | Repeat 14b.9 with a **second** Google account                                             | Same refusal - one Google account per account, and no silent linking by email match                                           |
| 14b.12 | Link Google to an account that already has a different Google account                     | `OAUTH_ACCOUNT_ALREADY_LINKED`; the first link stays as it was                                                                |
| 14b.13 | Register a **Temple Admin** through Google (choose *Temple admin* on the completion form) | Signed in with the "waiting for approval" banner; `/api/temples/:id/announcements` answers `403 ACCOUNT_PENDING_APPROVAL`     |
| 14b.14 | Approve that account as the Super Administrator, then reload                              | The banner goes and the dashboard works - no new sign-in needed                                                               |
| 14b.15 | Set a Google-created account to `suspended` in the database, then try Google              | `ACCOUNT_SUSPENDED`; no session, and the browser is not signed in                                                             |
| 14b.16 | Same with `rejected` / `deactivated`                                                      | The matching refusal, again with no session                                                                                   |
| 14b.17 | *Settings* -> disconnect Google on an account with **no password**                        | Refused (`409 OAUTH_ONLY_LOGIN_METHOD`) - there would be no way back in                                                       |
| 14b.18 | Set a password first, then disconnect                                                     | Allowed; the Google button then treats the address as an existing account (14b.9)                                             |
| 14b.19 | View source of the built frontend (`frontend/dist`)                                       | No client secret or app secret, no demo password, no fictional provider profile: `grep -r "2026" dist/assets` finds nothing   |

### 14b-F. The same run for Facebook

Facebook has no ID token and no PKCE, so its hand-off is verified differently (an inspected access
token plus `/me`). The behaviour a visitor sees is the same:

| #       | Do this                                                                                             | Expect                                                                                                                                                                           |
|---------|-----------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 14bF.1  | Leave `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` empty, flag `true`                                  | `GET /api/auth/facebook/status` → `enabled: false`; no Facebook button on login, register or Settings; `/start` → `503 OAUTH_DISABLED`                                           |
| 14bF.2  | Fill them in, restart                                                                               | Status `enabled: true`; the button appears next to Google's; the URL goes to `facebook.com/<version>/dialog/oauth` with `scope=email,public_profile` and **no** `code_challenge` |
| 14bF.3  | Continue with Facebook, a Facebook account with no account here                                     | Consent screen, then `/auth/complete-profile`; name and email read-only, surname asked only if Facebook sent one word                                                            |
| 14bF.4  | Save, sign out, sign in with Facebook again                                                         | Straight to the home screen                                                                                                                                                      |
| 14bF.5  | Close the Facebook window mid-way                                                                   | Back on `/login` saying you are signed out; no token, nothing changed on the account                                                                                             |
| 14bF.6  | Decline the **email** permission on Facebook's screen                                               | `OAUTH_NO_EMAIL` in words; no account is created                                                                                                                                 |
| 14bF.7  | An address that already has a password account                                                      | `OAUTH_ACCOUNT_LINK_REQUIRED` → `/login?link=facebook`; after the password sign-in the Facebook consent appears again and the link is attached                                   |
| 14bF.8  | Connect Facebook where Google is already connected                                                  | Both show as connected in Settings; either one signs in to the same account                                                                                                      |
| 14bF.9  | Take a **Google** state from `/auth/google/start` and open `/api/auth/facebook/callback?state=<it>` | `OAUTH_STATE_INVALID` on the Facebook callback - a state cannot cross providers                                                                                                  |
| 14bF.10 | Disconnect Facebook on an account with no password                                                  | `409 OAUTH_ONLY_LOGIN_METHOD`, worded with "Facebook" in the sentence                                                                                                            |
| 14bF.11 | Turn `FACEBOOK_AUTH_ENABLED=false` and reload                                                       | The Facebook button and Settings row disappear; Google keeps working                                                                                                             |

No unit test files are kept for the provider code. Everything in the matrix above is checked by
hand; the requests worth repeating are listed in `backend/SOCIAL-SIGN-IN.md` section 8 (`/providers`,
`/:provider/start`, `/:provider/status`, and the profile-completion endpoints), and they need the API
running against a seeded database like every other check in this document.

---

## 15. Clean up

The accounts you made in step 8 are ordinary rows, so remove them by email:

```sql
-- the accounts you registered by hand
DELETE
FROM public.password_reset_tokens
WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE 'smoke.%@example.com');

DELETE
FROM public.email_verification_tokens
WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE 'smoke.%@example.com');

DELETE
FROM public.users
WHERE email LIKE 'smoke.%@example.com';

-- the throw-away accounts made by npm test (step 13)
DELETE
FROM public.password_reset_tokens
WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE 'reset.%@example.com');

DELETE
FROM public.email_verification_tokens
WHERE user_id IN (SELECT id FROM public.users WHERE email LIKE 'reset.%@example.com');

DELETE
FROM public.users
WHERE email LIKE 'reset.%@example.com';

-- the temple records left behind by npm test (step 14)
DELETE
FROM public."temple_co_admins"
WHERE "templeId" IN
      (SELECT id FROM public.temples WHERE name LIKE 'Sri Test Viharaya %' OR name LIKE 'Sri Login Test Viharaya %');
DELETE
FROM public."temple_committee"
WHERE "templeId" IN
      (SELECT id FROM public.temples WHERE name LIKE 'Sri Test Viharaya %' OR name LIKE 'Sri Login Test Viharaya %');
DELETE
FROM public."temple_capacity"
WHERE "templeId" IN
      (SELECT id FROM public.temples WHERE name LIKE 'Sri Test Viharaya %' OR name LIKE 'Sri Login Test Viharaya %');
DELETE
FROM public."temple_documents"
WHERE "templeId" IN
      (SELECT id FROM public.temples WHERE name LIKE 'Sri Test Viharaya %' OR name LIKE 'Sri Login Test Viharaya %');
DELETE
FROM public."temple_owners"
WHERE "templeId" IN
      (SELECT id FROM public.temples WHERE name LIKE 'Sri Test Viharaya %' OR name LIKE 'Sri Login Test Viharaya %');

DELETE
FROM public.temples
WHERE name LIKE 'Sri Test Viharaya %'
   OR name LIKE 'Sri Login Test Viharaya %';
```

After that `public.temples` is back to the seeded records and `public.users` holds only the
Super Administrator plus the six demo accounts.

…or start over with steps 1 and 3 (`npm run reset` + `npm run seed:demo`), which is the cleanest way
back to a known state for the registration side (`reset` does not touch `public.temples`).

---

## 16. If something goes wrong

| Symptom                                                 | Cause                                                                            | Fix                                                                                                                           |
|---------------------------------------------------------|----------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| Sign-in shows **Cannot reach the server**               | API not running, or wrong port                                                   | Start `npm run dev` in `backend`; check `/api/health`                                                                         |
| `/api/health` works on :5000 but not on :5173           | Proxy not applied                                                                | Restart `npm run dev` in `frontend` after editing `vite.config.ts`                                                            |
| Browser console shows a CORS error                      | `VITE_API_URL` is set to an absolute URL                                         | Remove it (the default `/api` goes through the proxy) or add the origin to `CORS_ORIGIN`                                      |
| **Too many sign-in attempts**                           | 10 attempts per 15 min                                                           | Restart the API or raise `LOGIN_RATE_LIMIT_MAX`                                                                               |
| Panel says the confirmation email could not be sent     | SMTP not configured                                                              | Copy `emailVerification.verifyUrl` from the `register` response (DevTools → Network, or POSTMAN.md step 5), or configure SMTP |
| The link reports expired straight away                  | `EMAIL_VERIFICATION_TTL_HOURS` is tiny, or the token was back-dated by step 10.5 | Resend a new link                                                                                                             |
| **A few reset emails were already sent**                | 10 reset mails per 15 min per IP                                                 | Wait, restart the API, or raise `RESET_RATE_LIMIT_MAX`                                                                        |
| The reset link says it has lapsed, but it is new        | `PASSWORD_RESET_TTL_MINUTES` is tiny, or the token was back-dated by step 12.5   | Ask for a new link                                                                                                            |
| The reset page says the link is incomplete              | Opened without `?token=`                                                         | Use the link from the email / step 12.1                                                                                       |
| **This link has already been used** and no form appears | The link was spent by an earlier reset (step 12.2)                               | That is the intended answer - ask for a new link                                                                              |
| The page sits on *Checking this link...*                | The check is slow, or the API is down                                            | If it never resolves, the API is not answering - check terminal A, then reload                                                |
| **All Temples** shows *Cannot reach the server*         | API not running, or not proxied                                                  | Start `npm run dev` in `backend`; `/api/health` on :5173 should answer                                                        |
| **All Temples** is empty but the database has temples   | Signed in as a Temple Admin who owns none of them (the page asks `/mine`)        | Sign in as the Super Administrator, or check `temple_owners` for that email                                                   |
| The chips read 0 while cards are shown                  | The status counts come from the API                                              | `GET /api/temple-records?limit=1` and compare its `counts` - they must add up to `counts.all`                                 |
| Add Temple says *This temple could not be saved*        | The API refused the write - the line under it (or the marked fields) says why    | Fix the marked field, or check terminal A for the request                                                                     |
| Edit mode says *This temple could not be loaded*        | The id is wrong, the record was dropped, or the account does not administer it   | Press **Try again**; otherwise open the temple from All Temples                                                               |
| Choosing **Other** as the temple type is refused        | `typeOther` is empty - the wording is required with Other                        | Type the wording in the *Other type* box, or pick a listed type                                                               |
| The **Other type** box never appears                    | `frontend/dist` is stale, or the browser cached the old bundle                   | Restart `npm run dev` in `frontend` and hard-reload the page                                                                  |
| New password refused                                    | Rules are 8+ characters, upper and lower case, a number and a symbol             | The message under the field says which rule broke                                                                             |
| Registration answers **Temple code not found**          | Code not in `public.temples`                                                     | Use one from `GET /api/temples` (e.g. `SMB-VIH-0042`)                                                                         |
| `/temple-records` is empty                              | Step 2 was skipped                                                               | Apply `db\schema.sql` + `db\temple-records.sql`, then `npm run seed:temples`                                                  |
# Current database limitation

The currently inspected public schema has no email-verification/reset tokens, OAuth storage, or
family address/village fields. Registration, verification, password reset, OAuth, profile completion,
village-based audiences, and Temple Admin review return explicit unavailable responses. This
walkthrough's older flows that depend on those features are not runnable against that database.
