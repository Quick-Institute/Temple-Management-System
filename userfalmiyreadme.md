# Dayaka Families & Users Governance - Module Guide

A clear, beginner-friendly guide to the **Dayaka Families** and **Temple Users & Roles** modules. Use this document to
quickly understand what each screen does, how data flows between the UI, PostgreSQL, and Login Auth, and how to test
every feature locally.

---

## Quick Contents

1. [Big Picture (How Everything Works Together)](#1-big-picture-how-everything-works-together)
2. [Files & Routes in This Module](#2-files--routes-in-this-module)
3. [Dayaka Families Management (Step-by-Step)](#3-dayaka-families-management-step-by-step)
4. [Inter-Temple Transfer Workflow](#4-inter-temple-transfer-workflow)
5. [QR Self-Onboarding Workflow](#5-qr-self-onboarding-workflow)
6. [Users & Roles Management (Step-by-Step)](#6-users--roles-management-step-by-step)
7. [Multi-Temple Isolation & Auto Login Sync](#7-multi-temple-isolation--auto-login-sync)
8. [API Endpoints Cheat Sheet](#8-api-endpoints-cheat-sheet)
9. [Local Setup, Test Logins & Checks](#9-local-setup-test-logins--checks)

---

## 1. Big Picture (How Everything Works Together)

```mermaid
flowchart LR
    Admin["Temple Admin Signs In"] --> Scope["Resolves Exact DB Temple"]
    Scope --> Fam["Families Page (CRUD + Transfers)"]
    Scope --> Usr["Users & Roles Page (CRUD + Permissions)"]
    Fam -->|" Add / Edit / Status / Delete "| DB1["PostgreSQL: public.families"]
    Usr -->|" Add / Edit / Status / Delete "| DB2["PostgreSQL: public.users"]
    DB1 -->|" Same row, no copy "| Reg["public.users (Auth Login)"]
    DB2 -->|" Same row, no copy "| Reg
    Devotee["Devotee Scans Temple QR"] -->|" Public Form (No Admin Sidebar) "| DB1
    Devotee -->|" Redirects to /auth/login "| Reg
    Fam -->|" Transfer Out "| Trf["public.family_transfers (Pending)"]
    Trf -->|" Receiving Temple Accepts "| DB1
```

In short:

* Every temple only sees and edits **its own** families, officials, authorizing clergy officers, and incoming transfers.
* Every family (`with email + password`) and committee official added here is written to the one account table,
  `public.users`, so they can sign in right away - there is no second copy to keep in step.

---

## 2. Files & Routes in This Module

### Frontend (6 Pages + API + Bilingual EN/SI)

| Feature                              | Page / File                                            | Browser URL Routes                                  |
|:-------------------------------------|:-------------------------------------------------------|:----------------------------------------------------|
| **Families Ledger & Transfers**      | `frontend/src/pages/admin/families/FamiliesPage.tsx`   | `/families`, `/admin/families`                      |
| **Add Family & QR Self-Register**    | `frontend/src/pages/admin/families/AddFamilyPage.tsx`  | `/families/add`, `/admin/families/add`              |
| **Edit Family Details**              | `frontend/src/pages/admin/families/EditFamilyPage.tsx` | `/families/edit/:id`, `/admin/families/edit/:id`    |
| **Users & Roles Directory**          | `frontend/src/pages/admin/users/UsersRolesPage.tsx`    | `/users-roles`, `/users`, `/admin/users`            |
| **Add Committee Official**           | `frontend/src/pages/admin/users/AddUserPage.tsx`       | `/users/add`, `/add-user`, `/admin/users/add`       |
| **Edit Official & Permissions**      | `frontend/src/pages/admin/users/EditUserPage.tsx`      | `/users/edit/:id`, `/admin/users/edit/:id`          |
| **API Client & Temple Scope Helper** | `frontend/src/services/api.ts`                         | Shared HTTP client + `resolveScopedTempleForUser()` |
| **English / Sinhala Translations**   | `frontend/src/i18n/locales.ts`                         | Bilingual `families.*` & `users.*` text             |

### Backend (Routes, Controllers & DB Services)

| Responsibility                  | File Path                                      |
|:--------------------------------|:-----------------------------------------------|
| **Family API Routes**           | `backend/src/routes/family.routes.ts`          |
| **Family Controller**           | `backend/src/controllers/family.controller.ts` |
| **User API Routes**             | `backend/src/routes/user.routes.ts`            |
| **User Controller**             | `backend/src/controllers/user.controller.ts`   |
| **Temple & Login Sync Service** | `backend/src/services/temple.service.ts`       |

---

## 3. Dayaka Families Management (Step-by-Step)

### A. Families List (`FamiliesPage.tsx`)

* **Strict Temple Isolation:** Loads only the signed-in temple's households from PostgreSQL (`GET /api/families`). A new
  temple with `0` records shows an empty list cleanly (no other temple's demo records leak in).
* **Search & Filters:** Filter by name, Family Code (`FAM-XXXX`), phone, email, village/address, ward, or status
  (`Active`, `Transferred`, `Deactivated`).
* **View & Printable Documents:**
    * **Details Modal:** Full household head info, members, enrollment mode, and deactivation notes.
    * **Family ID Card:** Printable card with QR pass, DB Chief Incumbent signature, temple village, and current
      date/year seal.
    * **CSV Export & A4 Print Report:** Exports visible temple records to CSV and formats a clean A4 ledger printout
      (`Year / B.E.`).
* **Deactivate / Reactivate / Delete:**
    * Requires a deactivation reason, at least 5 characters of administrative notes, and authorization confirmation.
    * Shows real error toasts if any API call fails.

### B. Add Family (`AddFamilyPage.tsx`)

* **Sri Lankan Validation:** Validates SL NIC (10-char old & 12-char new format) and SL phone numbers (`07XXXXXXXX` /
  `+94...`).
* **Live Duplicate Shield:** While typing NIC, phone, or email, a 400ms debounced API check
  (`GET /api/families/check-duplicate`) checks all temples in PostgreSQL to warn against duplicate devotee accounts
  (also blocked server-side with HTTP `409`).
* **Household Members:** Add multiple dependents/family members in the same registration.

### C. Edit Family (`EditFamilyPage.tsx`)

* **`F5` Refresh Safe:** Refreshing the browser on `/families/edit/:id` shows a loading state and fetches live DB data
  (`GET /api/families/:id`) instead of falsely showing "Not Found".
* **Cross-Temple Guard:** Blocks editing a family record that belongs to a different temple.
* **Status & Deactivation Persistence:** Updates household details (`PUT /api/families/:id`) and saves status /
  deactivation reason & notes (`PATCH /api/families/:id/status`).

---

## 4. Inter-Temple Transfer Workflow

```mermaid
sequenceDiagram
    participant O as "Origin Temple Admin"
    participant DB as "PostgreSQL (families + family_transfers)"
    participant D as "Receiving Temple Admin"
    O ->> DB: "POST /api/families/:id/transfer (Pending)"
    Note over O, DB: "Generates CERT-TR-YYYY-XXXX & sets family Transferred"
    D ->> DB: "GET /api/families/incoming-transfers"
    D ->> DB: "POST .../incoming-transfers/:id/accept (or /reject)"
    Note over D, DB: "Moves family templeId to Receiving Temple & sets Active"
```

1. **Dispatch from Origin Temple:**
    * Select **Destination District** → **Receiving Temple Name** automatically filters active registered temples from
      PostgreSQL (`GET /api/temple-records?status=Active`), excluding the current temple.
    * **Authorizing Clergy Officer** dropdown dynamically lists only DB officials from the current temple
      (`chiefIncumbent` + active `public.users`).
    * Submitting calls `POST /api/families/:id/transfer`, sets status to `Transferred`, creates a `Pending` transfer
      record, and opens a printable **Clearance Certificate**.
2. **Accept or Return at Receiving Temple:**
    * Receiving temple sees pending arrivals in the **Incoming Transfers** badge & modal
      (`GET /api/families/incoming-transfers`).
    * **Accept & Enroll Modal:** Assign a `FAM-XXXX` ID, Parish Ward/Village, and Clergy Endorsement → calls
      `.../accept` to move the family into the receiving temple's ledger as `Active` (and updates their login temple!).
    * **Return / Decline:** Calls `.../reject` to cancel the transfer and restore `Active` status at the origin temple.

---

## 5. QR Self-Onboarding Workflow

Each temple has its own tamper-protected QR code and registration link
(`/families/add?templeCode=<CODE>&token=<SEC-TOKEN>&mode=qr_onboarding`).

1. **Generate & Share:** In `FamiliesPage`, the admin opens **QR Flyer Preview / Download** or clicks **Copy Link**.
   Each temple generates a unique link + cryptographic token from `buildSecureQrUrl(currentTempleCode)`.
2. **Public Access (`FamilyAddRoute`):** When a devotee scans the QR code (even without logging in),
   `verifyQrSecurityToken(templeCode, token)` unlocks `/families/add` publicly.
3. **Clean Public Layout (`isPublicQrView`):** When opened by a logged-out devotee via QR, the **Admin Sidebar and Admin
   Dashboard Header are hidden**, showing a clean public header with the temple name, EN/SI language switch, and a
   **Sign In** link.
4. **Temple Auto-Fill:** `resolveScopedTempleForUser()` looks up `templeCode` from the URL directly in PostgreSQL so the
   devotee automatically registers under that exact temple (e.g., Galle or Colombo).
5. **Post-Registration:** Saves the family (`Self-Service QR Registration`) + creates a verified `family-user` login
   account → redirects the devotee to **`/auth/login`**, where signing in takes them to their **Family Dashboard**
   (while the Admin sees them immediately in `FamiliesPage`).

---

## 6. Users & Roles Management (Step-by-Step)

* **Scoped Directory (`UsersRolesPage.tsx`):** Lists only officials belonging to the current temple (`GET /api/users`).
* **Permissions Modal:** Update delegated access (`permFamily`, `permDana`, `permNotices`) directly in PostgreSQL.
* **Official ID Card Modal:** Printable ID card using the temple's DB Chief Incumbent and dynamic issue date/seal year.
* **Permanent Monastic Protection:** Records marked `isPermanent` (Chief Incumbent) cannot be deactivated or deleted.
* **Add & Edit Official (`AddUserPage.tsx`, `EditUserPage.tsx`):** Full validation, password reset support, `F5` refresh
  loading from DB, cross-temple edit protection, and mandatory reason/notes on deactivation.

---

## 7. Multi-Temple Isolation & Auto Login Sync

### How Pages Know the Exact Signed-In Temple

* `resolveScopedTempleForUser()` in `frontend/src/services/api.ts` queries `/api/temple-records/mine` (or
  `/api/temple-records` for QR/non-owner roles) and overrides stale hardcoded seed fallbacks cleanly without modifying
  teammates' `templeStore.tsx`.

### How Added Families & Users Log In (`public.users`)

* The project's authentication controller (`backend/src/controllers/auth.ts`) signs users in via **`public.users`** -
  the same table the admin screens write to. One schema, one account table.
* `backend/src/services/temple.service.ts` therefore writes straight into the row that signs in (without touching
  `auth.ts` or existing `temple-admin` / `super-admin` accounts):
    * **Create Family** (with email + password) → inserted as `role = 'family-user'`, `email_verified = TRUE`,
      `status = 'active'`.
    * **Create Official** → inserted as `role = 'committee-member'`, `email_verified = TRUE`, `status = 'active'`.
    * **Update / Accept Transfer** → updates profile, password, and active temple details.
    * **Deactivate / Reactivate** → sets `status = 'suspended'` (login returns `403 ACCOUNT_SUSPENDED`) or `'active'`.
    * **Delete** → removes the login row.

---

## 8. API Endpoints Cheat Sheet

### Families (`/api/families`)

| Method   | Path                                     | Action                                                                                    |
|:---------|:-----------------------------------------|:------------------------------------------------------------------------------------------|
| `GET`    | `/check-duplicate`                       | Check NIC / phone / email across all temples (`FR-37`)                                    |
| `GET`    | `/temple-qr/:code`                       | Public temple metadata for QR onboarding                                                  |
| `GET`    | `/incoming-transfers`                    | List pending incoming transfers for receiving temple                                      |
| `POST`   | `/incoming-transfers/:transferId/accept` | Accept incoming transfer & enroll family                                                  |
| `POST`   | `/incoming-transfers/:transferId/reject` | Decline & return transfer to origin temple                                                |
| `GET`    | `/`                                      | List families (filtered by `templeCode`, `templeName`, `templeId`, `ward`, `status`, `q`) |
| `GET`    | `/:id`                                   | Get single family by UUID or `FAM-XXXX` code                                              |
| `POST`   | `/`                                      | Register new family + members + login sync                                                |
| `PUT`    | `/:id`                                   | Update family details & members                                                           |
| `PATCH`  | `/:id/status`                            | Activate / Deactivate family (with reason & notes)                                        |
| `POST`   | `/:id/transfer`                          | Dispatch inter-temple transfer                                                            |
| `DELETE` | `/:id`                                   | Delete family record & mirrored login                                                     |

### Users (`/api/users`)

| Method   | Path          | Action                                                                                          |
|:---------|:--------------|:------------------------------------------------------------------------------------------------|
| `GET`    | `/`           | List officials (filtered by `templeCode`, `templeName`, `templeId`, `committee`, `status`, `q`) |
| `GET`    | `/:id`        | Get single official by numeric `id`                                                             |
| `POST`   | `/`           | Create official + login sync                                                                    |
| `PUT`    | `/:id`        | Update official profile, permissions & optional password                                        |
| `PATCH`  | `/:id/status` | Activate / Deactivate official (with reason & notes)                                            |
| `DELETE` | `/:id`        | Delete non-permanent official & mirrored login                                                  |

---

## 9. Local Setup, Test Logins & Checks

### 1. Apply Database Schemas & Seeds

```bash
npm --prefix backend run seed
npm --prefix backend run seed:temples
npm --prefix backend run seed:demo
```

### 2. Start Backend & Frontend

```bash
npm --prefix backend run dev    # Runs on http://localhost:5000
npm --prefix frontend run dev   # Runs on http://localhost:5173
```

### 3. Ready-to-Test Multi-Temple Accounts (`temple_db`)

| Role / Temple                             | Email                         | Password           |
|:------------------------------------------|:------------------------------|:-------------------|
| **Galle Temple Admin** (`GAL-VIH-2026`)   | `admin.galle@temple.lk`       | `Galle@2026`       |
| **Colombo Temple Admin** (`COL-VIH-2026`) | `admin.colombo@temple.lk`     | `Colombo@2026`     |
| **Galle Family Sample** (`FAM-6670`)      | `kasun.galle@temple.lk`       | `Family@2026`      |
| **Colombo Family Sample** (`FAM-8768`)    | `ruwan.colombo@temple.lk`     | `Family@2026`      |
| **Galle Official Sample** (`Secretary`)   | `secretary.galle@temple.lk`   | `GalleUser@2026`   |
| **Colombo Official Sample** (`Secretary`) | `secretary.colombo@temple.lk` | `ColomboUser@2026` |
| **Super Admin**                           | `superadmin@quicksolution.lk` | `super@2026`       |

### 4. Build & Lint Verification

```bash
npm --prefix backend run build
npm --prefix frontend run build
npm --prefix frontend run lint
```
