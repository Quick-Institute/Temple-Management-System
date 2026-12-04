# Security Policy

## Supported versions

Only the latest code on the `main` branch is supported with security fixes.

| Version | Supported |
| ------- | --------- |
| `main`  | Yes       |
| Older branches and forks | No |

## Reporting a vulnerability

**Please do not open a public issue or pull request for a security problem.**

Report it privately in one of these ways:

1. **Preferred:** use the **"Report a vulnerability"** button on the
   [Security tab](https://github.com/Quick-Institute/Temple-Management-System/security/advisories/new)
   of this repository.
2. Or email **chamindugayanuka2002@gmail.com** with the subject
   `Temple-Management-System security report`.

Please include:

- what the problem is and where it is (file, page or API route)
- steps to reproduce it
- what an attacker could do with it
- your name or handle if you want credit (optional)

Do not include real passwords, tokens or personal data of temple members.

## What to expect

- We will confirm we received your report within **7 days**.
- We will tell you whether we accept it, and what we plan to do, within **14 days**.
- We will fix confirmed problems as quickly as we can and credit you if you
  agree. Please give us reasonable time to fix a problem before sharing it.

## Scope

In scope: the code in this repository, including the backend API, the
frontend app and the database scripts.

Out of scope: problems in third-party services we use (for example hosting,
email or database providers), social engineering, spam, and attacks that
need physical access to someone's computer.

## For contributors

- Never commit `.env` files, database passwords, JWT secrets, or API keys.
- Work on a new branch from `main` and open a pull request.
- Wait for the **Repo safety scan / scan** check. If it shows a red ✗, do not
  merge, pull or run that branch.
- Do not run `npm start`, `npm run dev` or `npm run build` from a branch
  that fails the scan.
- If you find a file named `init`, a `config.bat` entry in `.gitignore`, or
  very long hidden lines in a config file, **stop and tell the maintainer**.
- If you think your computer or GitHub account is compromised, stop pushing,
  change your password and tokens from another device, and tell the
  maintainer.
