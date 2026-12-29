# Digital Labour Marketplace

A web app where daily-wage and skilled workers in Pakistan (electricians, plumbers, painters, masons, carpenters,
AC technicians, domestic workers and movers) build a profile that people can trust, and customers find, book and
review them. A job with agreed terms gets a signed record of what was promised and what was done. The app works in
**English, Urdu (right to left) and Roman Urdu**, with voice help and picture choices for people who read very little.

**Author:** Muhammad Shehroz ([@muhammadshehrozdev](https://github.com/muhammadshehrozdev)), with the project [team](#team)

**Live website:** https://digital-labour-web.vercel.app/

![Home page](screenshots/home.jpg)

| Describe a job in your own words | A worker's reputation |
|---|---|
| ![Describe a job](screenshots/describe-a-job.png) | ![Worker reputation](screenshots/worker-reputation.png) |

| The best match for a job, with the reasons | The sealed work record |
|---|---|
| ![Best match](screenshots/best-match.png) | ![Work record](screenshots/work-record.png) |

| A dispute, compared with the record (admin) | Arrival with the customer's code |
|---|---|
| ![Case in the admin area](screenshots/case.png) | <img src="screenshots/arrival-phone.png" alt="The arrival page on a worker's phone" width="300"> |

| Admin area | Urdu on a phone |
|---|---|
| ![Admin overview](screenshots/admin.png) | <img src="screenshots/urdu-phone.jpg" alt="Home page in Urdu on a phone" width="300"> |

The screenshots show synthetic demo data.

## Features

| Module | What it does |
|---|---|
| 1. Worker identity | Accounts for workers, customers and admins, step-by-step onboarding, worker profiles, encrypted CNIC (national identity number), identity check by an admin |
| 2. Skill profiler | The worker describes their work in any of the three languages and gets skill suggestions, each with the words that led to it |
| 3. Skill evidence | Photos of certificates, finished work and reference letters; an admin approves, rejects or flags them; every skill shows how well it is supported |
| 4. Bookings and reputation | Request, accept, "work done" by both sides, disputes, reviews, and a reputation score that also says how sure it is |
| 5. Fair wage | Usual prices from completed jobs, the government minimum wage as a reference, agreed price terms and payment records (the app never moves money) |
| 6. Job analyzer | The customer writes or speaks a job in their own words; the app suggests the trade, skills, city, day, time and budget, and the customer confirms |
| 7. Fair matching | The workers for a job in "Best match" order, each with the reasons in plain words; workers from nearby cities; a reserved place for a suitable new worker |
| 8. Work agreement and record | Both sides agree on the same terms; every step, payment and photo goes into a signed record; a receipt that anyone can check without an account |
| 9. Dispute cases | Each side tells what happened in their own words or by voice; the app compares it with the work record; an admin decides and gives the reasons |
| 10. Check-in and safety | The worker proves the arrival with a four-digit code from the customer, also without internet; a safety list for the trade, emergency numbers and safety reports to the admin |

**For every user:** a Listen button that reads each field aloud, voice typing, picture choices, dark mode, text size,
an installable app (PWA), and phone numbers that stay hidden until a booking is accepted.

## How the main parts work

- **Skill extractor** (`backend/services/skillExtractor/`): a dictionary of skills in English, Urdu and Roman Urdu with
  strong and weak terms, so a common word alone never creates a skill.
- **Reputation** (`backend/services/reputation/`): a weighted Beta reputation model
  ([Jøsang and Ismail, 2002](https://mn.uio.no/ifi/english/people/aca/josang/publications/ji2002-bled.pdf)). Reviews
  count less when the same customer reviews again and again, when they come from brand-new accounts, or when many
  arrive within a few days.
- **Job analyzer** (`backend/services/jobAnalyzer/`): word lists first. When they find no trade, a small naive Bayes
  text classifier may suggest one, but only if the text has clear words for it.
- **Matching** (`backend/services/matching/`): nine values between 0 and 1 for each worker and job (for example skills,
  proof, city and reputation) and a logistic regression trained on simulated jobs. Customers see the reasons, not a
  score.
- **Work record** (`backend/services/record/`): each step is hashed (SHA-256), chained in the audit log and signed with
  Ed25519, so a later change in the database is found.
- **Dispute cases** (`backend/services/dispute/`): word lists find the claims in a statement, and each claim is compared
  with the record. The answer can be "the record says the same", "something else" or "no record". It never says who is
  right: an admin decides.
- **Check-in** (`backend/services/visits/`): only the customer's code or the customer's own "Yes" confirms an arrival.
  The phone's location is optional and only a hint, because a phone can report a false place.
- **Evaluation** (`backend/evaluation/`): scripts that compare each method with simpler ones. The reputation, price,
  matching, work record and check-in tests are simulations, and the job analyzer and the dispute cases use synthetic
  texts prepared for this project (not collected from people), so the numbers do not describe real users.

## Technology

| Part | Tools |
|---|---|
| Frontend | React 19, Vite, React Router, Axios, CSS Modules |
| Backend | Node.js 24, Express 5, Mongoose, Zod, JWT in HttpOnly cookies |
| Database | MongoDB |
| Tests | Vitest, Testing Library, Supertest, Playwright, axe |

## Folder structure

```
backend/
  api/           entry point for serverless hosting
  config/        settings, skill lists, rules
  controllers/   what each route does
  evaluation/    evaluation scripts and synthetic data
  middleware/    login, roles, validation, rate limits, errors
  models/        MongoDB collections
  routes/        API addresses
  scripts/       local database, demo data, admin tools
  services/      the logic: skills, evidence, bookings, reputation, prices, jobs, matching, records, cases, visits
  tests/         unit and integration tests
  validators/    input checks
frontend/
  e2e/           browser tests
  public/        icons, manifest, service worker
  src/           components, features, pages, languages, styles, tests
screenshots/     the pictures in this file
```

## Run it on your computer

These steps are for Windows 11 with PowerShell. On macOS and Linux the commands are the same.

### 1. Install two programs

- **Node.js 24 (LTS):** https://nodejs.org/en/download
- **Git:** https://git-scm.com/downloads

Open a **new** PowerShell window and check:

```powershell
node -v
git --version
```

`node -v` must start with `v24`. You do not need to install MongoDB: the project downloads its own copy.

### 2. Get the code

```powershell
git clone https://github.com/muhammadshehrozdev/digital-labour-marketplace-app.git
cd digital-labour-marketplace-app
```

Without Git: press **Code → Download ZIP** on this page, extract it, and open PowerShell in that folder.

### 3. Install the packages

```powershell
cd backend
npm ci
cd ../frontend
npm ci
cd ..
```

Lines that start with `npm warn` are only notices.

### 4. Create the settings file

```powershell
cd backend
npm run setup:env
```

This makes `backend/.env` with new random secrets. Keep that file private.

### 5. Start everything (three PowerShell windows)

Open each window in the project folder and leave all three open while you use the app.

**Window 1: the database**

```powershell
cd backend
npm run db:local
```

The first start downloads MongoDB, which can take a few minutes. Wait for
`Listening on: mongodb://127.0.0.1:27017`.

**Window 2: demo data (only the first time), then the API**

```powershell
cd backend
npm run demo:setup
npm run dev
```

Wait for `Backend API running on http://127.0.0.1:5000`.

**Window 3: the website**

```powershell
cd frontend
npm run dev
```

### 6. Open the app

Go to **http://127.0.0.1:5173** and log in with a demo account:

| Role | Email | Password |
|---|---|---|
| Worker | `worker.demo@example.com` | `local-demo-password-123` |
| Customer | `customer.demo@example.com` | `local-demo-password-123` |
| Admin | `admin.demo@example.com` | `local admin demo passphrase` |

These accounts exist only in your own local database. To stop the app, press `Ctrl + C` in each window.
To start with fresh demo data, run `npm run demo:setup` again (it deletes everything in the local demo database).

## Settings

`backend/.env.example` explains every setting. The main ones:

| Name | Meaning |
|---|---|
| `MONGO_URI` | Address of the database |
| `JWT_SECRET` | Secret that signs the login cookie (32 characters or more) |
| `CLIENT_ORIGIN` | Website addresses that may call the API |
| `CNIC_ENC_KEY`, `CNIC_HASH_KEY` | Two different keys that protect CNIC numbers |
| `SEAL_KEY` | Key that signs the work records and receipts (without it the app runs, but new steps are not signed) |

## Tests

```powershell
cd backend
npm test
```

```powershell
cd frontend
npm test
npm run lint
npm run build
```

The browser tests need the database from window 1. They use their own database and ports:

```powershell
cd frontend
npx playwright install chromium
npm run e2e
```

## Common problems

| Problem | Solution |
|---|---|
| "Running scripts is disabled on this system" | Use Command Prompt instead of PowerShell, or write `npm.cmd` instead of `npm` |
| `node -v` does not start with `v24` | Install Node.js 24 and open a new window |
| "Could not connect to MongoDB" | Start window 1 first and wait for its message |
| Port 27017 is already in use | MongoDB is already running on your computer: skip window 1 |
| Port 5000 or 5173 is already in use | Close the program that uses it, or restart the computer |
| "Configuration error: the server will not start" | Run `npm run setup:env` in `backend` |

## Security

- Passwords are hashed with bcrypt, and login uses HttpOnly cookies with origin checks against CSRF.
- CNIC numbers are encrypted with AES-256-GCM; showing one to an admin is written to a tamper-evident audit log.
- Work records and receipts are signed, and a daily check finds any later change in them.
- Login attempts, uploads and receipt checks are rate limited, every input is validated, and the profiles that customers
  see never contain phone numbers, addresses or CNIC numbers.
- A saved place of work is deleted a few days after the job.
- An admin account can be created only on the server (`npm run create-admin`).

## Team

Final Year Project, BS Software Engineering, SZABIST Islamabad.

- Muhammad Shehroz (author of this repository)
- Shahzaib Khan
- Usama Asif

Supervisor: Ms. Tooba Abdul Qudoos Khan

## Licence

Copyright © 2026 Muhammad Shehroz, Shahzaib Khan and Usama Asif. All rights reserved.
You may read this code and run it on your own computer. Please ask the authors before you use it in other work.
