# Set up the database

This page shows how to set up the database that the backend needs. It is written in plain words for
someone doing it for the first time. You do not need to know SQL to finish it.

You can use either of these programs to do the same steps:

- **pgAdmin 4** - the program that comes with PostgreSQL. Most people use this one.
- **JetBrains DataGrip** - a program from JetBrains, for people who already use their tools.

Pick the one you have. Every step below shows both, so skip the part that is not yours. Both programs
look at the same database, so you can also switch later - nothing needs to be set up twice.

It takes about 20 minutes.

---

## 1. What you will have at the end

- PostgreSQL running on your computer.
- One program (pgAdmin 4 or DataGrip) that can open it.
- A database called **`temple_management`**.
- One schema inside it, `public`: accounts, temples, families, and the logs.
- A file `backend/.env` that tells the backend where the database is.
- The backend answering on `http://localhost:5000`.

---

## 2. Words on this page

| Word                             | What it means                                                                                |
|----------------------------------|----------------------------------------------------------------------------------------------|
| **Server**                       | The database program running on your computer. It holds the data.                            |
| **Client** (pgAdmin or DataGrip) | A window that lets you look at and change the data. It is not the database.                  |
| **Database**                     | One named box of data. Ours is called `temple_management`.                                   |
| **Schema**                       | A folder inside a database that keeps tables together. This project uses one: `public`.      |
| **Table**                        | Rows and columns, like a sheet of paper with headings.                                       |
| **Query**                        | A short instruction you type to ask for data, for example "show me every row of this table". |
| **`.env`**                       | A small text file with settings. The backend reads it when it starts.                        |

There is one schema: `public`. Accounts people register with, the temples they belong to, the
families, and the audit log all sit in it, so a table is simply `public.users` or `public.temples`.

Earlier versions of this project had a second schema called `registration`. It is gone: `npm run
migrate:unified` copies anything still in it into `public` and drops it, once.

---

## 3. Before you start

- You need the project on your computer (the folder that has `backend` and `frontend` in it).
- During the PostgreSQL install you will choose a password for the user named `postgres`. **Write it down.** The backend
  needs it later.
- Keep the port at **`5432`** unless something else is already using it. If you change it, remember the
  number.

---

## 4. Step 1 - Install PostgreSQL

Download it from <https://www.postgresql.org/download/>. On Windows and macOS the installer from
EnterpriseDB installs PostgreSQL, and pgAdmin 4 if you leave that box ticked.

### Windows

1. Run the installer.
2. Keep the default parts. Untick **pgAdmin 4** only if you plan to use DataGrip.
3. Type a password for `postgres` and write it down.
4. Keep the port `5432`.
5. Finish the wizard. You can skip Stack Builder at the end.
6. Check it is running: open **Services** (`services.msc`) and look for `postgresql-x64-18` with the
   status **Running**.

### macOS

1. Run the same installer and keep the defaults.
2. Check it is running: `brew services list` (Homebrew) or the login item the installer added.

### Ubuntu / Debian

```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'pick-a-password';"
sudo systemctl start postgresql
```

### Check that it works

Open your program (or a terminal) and run:

```sql
SELECT version();
```

You should see a line that starts with `PostgreSQL 18`. If you see an error instead, read **If something goes wrong** at
the bottom of this page.

---

## 5. Step 2 - Connect your program to the server

This step only saves the address in your program. It does not change anything inside PostgreSQL. You
only do it once per computer.

### pgAdmin 4

1. Open pgAdmin 4. It asks for a **master password**. This password only protects the passwords
   pgAdmin saves for you. Any password is fine - note it, it is asked once per session.
2. Right-click **Servers** → **Register → Server…**
3. On the **General** tab, type the name `LocalHost`.
4. On the **Connection** tab, fill in:

   | Box                  | What to type                                    |
   |----------------------|-------------------------------------------------|
   | Host name/address    | `localhost`                                     |
   | Port                 | `5432`                                          |
   | Maintenance database | `postgres` (the one PostgreSQL makes by itself) |
   | Username             | `postgres`                                      |
   | Password             | the password you chose in Step 1                |
   | Save password?       | Yes                                             |

5. Leave the SSL and SSH tabs empty. They are for remote servers.
6. Click **Save**.

`LocalHost` now appears on the left. Click it and open **Databases** - you will see `postgres`, which
PostgreSQL made by itself.

### DataGrip

1. Open **View → Tool Windows → Database**.
2. Click **+** → **Data Source → PostgreSQL**.
3. Click **Download missing driver files**. DataGrip needs a small driver file to talk to PostgreSQL;
   it fetches it for you, once.
4. Fill in:

   | Box            | What to type                                                                                     |
   |----------------|--------------------------------------------------------------------------------------------------|
   | Name           | `Temple Management (local)`                                                                      |
   | Host           | `localhost`                                                                                      |
   | Port           | `5432`                                                                                           |
   | Authentication | User & Password                                                                                  |
   | User           | `postgres`                                                                                       |
   | Password       | the password you chose in Step 1                                                                 |
   | Database       | `postgres` for now - you will change it in Step 3                                                |
   | URL            | `jdbc:postgresql://localhost:5432/postgres` (DataGrip fills this in as you type the boxes above) |

5. Leave the SSL and SSH tabs empty. Tick **Save password**.
6. Click **Test Connection**. You want the green **Succeeded**. Then click **OK**.

---

## 6. Step 3 - Create the database

The backend needs a database called **`temple_management`**.

### pgAdmin 4

1. Right-click **Databases** → **Create → Database…**
2. Name it `temple_management`. Owner: `postgres`.
3. Click **Save**, then right-click **Databases** → **Refresh**. The new database is in the list.

### DataGrip

1. Right-click your data source → **New → Query Console**.
2. Run this line (`Ctrl+Enter` on Windows/Linux, `⌘⏎` on macOS):

   ```sql
   CREATE DATABASE temple_management;
   ```

3. Open the data source settings (the wrench icon), change **Database** from `postgres` to
   `temple_management`, click **OK**, then click **Reload**.
4. Change the URL too, so it ends with the database name:
   `jdbc:postgresql://localhost:5432/temple_management`

Or simply: right-click the data source → **New → Database** (DataGrip asks for a name, no SQL needed).

If you choose another name, use the same name later in Step 5. Everything below assumes
`temple_management`.

---

## 7. Step 4 - Create the tables

Everything goes into the one schema, `public`. One command creates all of it:

```bash
cd backend
npm run seed
```

You will see one `Applying db/...` line per file and then the counts:

```
Applying db/schema.sql ...
Applying db/temple-records.sql ...
Applying db/communications.sql ...
...
Done. temples: 15, users: 0
```

`npm run seed` applies every file in `backend/db/`, in the right order. The last file puts 15 temples
into the table, so the app has something to show.

You can run this as many times as you like. It never deletes your data - every statement is
`IF NOT EXISTS` or `ON CONFLICT`, so it only adds what is missing.

### A. The tables it makes

| File                           | What it creates                                                                                                                  |
|--------------------------------|----------------------------------------------------------------------------------------------------------------------------------|
| `db/schema.sql`                | `users`, `families`, `family_members`, `family_transfers`, `temples` - the accounts, the families, and the temple catalogue      |
| `db/temple-records.sql`        | 24 extra columns on `public.temples` (`status`, `registrationId`, `chiefIncumbent`, `bankName` …) and the five child tables in C |
| `db/communications.sql`        | announcements, events, notifications                                                                                             |
| the three dated files in `db/` | columns and tables the notification and event screens read                                                                       |
| `db/seed-temples.sql`          | the 15 temples                                                                                                                   |

### B. Running a file by hand (only if you would rather click than type)

**pgAdmin 4:** click `temple_management`, open **Tools → Query Tool**, click the folder icon, open the
file, press **F5**.

**DataGrip:** in the project list, right-click the file → **Run 'schema.sql'**, choose the
`temple_management` data source, click **Run**.

Run them in the order of the table above. `npm run seed` is easier and does exactly the same thing.

### C. The temple information tables (the temple pages)

`backend/db/temple-records.sql` extends `public.temples` - 24 extra columns such as `status`,
`registrationId`, `chiefIncumbent`, `bankName` - and creates five child tables:

| Table              | What is in it                                                                                                      |
|--------------------|--------------------------------------------------------------------------------------------------------------------|
| `temple_owners`    | which email administers the temple (this is what the `403 You can only change temples you administer` check reads) |
| `temple_capacity`  | the seating rows on the details page                                                                               |
| `temple_co_admins` | Co-Administrators, one temple per person                                                                           |
| `temple_committee` | Dayaka Sabha committee rows                                                                                        |
| `temple_documents` | the document list card                                                                                             |

**Way 1 - with your program**

- **pgAdmin 4:** select `temple_management`, open **Tools → Query Tool**, open
  `backend/db/temple-records.sql`, press **F5**.
- **DataGrip:** right-click `backend/db/temple-records.sql` → **Run 'temple-records.sql'**, choose the
  `temple_management` data source, click **Run**.

**Way 2 - with one command** (also inserts the five demo records)

```bash
cd backend
npm run seed:temples
```

You will see `Applying db/temple-records.sql ...` and the record counts. Safe to run twice - every
statement is `IF NOT EXISTS` and every record is an upsert.

**Why the files say `public."temples"` and not just `"temples"`.** There is only one `temples`
table now, so the short name would work. The files spell the schema out anyway so they behave the
same no matter what your default schema is, and so your editor can resolve the columns without
asking. The quotes are there because the table name is lower case: PostgreSQL folds unquoted names.

### See the tables in your program

**pgAdmin 4:** right-click `temple_management` → **Refresh**, then open
`Schemas → public → Tables`. You should see `users`, `temples`, `families`, `family_members`,
`family_transfers`, `audit_logs`, `temple_owners`, `temple_capacity`, `temple_co_admins`,
`temple_committee`, `temple_documents`, and the communications tables. There is no `registration`
schema (after Step 4 A and C - `temples` then has 35 columns).

**DataGrip:** click `temple_management`, open the **Schemas** tab on the right and tick `public` (it
is the only one). Right-click `public` → **Set as Default Schema**, so your queries use it without
extra typing. Then click **Reload**.

---

## 8. Step 5 - Tell the backend where the database is

In the project folder:

```bash
cd backend
cp .env.example .env
npm install
```

Open `backend/.env` in any editor. Four lines matter now:

```env
PORT=5000
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/temple_management
JWT_SECRET=paste-a-long-random-text-here
FRONTEND_URL=http://localhost:5173
```

- `YOUR_PASSWORD` is the `postgres` password from Step 1.
- If your password has `@`, `:`, `/` or `?` in it, replace `@` with `%40` and `:` with `%3A`, otherwise
  the line is misread.
- For `JWT_SECRET`, run `openssl rand -hex 32` (or
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and paste the result.
- The file has no comments; every line is a `NAME=value` pair.

Start the backend:

```bash
npm run dev
```

You should see:

```
PostgreSQL connected: temple_management
Server running at http://localhost:5000
```

The name after `connected:` must be the database you made. If it is a different name, or the line is
missing, `DATABASE_URL` is wrong.

Check it from another terminal:

```bash
curl http://localhost:5000/api/health
```

```json
{
  "success": true,
  "message": "Backend and PostgreSQL are connected"
}
```

---

## 9. Step 6 - Look at the data without writing queries

**pgAdmin 4:** right-click a table → **View/Edit Data → First 100 Rows**.

**DataGrip:** double-click the table. Its rows open in a grid at the bottom.

| Table                              | What you should see                                    |
|------------------------------------|--------------------------------------------------------|
| `public.temples`                   | 15 rows after Step 4                                   |
| `public.users`                     | one row for each person who registered                 |
| `public.email_verification_tokens` | one row for each email that is waiting to be confirmed |

Both programs show what was true when you opened the table. After you register someone, click the
refresh button (or press `F5` in pgAdmin, `Ctrl+F5` / `⌘F5` in DataGrip) to see the new row.

The column `password_hash` starts with `$2b$`. That is a safely scrambled password. Nobody can read it
back, and the API never sends it out.

---

## 10. Step 7 - Type your own queries

- **pgAdmin 4:** **Tools → Query Tool**. Write SQL, press **F5**. Results appear in **Data Output**.
- **DataGrip:** right-click the data source → **New → Query Console**. Write SQL, press `Ctrl+Enter`
  (`⌘⏎`). Results appear below.

Everything is in `public`, so the plain table name is enough:

```sql
SELECT *
FROM users; -- everyone who can sign in
```

---

## 11. Step 8 - Queries you can copy

```sql
-- how many temples are loaded
SELECT COUNT(*)
FROM public.temples;

-- the last few people who signed up
SELECT id, email, role, email_verified, created_at
FROM public.users
ORDER BY created_at DESC
LIMIT 20;

-- emails that are still waiting to be confirmed
SELECT user_id, expires_at
FROM public.email_verification_tokens
ORDER BY expires_at DESC;

-- the 15 temples
SELECT id, name, village, district
FROM public.temples
ORDER BY name;
```

---

## 12. Step 9 - Start again from zero

| What you want                              | How                                                                                                                                                                 |
|--------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Run the table script again                 | `cd backend && npm run reset` - drops every table in `public`, then seeds                                                                                           |
| Remove people you registered while testing | `DELETE FROM public.users;` then `DELETE FROM public.email_verification_tokens;`                                                                                    |
| Remove everything in a table               | right-click the table → **Truncate** (both programs)                                                                                                                |
| Delete the whole database                  | pgAdmin: right-click `temple_management` → **Drop**. DataGrip: right-click it → **Drop**. Stop the backend first, tick "force" if it is offered, then repeat Step 3 |

If a program says the database is **being accessed by other users**, the backend is still running.
Stop `npm run dev`, close extra query tabs, and try again.

---

## 13. If something goes wrong

| What you see                                                                                                                                                           | What it means and what to do                                                                                                                                                                                                                                                                                                                                                                                                                            |
|------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `password authentication failed for user "postgres"`                                                                                                                   | The password is wrong. Reset it: `sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'newpass';"` (Windows: **SQL Shell (psql)** in the Start menu), then fix `.env`                                                                                                                                                                                                                                                                           |
| `could not connect to server: Connection refused`                                                                                                                      | PostgreSQL is not running. Windows: start the `postgresql-x64-18` service. macOS: `brew services start postgresql@18`. Linux: `sudo systemctl start postgresql`                                                                                                                                                                                                                                                                                         |
| `database "temple_management" does not exist`                                                                                                                          | You skipped Step 3, or the name is spelled differently                                                                                                                                                                                                                                                                                                                                                                                                  |
| `database "temple_db" does not exist`                                                                                                                                  | `.env` still has the example name. Write the database you really made                                                                                                                                                                                                                                                                                                                                                                                   |
| `schema "registration" does not exist`                                                                                                                                 | An older build of the backend is running against a database that was already folded into `public`. Pull the latest code and run `npm run seed`. The other way round - an old database, new code - is fixed by `npm run migrate:unified`                                                                                                                                                                                                                 |
| `relation "temples" does not exist`                                                                                                                                    | The tables were never created in this database. Run Step 4 (`npm run seed`) and check `.env` points at `temple_management`                                                                                                                                                                                                                                                                                                                              |
| The table list looks empty                                                                                                                                             | The list is old. Refresh: `F5` in pgAdmin, `Ctrl+F5` / `⌘F5` in DataGrip                                                                                                                                                                                                                                                                                                                                                                                |
| DataGrip shows only `public`                                                                                                                                           | Correct - the project has only that one schema. If the table list looks empty, click **Reload** on the data source                                                                                                                                                                                                                                                                                                                                      |
| DataGrip says driver files are missing                                                                                                                                 | Click **Download missing driver files** (needs internet once)                                                                                                                                                                                                                                                                                                                                                                                           |
| `EADDRINUSE :5000`                                                                                                                                                     | The backend is already running somewhere. Close it, or change `PORT` in `.env`                                                                                                                                                                                                                                                                                                                                                                          |
| Backend stops with `Could not start the API`                                                                                                                           | PostgreSQL is off, or `DATABASE_URL` is wrong. The line above the error says which                                                                                                                                                                                                                                                                                                                                                                      |
| pgAdmin shows a red ✕ next to `LocalHost`                                                                                                                             | Right-click it → **Connect Server**, type the password                                                                                                                                                                                                                                                                                                                                                                                                  |
| Nothing happens when you press run                                                                                                                                     | Click inside the query text first, then press the run key again                                                                                                                                                                                                                                                                                                                                                                                         |
| The editor underlines every column: `Unable to resolve column 'status'`, `Unable to resolve table 'temple_co_admins'` (in `TempleRecord.ts`, `seed-temple-records.ts`) | Nothing is broken - that is the editor checking SQL against a database. It means the data source it is looking at has no such columns/tables yet. Run Step 4 C (`npm run seed:temples`), then refresh the data source: **pgAdmin 4** `F5` on the database, **DataGrip** right-click the schema → **Refresh** (`Ctrl+F5`). Then check the data source really points at `temple_management` and not another database                                      |
| `Column 't."status"' is invalid in the select list because it is not contained in either an aggregate function or the GROUP BY clause`                                 | That sentence is **SQL Server** wording, so your editor is reading the code as the wrong database language. The query is valid PostgreSQL (`GROUP BY t."status"` is right there, and the API returns it). Set the dialect: **Settings → Languages & Frameworks → SQL Dialects** → *Project SQL Dialect* = **PostgreSQL** (add an entry for the folder `backend` as well). Also make sure the data source itself is a **PostgreSQL** one, not SQL Server |
| Same underline, but the tables do exist                                                                                                                                | The editor is resolving names against another database or another default schema. Check the data source points at `temple_management`, then untick the inspection: **Settings → Editor → Inspections → SQL → Unresolved reference**                                                                                                                                                                                                                     |

---

## 14. Checklist

Tick these off as you go:

- [x] PostgreSQL is installed and running
- [x] My program (pgAdmin 4 or DataGrip) connects to `localhost:5432` as `postgres`
- [x] `SELECT version();` shows `PostgreSQL 18`
- [x] The database `temple_management` exists
- [x] `npm run seed` printed `Done. temples: 15, users: 0`
- [x] The `public` tables are visible: `users`, `temples`, `email_verification_tokens`, `families`
- [x] `Schemas` shows `public` only - no `registration`
- [x] `backend/.env` has `DATABASE_URL` pointing at `localhost:5432/temple_management`
- [x] `npm run dev` printed `PostgreSQL connected: temple_management`
- [x] `curl http://localhost:5000/api/health` answers `{"success":true,...}`
- [x] After a sign-up, the `public.users` table shows the new row

Next: [POSTMAN.md](POSTMAN.md) - register a user and confirm the email address.