# Login credentials

Demo accounts for the Temple Management System. Every account lands on its own dashboard, and the
side menu shows only the rows that role is allowed to open.

Sign in at **`/auth/login`**.

## Accounts

| Role                     | Email                         | Password         | Lands on                 |
|--------------------------|-------------------------------|------------------|--------------------------|
| Family / Community User  | `family@temple.lk`            | `family@2026`    | `/dashboard`             |
| Temple Admin             | `templeadmin@temple.lk`       | `temple@2026`    | `/dashboard`             |
| Temple Admin (second)    | `templeadmin02@temple.lk`     | `temple@2026`    | `/dashboard`             |
| Co-Administrator         | `coadmin@temple.lk`           | `coadmin@2026`   | `/co-admin/dashboard`    |
| Committee Representative | `committee@temple.lk`         | `committee@2026` | `/co-admin/dashboard`    |
| Religious Representative | `monk@temple.lk`              | `monk@2026`      | `/co-admin/dashboard`    |
| Super Administrator      | `superadmin@quicksolution.lk` | `super@2026`     | `/super-admin/dashboard` |

## Copy and paste

```
family@temple.lk        family@2026
templeadmin@temple.lk   temple@2026
templeadmin02@temple.lk temple@2026
coadmin@temple.lk       coadmin@2026
committee@temple.lk     committee@2026
monk@temple.lk          monk@2026
superadmin@quicksolution.lk   super@2026
```

## The same accounts in the backend

Every account in the table above is a real row in PostgreSQL. `npm run seed:demo` creates the six
role accounts on *Sri Sambodhi Maha Viharaya* with `email_verified = true` and `status = 'active'`,
and `npm run seed` (or `npm run seed:admin`) creates the Super Administrator. Sign-in is a normal
API call - the frontend posts to `/api/auth/login`:

```text
POST http://localhost:5000/api/auth/login
Content-Type: application/json

{ "email": "family@temple.lk", "password": "family@2026" }
```

The Super Administrator signs in the same way:

```text
POST http://localhost:5000/api/auth/login
Content-Type: application/json

{ "email": "superadmin@quicksolution.lk", "password": "super@2026" }
```

The JWT that comes back carries `role: "super-admin"`, which is what the approve and
request-changes endpoints check. Change the password with `SUPER_ADMIN_EMAIL` /
`SUPER_ADMIN_PASSWORD` in `backend/.env`, then run `npm run seed:admin` again. [POSTMAN.md](POSTMAN.md)
step 0b shows the same call in Postman.

## Notes

- The email is not case-sensitive. The API looks the account up by address, so the whole address is
  needed - `family` on its own is not a sign-in name any more.
- Passwords are exactly as shown, including the `@` and the year.
- The sign-in card does not list these accounts - this file is the single reference.
- Both Temple Admin accounts carry the same role, so they get the same permission matrix and control
  the same temples. `templeadmin02@temple.lk` is Ven. Kithalagama Sumana Thero, Assistant Incumbent
  of Sri Sambodhi Maha Viharaya.
- The accounts come from `backend/script/seed-demo-users.ts` (run `npm run seed:demo`). Changing a
  password there and re-running the script resets it; the frontend keeps no passwords at all.
- Sessions are remembered per browser: "Remember me" stores the user and the JWT in `localStorage`,
  otherwise `sessionStorage`. Sign out clears both and returns to `/auth/login`.
- An account that has registered but not confirmed its address cannot sign in - the API answers
  `403 EMAIL_NOT_VERIFIED` and the sign-in screen offers "Send a new confirmation link".