# Eden's Production

A production management web app for Eden's crew, built with Bun, Next.js (App Router), and Convex.

## Features

- 🔐 **Google-only login** with email allowlist gating
- 📦 **Inventory management** with in-place editing, grouping by location
- 🗂️ **Location ordering** per-user customization
- 📋 **Notice board** with creator-only edit/delete permissions
- **CDF** with attendance, weekly schedules, teaching hours and rosters at `/cdf`

## Tech Stack

- **Runtime**: Bun 1.x
- **Framework**: Next.js 15 (App Router)
- **Backend**: Convex
- **Auth**: Auth.js / NextAuth (Google OAuth)
- **Styling**: Tailwind CSS 4
- **Deployment**: Vercel + Convex Cloud

## Prerequisites

- [Bun](https://bun.sh) 1.x
- A [Convex](https://convex.dev) account
- A Google Cloud OAuth client
- A [Vercel](https://vercel.com) account (for deployment)

## Getting Started

### 1. Install dependencies

```bash
bun install
```

### 2. Set up environment variables

Copy `.env.example` to `.env.local` and fill in the values:

```bash
cp .env.example .env.local
```

Required environment variables:

- `NEXT_PUBLIC_CONVEX_URL` - Your Convex deployment URL
- `AUTH_SECRET` - A random secret for Auth.js
- `AUTH_GOOGLE_ID` - Google OAuth client ID
- `AUTH_GOOGLE_SECRET` - Google OAuth client secret
- `NEXTAUTH_URL` - Your app URL (e.g., `http://localhost:3000`)

### 3. Set up Convex

```bash
bunx convex dev
```

This will:
- Create your Convex deployment
- Generate the Convex URL (add to `.env.local`)
- Start syncing your schema and functions

### 4. Set up Google OAuth

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create or select a project
3. Enable Google+ API
4. Create OAuth 2.0 credentials
5. Add authorized redirect URIs:
   - Local: `http://localhost:3000/api/auth/callback/google`
   - Production: `https://your-domain.com/api/auth/callback/google`

### 5. Seed initial data

Use the Convex dashboard or the internal crew management functions to add approved crew. The CDF owner configured in `lib/cdf/editor.ts` manages each account’s CDF access in Account Settings.

```bash
bunx convex run crewEmails:add '{"email":"crew@example.org"}'
```

### 6. Run the development server

```bash
bun dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Project Structure

```
├── app/                    # Next.js App Router pages
│   ├── (app)/             # Protected app routes
│   │   ├── inventory/     # Inventory management
│   │   ├── notice/        # Notice board
│   │   └── settings/      # User settings
│   └── (auth)/            # Auth routes
│       ├── login/         # Login page
│       └── unauthorized/  # Unauthorized access page
├── components/            # Shared React components
│   ├── ui/               # UI primitives
│   ├── inventory/        # Inventory-specific components
│   ├── notice/           # Notice-specific components
│   └── locationOrder/    # Location order components
├── convex/               # Convex backend
│   ├── schema.ts         # Database schema
│   ├── _auth.ts          # Auth helpers
│   └── *.ts              # Queries & mutations
├── lib/                  # Shared utilities
├── scripts/              # CLI scripts
└── specs/                # Feature specifications
```

## CDF administration

Sign in as the CDF owner and open Account Settings (`/settings/profile`). Find the Eden account by name or email, choose a teacher, editor access, or no access from its dropdown, and save. Accounts appear after their first sign-in while on the crew allowlist. Each choice replaces the previous one. To move a teacher to another account, first unlink that teacher from the current account.

- **Teacher** gives the account access to one teacher’s timetable, profile, students, attendance, and teaching hours. The teacher can record or correct attendance for their own classes. When a substitute teaches a lesson, the substitute takes attendance.
- **Editor** allows the account to view and edit all CDF records. Only the owner can change account access.
- **No access** removes the teacher link or editor rights. The account sees no CDF records on its next refresh.

Attendance and the timetable share the selected Monday–Sunday week. Open **出席紀錄 → 點名** to select a day and mark attendance, or open a lesson from **時間表**. Teaching hours and profile histories use the selected month.

Select a date heading in the weekly attendance table to group students by teacher name A–Z, with **待記錄** first within each group. If a student has multiple lessons that day, the first lesson shown determines their group. Students without a lesson that day are last. The automatic order puts **待記錄** first across the roster. Editors see all students by default and can filter by teacher. Teachers see only their own lessons, including classes they cover as substitutes.

The editor and assigned teachers can mark **假期** or **天氣** for one student or the whole class. Either mark closes the entire lesson and credits zero teaching hours, even with students left unmarked. Clear any **出席** or **缺席** marks before saving a class closure.

Recurring lessons skip Hong Kong festival and substitute holidays, including festivals falling on Sundays. Ordinary Sunday lessons continue. The timetable shows the holiday name. Saved lessons and marks remain visible, with zero teaching hours on those dates for both saved lessons and imported totals. The local calendar uses the [2026 gazette](https://www.info.gov.hk/gia/general/202505/16/P2025051300353.htm) and the [2027 gazette](https://www.info.gov.hk/gia/general/202605/15/P2026051400300p.htm).

### Attendance reminders

Only the CDF owner on the crew allowlist can enable **CDF 點名提醒** in Account Settings (`/settings/profile`). Enable it on each device, allow notifications and select **發送測試通知**. On iPhone or iPad, use iOS or iPadOS 18.4 or later and open the app from the Home Screen. The browser must support Declarative Web Push through `window.pushManager`. Notifications bypass the offline service worker.

Convex checks for incomplete lessons at 19:30 on weekdays and 15:30 on weekends in Hong Kong. The alert shows the number of lessons and opens the original date's roll call. No names appear on the lock screen. Signing out disables reminders on that device.

Set `CDF_APP_ORIGIN` to the installed app's HTTPS origin in Convex. Generate one VAPID key pair per environment with `web-push` and store it as `WEB_PUSH_PUBLIC_KEY` and `WEB_PUSH_PRIVATE_KEY` in Convex. Set `WEB_PUSH_SUBJECT` to an HTTPS contact URL or a `mailto:` address. Keep the private key out of client configuration. Changing the key pair requires devices to subscribe again.

### Deployment and data import

Deploy the Convex functions and schema before releasing the updated web app.

Use a different random `CDF_SERVER_KEY` for each environment. Set the same value in the Next.js server environment and its matching Convex deployment. The Next.js route derives identity from the signed-in session. Convex checks the crew allowlist on every read and write. The server key and the separate Convex deploy key must stay private.

Run `bun run test:cdf` with Bun and Node 24 for synthetic migration, permissions, attendance, scheduling, and editing tests. Keep student data outside the repository. Use synthetic records for development.

For a one-time import, back up the target database first. Supply the directory containing the six JSONL files. Set `CDF_CONVEX_URL` and the matching `CONVEX_DEPLOY_KEY` in the administrator's environment for the two remote commands.

```sh
node scripts/migrate-cdf.mjs "$CDF_DATA_DIR" --check-source
node scripts/migrate-cdf.mjs "$CDF_DATA_DIR" --apply
node scripts/migrate-cdf.mjs "$CDF_DATA_DIR" --reconcile
```

The import is atomic and refuses to overwrite different records. Reconcile before editing begins. After that, Convex is authoritative and the old files are an archive. Dates and times follow Asia/Hong_Kong. Edits to the weekly schedule preserve existing dated lessons.

## Deployment

### Deploy Convex

```bash
bunx convex deploy
```

### Deploy to Vercel

1. Push to GitHub
2. Import in Vercel
3. Set environment variables in Vercel dashboard
4. Deploy!

## Development

### Commands

| Command | Description |
|---------|-------------|
| `bun dev` | Start Next.js dev server |
| `bun build` | Build for production |
| `bun start` | Start production server |
| `bun lint` | Run ESLint |
| `bun run convex:dev` | Start Convex dev server |
| `bun run convex:deploy` | Deploy Convex to production |

## License

Private - Eden's Production

