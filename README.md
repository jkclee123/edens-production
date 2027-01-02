# Eden's Production

The crew app runs on Cloudflare Workers with TanStack Start, React, TypeScript, Vite and Tailwind CSS. Better Auth uses Google OAuth and a Drizzle adapter for D1. Crew and CDF operations use prepared D1 queries. Todo photos live in a private R2 bucket. The CrewEvents Durable Object sends invalidation signals to signed-in clients, which refetch through TanStack Query or the CDF revision API.

## Local development

Use Bun 1.5.0 and Node 24. Install the dependencies and apply the migrations to local D1.

```sh
bun install --frozen-lockfile
bun run db:local
cp .dev.vars.example .dev.vars
```

Set `BETTER_AUTH_URL` to the local origin, normally `http://localhost:5173`. Generate a long random `BETTER_AUTH_SECRET` with `openssl rand -base64 32`. Set `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` for a Google web client that allows the redirect URI `http://localhost:5173/api/auth/callback/google`. Register the HTTPS equivalent for each deployment origin. Keep all credentials outside the repository.

For a new database, add a crew member using their verified Google address. Replace both sample addresses and use the lowercase, trimmed address in the normalized column. Skip this step when importing a snapshot.

```sh
bun x wrangler d1 execute DB --local --command "INSERT INTO crewEmails (_id,_creationTime,email,normalizedEmail,createdAt) VALUES (lower(hex(randomblob(16))),unixepoch()*1000,'crew@example.org','crew@example.org',unixepoch()*1000)"
bun run dev
```

The first successful sign-in creates a profile. An imported profile retains its ID and display name. Crew membership is checked on every protected request. Removing an address from the allowlist blocks existing sessions. The guest page at `/guest/inventory` exposes item names, locations, remarks and the cached daily verse. Quantities, authorship, private ordering and write operations require membership.

## Checks

- `bun run check` builds the app, checks types and runs the unit, database and Worker tests.
- `bun run test` runs Bun and the Node CDF engine tests.
- `bun run test:worker` exercises the built bundle under workerd with isolated D1, R2, WebSockets and a test session. Run the build first.
- `bun run preview` serves the production bundle locally.

The route generator maintains `src/routeTree.gen.ts`. Add or change pages in `src/routes`. Server code lives under `worker` and `server`. Apply schema changes through numbered SQL files in `migrations`.

## CDF administration

Sign in as the CDF owner and open Settings (設定, `/settings/profile`). Find the Eden account by name or email, choose a teacher, editor access, or no access from its dropdown, and save. Accounts appear after their first sign-in while on the crew allowlist. Each choice replaces the previous one. To move a teacher to another account, first unlink that teacher from the current account.

- **Teacher** gives the account access to one teacher’s timetable, profile, students, attendance, and teaching hours. The teacher can record or correct attendance for their own classes. When a substitute teaches a lesson, the substitute takes attendance.
- **Editor** allows the account to view and edit all CDF records. Only the owner can change account access.
- **No access** removes the teacher link or editor rights. The account sees no CDF records on its next refresh.

Attendance and the timetable share the selected Monday–Sunday week. In **出席表**, choose a status next to a student on mobile or in the corresponding date column on desktop. Each change saves immediately. Students with multiple lessons have a separate dropdown for each editable lesson. Choose **待記錄** to clear a mark.

Open **出席表 → 點名** to see one row per student for the selected day. Use **全部標記** to choose one status for all pending classes in the current teacher filter. Existing marks, cancellations, closures and teacher leave are preserved. Options that conflict with any of the pending classes are disabled. Tap a pending class to mark just that class present, or use its arrow to choose a status. Changes save automatically. **復原** reverses the last save while its revision is current. Use **按課堂** for class-wide marking or open a lesson from **時間表**. Teaching hours and profile histories use the selected month.

Select a date heading in the weekly attendance table to group students by teacher name A–Z, with **待記錄** first within each group. If a student has multiple lessons that day, the first lesson shown determines their group. Students without a lesson that day are last. The automatic order puts **待記錄** first across the roster. Editors see all students by default and can filter by teacher. Teachers see only their own lessons, including classes they cover as substitutes.

The editor and assigned teachers can mark **假期** or **天氣** for one student or the whole class. Either mark closes the entire lesson and credits zero teaching hours, even with students left unmarked. Clear any **出席** or **缺席** marks before saving a class closure.

Recurring lessons skip Hong Kong festival and substitute holidays, including festivals falling on Sundays. Ordinary Sunday lessons continue. The timetable shows the holiday name. Saved lessons and marks remain visible, with zero teaching hours on those dates for both saved lessons and imported totals. The local calendar uses the [2026 gazette](https://www.info.gov.hk/gia/general/202505/16/P2025051300353.htm) and the [2027 gazette](https://www.info.gov.hk/gia/general/202605/15/P2026051400300p.htm).

## Notifications

Enable reminders in Settings (設定) on each device. Use the reminder picker on each Todo to choose the date and time together. Reminders follow Hong Kong time. Existing reminders without a saved time use 07:00. On iPhone or iPad, add the site to the Home Screen in Safari and launch it there. The device can receive Todo reminders and, for the allowlisted owner, CDF attendance reminders independently. Signing out unsubscribes the device. The service worker caches only the public offline page. Todo push messages include the assigned task names, which may appear on the device’s lock screen. CDF reminders include the number of incomplete classes and omit student names.

Configure `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` and `WEB_PUSH_SUBJECT` in the Worker. Use a contact URL or mailto address for the subject. Generate a fresh key pair for a new environment with `bun x web-push generate-vapid-keys`. Keep the original production pair if retaining existing subscriptions on the same origin. An authenticated `pushTest` request to `/api/push` can verify push delivery to an enabled endpoint for the signed-in account before switching schedules.

| Hong Kong time | Worker cron in UTC | Recipients |
| --- | --- | --- |
| At each Todo’s reminder date and time (default 07:00) | `* * * * *` | Assignees with active, unfinished tasks due for a reminder that minute |
| Weekdays 19:30 | `30 11 * * MON-FRI` | Owner when attendance is incomplete |
| Weekends 15:30 | `30 7 * * SAT,SUN` | Owner when attendance is incomplete |

D1 claims one Todo push per device per scheduled minute, even when several tasks are due together. CDF reminders use one claim per device per Hong Kong date. A provider timeout may still mean the push arrived, so the job does not retry that claim. A 404 or 410 removes the expired subscription.

## Cloudflare environments

Provision the D1 database and private R2 bucket once per environment. For example, to prepare staging, run the following under the intended Cloudflare account.

```sh
export EDENS_TARGET=staging
bun x wrangler d1 create "edens-$EDENS_TARGET"
bun x wrangler r2 bucket create "edens-$EDENS_TARGET-photos"
```

Set `D1_DATABASE_ID` to the returned database UUID. The Worker and database names are `edens-staging` and `edens-production` respectively for each environment. Configure all seven values listed in `.dev.vars.example` as Worker secrets on the matching Worker using the dashboard or Wrangler. Use independent OAuth secrets, session secrets and push keys for staging. Set the correct public origin before testing sign-in.

### Automatic production deployment

The production Worker serves [production.edens-core.com](https://production.edens-core.com) through a Cloudflare Custom Domain managed in the dashboard. Keep `BETTER_AUTH_URL` set to `https://production.edens-core.com` and register `https://production.edens-core.com/api/auth/callback/google` in Google Cloud. Keep `workers_dev` enabled for old links. Restoring `BETTER_AUTH_URL` to `https://edens-production.jkclee123.workers.dev` disables the redirect for rollback while the old Google callback is registered. The apex and www routes belong to the separate `edens-core` Worker.

[Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) watches `main` directly. The weekly Bun workflow tests dependency changes and pushes them to `main` when they pass. This push triggers the same build as any other push. Run `bun run check` locally before merging because pull requests do not run the production build.

Under **Workers & Pages → edens-production → Settings → Builds**, connect `jkclee123/edens-production`. Choose `main` as the production branch, use the repository root, watch all paths and disable preview builds.

| Setting | Value |
| --- | --- |
| Build command | `bun install --frozen-lockfile && bun run db:local && bun run check && bun scripts/cloudflare.ts --dry-run` |
| Deploy command | `bun scripts/cloudflare.ts --deploy` |
| Build variables | `NODE_VERSION=24`, `BUN_VERSION=1.5.0`, `SKIP_DEPENDENCY_INSTALL=1`, `EDENS_TARGET=production`, `D1_DATABASE_ID` set to the production UUID |
| Reminders | Set `ENABLE_CRONS=true` to keep production schedules active once the previous jobs have stopped. Omitted or false disables them. |

Use a Cloudflare build token with deployment permissions and **D1 Edit** for remote migrations. Keep runtime secrets on the Worker. After verification, the deploy command checks the commit against GitHub's current `main`, skips superseded builds, applies remote D1 migrations and publishes the tested Worker and client assets together. It does not import snapshots. Check the build history and the deployed version against the pushed commit.

### Manual deployment

Sign in with Wrangler or set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` locally. Export `EDENS_TARGET` and the matching `D1_DATABASE_ID`, then run `bun run check` and `bun run deploy`. Staging always disables cron triggers. For production, use the current `main` and run `ENABLE_CRONS=true bun run deploy` if reminders are active.

## Rehearsal and production cutover

1. Export the selected Convex deployment using its existing CLI with `convex export --include-file-storage --path snapshot.zip`. Confirm the source environment. Unzip it into a private directory outside the repository. Keep exports, import logs and temporary SQL private.
2. Run `bun run import:snapshot /path/to/export --check` from the repository root. The script expects all 18 source tables and metadata for linked files. It validates relationships, CDF records and photo checksums, and reports table counts and monthly hours. It leaves subscriptions disabled unless `--same-origin-and-vapid` is appended. Use that option only when the installation origin and key pair both stay unchanged. A changed origin requires installing the PWA there and opting in again.
3. For an isolated local rehearsal, apply `bun run db:local`, then run `bun run import:snapshot /path/to/export --local`. For a remote rehearsal, use the staging environment, run `bun run build`, `bun run db:remote` and `bun run import:snapshot /path/to/export --remote`. Use a fresh database and private bucket. The importer refuses nonempty application tables, verifies uploaded photos by downloading them, then imports rows and checks counts. If interrupted, inspect both resources before retrying. Use fresh resources for another rehearsal.
4. Verify Google sign-in and denial, profile and teacher permissions, a two-device edit, task photos, attendance and monthly totals. Test an actual push and its destination after signing out and back in. Staging must use synthetic or appropriately authorized data.
5. Before merging, disconnect Vercel's automatic production build for this repository. Keep the old release available for rollback. Freeze old writes, stop both old reminder jobs, export again, then repeat the verified import against empty production resources. Use the production Worker origin and Google callback. Switch traffic only after checking the production build, access rules and counts. Everyone signs in again.
6. Enable the new production schedules, verify delivery and resume writes. Revoke the legacy Mailtrap and deployment credentials after the rollback window. Remove private rehearsal data when finished.

For rollback before reopening writes, disable Worker cron triggers, restore the previous origin, then resume the previous jobs. After D1 has accepted writes, freeze changes and reconcile the new rows and R2 objects before returning to the old system. Switching traffic alone would lose those changes.

## License

Private - Eden's Production
