# Warwick Attendance Buddy

A mobile-first PWA web app for **University of Warwick** students to track lecture attendance, verify campus presence automatically, and compete on friend squad leaderboards.

## Features

- **Email Accounts:** Sign up and sign in with a one-time email verification code. Timetable and attendance data sync to the account; old anonymous browser data is not migrated.
- **Tabula iCal Import:** Paste an iCal URL from `tabula.warwick.ac.uk` or upload a `.ics` file. Re-importing updates the schedule while preserving attendance history; a pasted URL is fetched once and not retained.
- **Strict ≤2h Before Lecture Campus Check-In:** Opening the app on campus (Main Campus, Gibbet Hill, or Westwood — or Teaching Core mode for campus halls) within 2 hours before lecture start automatically marks those lectures **Attended**.
- **Warwick Academic Calendar:** Displays Term 1 / Term 2 / Term 3 and Weeks 1–10.
- **Echo360 Catch-Up Queue & Module Stats:** Track in-person attendance vs. watched recordings, safe skips remaining, and current streak.
- **Friend Squad Leaderboards:** Create or join a squad code (`?join=CODE`) and rank by **Most Lectures Attended** or **Highest Attendance %**.

## Local Development

```bash
npm install
npm run dev
```

Run tests:

```bash
npm test
```

For Vercel deployments, configure Upstash Redis and Resend environment variables from `.env.example`. Local development uses SQLite for account storage and still requires Resend credentials to send verification emails.
