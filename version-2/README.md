# CareToken: doctor appointment system, version 2

Patients book a time or take a queue token, doctors run their day, and the clinic sees it all.
React, Express and PostgreSQL. Version 1 is kept unchanged in `../version-1`.

## Run it

### The easy way

| Laptop | Start this |
|---|---|
| Yours, already set up | Double-click `Run on My Laptop.bat` |
| Any Windows laptop | Double-click `Run on Any Laptop.bat` |
| Mac or Linux | `sh run-on-any-laptop.sh` |

The "any laptop" files check for Node.js (and install it if they can), download the libraries, prepare the website, start it and open the browser. They need the internet the first time.
They can also repair missing libraries, a busy port and damaged local data. Old data is set aside in `.data`, never deleted. Anything they can't repair is shown and saved in `start.log`.

### By hand

You need Node.js 22 or newer. There is no database to install.

```
npm install
npm run dev
```

Open http://localhost:5173. The login page comes first: pick a sample account, or create your own.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the website and the server on this computer |
| `npm run dev:phone` | The same, and also opens it to phones on your Wi-Fi (use the "Network" address it prints) |
| `npm test` | Runs the automated tests |
| `npm run reset-demo` | Puts the sample data back, dated from today (stop the app first) |
| `npm run build` then `npm start` | Builds and runs the finished site on port 4000 |

With `dev:phone`, anyone on the same Wi-Fi can open the sample accounts, admin included. Use it on a network you trust.

## What it does

**Everyone** logs in first. New patients prove their email address with a 6-digit code before an account exists, and "Forgot password" uses the same kind of code.

**Patients** see every free time on one board, search and filter doctors, book, reschedule, cancel, pay (test mode), add visits to a calendar, join video visits, read the doctor's notes and leave a review.

**Doctors** choose how they are booked, set hours and days off, accept or decline requests, call the next token and write notes.

| Booking style | How it works |
|---|---|
| Book instantly | The patient picks a free 30-minute time and it is confirmed |
| Doctor confirms | The patient asks for a time, which is held until the doctor replies |
| Walk-in token | The patient gets a queue number and watches the queue live |

**Admins** add and edit doctors, search and cancel bookings, see reports, and read the booking emails the app has written. Codes are never shown there.

## How it is built

```
client/src/pages    one file per screen
client/src/lib.js   server calls, live updates, date formatting
server/routes       the API, one file per area
server/routes/auth.js     accounts, codes, forgot password
api/index.js        the same API as one Vercel Function
server/appointments.js   every booking rule
server/availability.js   works out which times are free
server/schema.sql   the database
server/test         automated tests
```

Choices worth knowing:

- **The database refuses double bookings itself**, with unique indexes, so two people tapping the same time can't both get it.
- **PostgreSQL runs inside Node locally** (PGlite). Set `DATABASE_URL` and the same code uses a hosted server.
- **Passwords** are hashed with scrypt. Sessions are random tokens in a cookie that scripts can't read, and only their hashes are stored.
- **Live updates** use one server-sent stream that says "something changed" and nothing else. Pages then ask for what they are allowed to see. The hosted site has no single long-running server, so there open pages check every 8 seconds instead.
- **Codes** last 10 minutes, allow 5 guesses, only work in the browser that asked, and are stored as hashes. Replies never reveal whether an email has an account.
- **The admin list leaves out** visit reasons and doctors' notes.

## Email

Without email set up, codes appear on screen, on this computer only. To send real email through Gmail:

1. Turn on 2-Step Verification for the Google account, then make an app password at https://myaccount.google.com/apppasswords.
2. Copy `.env.example` to `.env` and fill in `GMAIL_USER` and `GMAIL_APP_PASSWORD`.
3. Restart the app.

Gmail limits how many emails an account can send each day. A busy clinic should move to an email service with its own domain.

## Online

Live at https://caretoken-gilt.vercel.app

The site runs on Vercel with a Neon PostgreSQL database, so it works when this computer is off. `vercel.json` holds the setup, and each deployment prepares the database first.

To publish changes: `npx vercel@latest deploy --prod`. To change the Gmail or admin details: `npm run online-details`, then publish again.

| Setting in Vercel | Value |
|---|---|
| `DATABASE_URL` | Added by the Neon connection |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | As above |
| `ADMIN_EMAIL` | Your email. Choose the password with "Forgot password" on the live site |
| `TEST_PAYMENTS` | `true` keeps the pretend payments |
| `CRON_SECRET` | Long random text. Protects the daily reminder job |

Sample accounts are always off there. Reminders go out once a day, at about 9 in the morning in India.

## Before real patients use it

1. Payments are pretend. Taking real money needs a provider such as Razorpay, with its own account and checks.
2. Video visits open a room on the public meet.jit.si service. Choose a service suited to medical use.
3. Vercel's free plan is for personal, non-commercial use. A working clinic needs a paid plan.
4. Arrange database backups, and get a security and privacy-law review.
