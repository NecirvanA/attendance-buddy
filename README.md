# Warwick Attendance Buddy

A mobile-first PWA web app for **University of Warwick** students to track lecture attendance, verify campus presence automatically, and compete on friend and global leaderboards.

## Features

- **Email Accounts:** Sign up and sign in with an email and password. Passwords are PBKDF2-hashed; account records and synced attendance are encrypted before storage. Old anonymous browser data is not migrated.
- **Username & Global Leaderboard:** Choose a unique username when creating an account. Username and attendance totals appear on the global leaderboard; friend squads remain separate.
- **Tabula iCal Import:** Paste an iCal URL from `tabula.warwick.ac.uk` or upload a `.ics` file. Re-importing updates the schedule while preserving attendance history; a pasted URL is fetched once and not retained.
- **Campus Check-In:** Opening the app on campus (Main Campus, Gibbet Hill, or Westwood — or Teaching Core mode for campus halls) within 2 hours before a lecture or while it is in progress automatically marks it **Attended**.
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

For Vercel deployments, configure Upstash Redis and `ACCOUNT_ENCRYPTION_KEY` from `.env.example`. Generate the encryption key with `openssl rand -hex 32`; keep it private and stable, since rotating it without re-encrypting data makes existing account data unreadable. Local development uses SQLite for account storage.

Emails are account identifiers but are not verified; there is no password-reset flow. Raw GPS coordinates are used transiently for campus checks and are not retained. Usernames and attendance totals are shared on the global leaderboard. If a user joins a squad, their chosen display name and attendance totals are also shared on that squad's leaderboard. Users can delete their account and associated account data from Settings.

On the first sign-up/sign-in after this change, the app removes legacy email-code accounts, their account data, and old squad leaderboard entries rather than migrating them.

These technical safeguards do not by themselves establish UK GDPR/DPA 2018 compliance. Before public launch, the app operator still needs to determine and document the lawful basis and controller contact details, provide a complete privacy notice, set retention and backup-deletion periods, confirm Vercel/Upstash processing and transfer terms, and assess whether a DPIA is needed.
