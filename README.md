# HUB — a personal dashboard with an AI assistant

**English** · [Español](README.es.md)

A personal hub I use every day on my iPhone, iPad and Windows laptop: tasks,
deadlines, my iCloud calendar, grades, habits, subscriptions, projects and the
day's news, all in one installable web app (PWA) with an Apple-style design.
At its core is an AI assistant that understands plain language, both in the
app and on Telegram: "I have a lab report due Monday" and it's on the list.

The interface is in Spanish. All screenshots use made-up demo data.

<p align="center">
  <img src="docs/screenshots/desktop-home.png" alt="Home: week calendar, upcoming events and deadlines, tasks" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/mobile-home.png" alt="Home on iPhone, with the glass tab bar" width="19%">
  <img src="docs/screenshots/mobile-taskcenter.png" alt="Task center with subtasks" width="19%">
  <img src="docs/screenshots/mobile-notices.png" alt="Morning plan notice" width="19%">
  <img src="docs/screenshots/mobile-habits.png" alt="Habit rings and steps" width="19%">
  <img src="docs/screenshots/mobile-news.png" alt="Daily news digest" width="19%">
</p>

## What it does

- **Home** — calendar (day, week, month) synced with iCloud, upcoming events
  and deadlines (overdue ones on top, in red), and a to-do list you reorder by
  dragging.
- **AI assistant** — a bar at the bottom of every screen, and the same
  assistant on Telegram (including **voice notes**, transcribed with Whisper).
  It adds tasks and deadlines, checks the calendar, logs grades, habits and
  subscriptions through tool calling. If I *mention* something I have to do,
  it writes it down on its own and tells me.
- **Morning plan** — one notification a day (Web Push), written by the AI:
  what's coming in the next two weeks, how each subject is going, and what to
  get ahead on today, for how long and why.
- **Task center** — every task with its **subtasks**, unfolded right under
  its title (a design I sketched on my iPad). Completing the last subtask
  completes the task; completing the task completes them all, and undo
  brings back exactly what it changed.
- **Board** — the same tasks as a kanban (To do / In progress / Done today)
  with drag and drop between columns, on desktop and touch; subtasks unfold
  inside each card.
- **University deadlines, automatically** — it reads my university's Moodle
  calendar export every few hours and turns assignment due dates into
  deadlines, without overwriting anything I've completed, moved or deleted.
- **Grades** — subjects with plain or weighted averages; when only one exam is
  left, it tells you the grade you need to pass.
- **Habits** — Apple Watch-style rings per week, streaks, and a daily steps
  ring fed automatically from Apple Health through an iOS Shortcut.
- **News** — every morning it reads RSS feeds, an LLM picks and summarizes the
  most relevant stories (headline, link and outlet always come from the
  source, never from the AI). A refresh button knows how much free AI quota is
  left without starving the next morning's digest.
- **Subscriptions, projects, settings** — monthly/yearly spending, project
  cards with links and contacts, accent color and menu order synced across
  devices, active sessions, and a built-in **error log** (server, AI,
  integrations and each device's browser errors, deduplicated).

<p align="center">
  <img src="docs/screenshots/desktop-taskcenter.png" alt="Task center with subtasks" width="49%">
  <img src="docs/screenshots/desktop-taskboard.png" alt="Board: kanban with subtasks" width="49%">
  <img src="docs/screenshots/desktop-habits.png" alt="Habits and steps" width="49%">
  <img src="docs/screenshots/desktop-grades.png" alt="Grades with the grade needed to pass" width="49%">
  <img src="docs/screenshots/desktop-projects.png" alt="Projects" width="49%">
</p>

## Technical highlights

- **Fully serverless, fully free.** FastAPI runs as a Vercel function (Hobby
  plan), data lives in Supabase Postgres, and Supabase `pg_cron` wakes the app
  every 10 minutes for scheduled work. No process is ever running: all state
  is in the database, never in memory.
- **Two free LLM providers in a fallback chain.** Groq (`gpt-oss-120b`) for
  chat, Gemini for the news; if one fails or runs out of quota, the other takes
  over. Prompts, tools and history are kept small to fit Groq's tokens-per-minute
  limit. Gemini's daily quota is counted request by request.
- **One set of services, three entry points.** The REST API, the web assistant
  and the Telegram bot all call the same service layer, so a change made by
  hand, by the AI or from Telegram behaves the same.
- **Security for a single-user app on the public internet.** A Vercel Routing
  Middleware gatekeeper keeps the UI bundle from anyone without a signed
  cookie; server-side sessions that can really be revoked ("sign out other
  sessions"); login rate limiting stored in the DB, counted atomically so
  parallel attempts can't slip through; new-device login alerts; strict CSP
  and security headers. Audited for bugs and security issues in December 2026.
- **Fast to open.** The function runs in the same region as the database
  (Dublin), hashed assets are cached for a year, the font is bundled instead
  of loaded from Google Fonts, and opening the app wakes no server function
  it doesn't need. An animated loading screen, drawn on a canvas outside
  React, stays until the open section actually has its data.
- **Web Push without configuration.** VAPID keys are generated on first use and
  stored in the database; dead subscriptions are dropped automatically.
- **iCloud Calendar over CalDAV** (read-only), cached in Postgres with a
  content signature so nothing is rewritten when nothing changed.
- **Native-feeling PWA.** On the iPhone, an iOS 26-style "Liquid Glass" tab
  bar whose bubble you can drag between tabs (it turns into a magnifying
  lens), and an assistant bar that sits right above the keyboard. Spring
  animations without bounce, swipe actions,
  long-press reordering, iOS-style date wheels, `prefers-reduced-motion`,
  undo toasts for every completion and deletion, and many fixes for iOS 26 and
  iPadOS quirks (documented in [`CLAUDE.md`](CLAUDE.md)).
- **Tests.** Backend test suite with pytest (temporary database, fake LLM).

## Stack

```
frontend/   Vite · React 19 · TypeScript · Tailwind CSS v4 · TanStack Query · Zustand · dnd-kit · Motion
backend/    FastAPI · SQLModel · PostgreSQL (SQLite locally) · caldav · pywebpush
            OpenAI-compatible LLM client (Groq, Gemini) · Telegram Bot API
api/        Vercel entry point (serves the backend as a serverless function)
middleware.ts   Vercel Routing Middleware (login gatekeeper)
```

## Run it locally

You need Python 3.11+ and Node 20+.

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # works as-is: no AI, local calendar, no login
uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

Tests: `cd backend && python -m pytest -q`.

## Deploy your own

It's single-user by design (one password, one Telegram chat, one calendar),
but you can run your own copy for free. The step-by-step guide, in Spanish, is
in [`docs/SETUP.md`](docs/SETUP.md): Supabase, Vercel, environment variables,
Telegram webhook, scheduled jobs and the iPhone steps shortcut.

## How it was built

I designed the product, made every product and design decision, and tested it
daily on my own devices. The code was written together with
[Claude Code](https://claude.com/claude-code), Anthropic's AI coding agent.
[`CLAUDE.md`](CLAUDE.md) is the project memory it works from: architecture,
product rules and every pitfall found along the way.

## License

Copyright © 2026 [@m4rcoxs](https://github.com/m4rcoxs).

Released under the [GNU Affero General Public License v3.0](LICENSE)
(AGPL-3.0). You're free to use, study and modify it; if you publish a
modified version, or run one as a web service for others, you must release
its source code under the same license and keep the credit.
