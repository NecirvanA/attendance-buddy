# Warwick Attendance Buddy

A mobile-first PWA web app for **University of Warwick** students to track lecture attendance, verify campus presence automatically, and compete on friend squad leaderboards.

## Features

- **Tabula `.ics` Import:** Upload your iCal timetable from `tabula.warwick.ac.uk` (*Timetable → Export as iCal*). Re-uploading updates your schedule while preserving existing attendance history.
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

## Deploying to Vercel (with Persistent Leaderboard)

1. Import this repository into [Vercel](https://vercel.com).
2. In your Vercel project, go to **Storage** → add **Upstash Redis** (free tier). Vercel will automatically configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`).
3. Deploy — when those env vars are absent locally, the app automatically falls back to local SQLite (`.data/leaderboard.db`).
