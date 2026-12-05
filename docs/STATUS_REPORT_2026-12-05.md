# Rekindle (ONE·26) — Status report, 5 Dec 2026

What is wired, what works, what is broken, and what is only on paper. Everything here was checked on 5 Dec 2026 by running the code, the tests and the live site, not only by reading files.

## Headline

The code is in good shape. **The environment it runs on is broken.**

- The Supabase project used for both the database and guest sign-in **no longer exists** (`<ref>.supabase.co` returns NXDOMAIN; the pooler answers "tenant/user not found"). This breaks the local `.env.local` setup and the live site.
- Live site https://rekindle-27.vercel.app: pages load (200), but every database-backed API returns **500** (`/api/pricing`, `/api/seats`). **Nobody can book tickets on production right now.**
- Two uncommitted fixes sit in the working tree: a **security fix** (identity-header spoofing) and the **gate-scanner camera** fix. Neither is deployed.
- The last production deploy is 24 days old.

## Health checks

| Check | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | Pass, 0 errors |
| ESLint | Pass, 0 errors (the earlier `.claude/worktrees` noise is gone) |
| Unit + integration tests (vitest, Docker Postgres) | **419 / 419 pass**, 54 files, includes the uncommitted changes |
| Production build (`next build`) | Compiles; the first run was halted by Next's security-advisory check, a re-run succeeded |
| `npm audit` (prod deps) | `next@16.4.2` has 7 moderate advisories (fixed in 16.4.5+ / 16.5.0); `follow-redirects` high (fix via `npm audit fix`) |
| Playwright E2E | Not run in this check |
| Dev database (`.env.local` → Supabase) | **Dead** — project deleted or ref wrong |
| Supabase Auth (guest sign-in) | **Dead** — same project |
| Production site | Pages 200, APIs 500 |

## Feature-by-feature

Legend: ✅ wired and tested · ⚠️ wired but blocked or incomplete · ❌ not built.

### Guest booking flow

| Feature | State | Notes |
|---|---|---|
| Landing page, story intro, line-up, dates | ✅ | Static; load in prod |
| `/register` details form (name, email, phone, headcount 1–10) | ✅ | No sign-in needed to book |
| Seat selection | ✅ changed | Guests **no longer pick seats**: the server auto-assigns N seats from the default tier (commit "seat map removal"). The seat map now lives only in admin. |
| `/register/seats` confirm & pay, 10-min hold, countdown | ✅ code / ⚠️ runtime | Calls `/api/pricing`, `/api/holds`, `/api/holds/current`; all 500 in prod (DB) |
| Discount codes | ✅ | `CheckoutForm` → `/api/discount/validate`; applied in hold |
| Turnstile bot check | ✅ | Real site key locally, in Vercel env |
| Razorpay order + popup + verify + webhook | ✅ code / ⚠️ business | Test keys only. The 4 Dec KonfHub spec says Razorpay will **not** process event-ticket payments; nothing replaces it yet |
| Confirmation page, ticket page `/booking/[token]` | ✅ | QR, pass PNG, invoice PDF all wired |
| Ticket email (Resend + outbox) | ⚠️ | Code wired; local key is `test`, `EMAIL_FROM` is `example.com` → no real email locally. Production values unknown |
| Find booking `/booking/find` | ✅ | → `/api/booking/lookup` |

### Guest accounts

| Feature | State | Notes |
|---|---|---|
| Sign-in (Google + 6-digit email code, Supabase) | ⚠️ | Wired, but the Supabase project is gone, so sign-in cannot work anywhere |
| `/my-bookings` (list, resend, finish paying) | ⚠️ | Wired; depends on sign-in. Bookings matched by email |
| Sign-out | ✅ | `/api/auth/sign-out` |

### Gate and staff

| Feature | State | Notes |
|---|---|---|
| Admin/scanner login (argon2, own sessions) | ✅ code / ⚠️ runtime | Independent of Supabase Auth, but needs the DB |
| `/scan` camera QR scanner | ⚠️ | **Camera blocked on prod**: `Permissions-Policy: camera=()`. Fixed to `camera=(self)` in the uncommitted `next.config.ts` |
| Scan search, manual check-in | ✅ | `/api/scan/search`, `/api/scan/checkin` |
| Admin dashboard, CSV export | ✅ | |
| Bookings list/detail, cancel & refund, resend | ✅ | |
| Seats admin, comps, cash sale | ✅ | |
| Seat designer | ✅ | |
| Tiers & prices | ✅ | |
| Check-ins dashboard, audit log | ✅ | |

### Background jobs

| Job | State | Notes |
|---|---|---|
| `/api/cron/cleanup`, `/reconcile`, `/outbox` | ⚠️ | Code wired and tested. No Vercel crons (Hobby plan); relies on an external scheduler (cron-job.org) — not verifiable from the repo |
| Razorpay webhook `/api/webhooks/razorpay` | ⚠️ | Wired; needs the webhook registered in the Razorpay dashboard |

### Test-only routes

`/api/dev/fake-pay` and `/api/dev/guest-sign-in` return 404 unless `PAYMENT_GATEWAY=fake` / `GUEST_AUTH=fake`. Correctly fenced.

### Designed but not built

| Spec | State |
|---|---|
| `2026-12-04-konfhub-payments-design.md` — replace Razorpay with embedded KonfHub checkout + webhook | ❌ Draft, nothing in code |
| `2026-11-06-self-hosted-guest-auth-design.md` — replace Supabase Auth with own OTP/Google | ❌ Not built; app still uses Supabase Auth |
| Memory notes: "Tickets" showcase page, poster-style tickets | ❌ Left out on purpose in the Oct 29 redesign |

## Uncommitted changes (working tree)

1. **`src/server/guestAuth/getGuest.ts` + `src/proxy.ts` — security fix.** The committed (and deployed) code trusts `x-guest-user-id` / `x-guest-user-email` request headers. Routes outside the proxy matcher (for example `/api/my-bookings/[id]/resend`) receive whatever headers the client sends, so a caller can act as any email. The working-tree change removes the headers and always verifies with Supabase. Tests pass. **Commit and deploy.**
2. **`next.config.ts` — `camera=(self)`.** Without it the gate scanner cannot open the camera. **Commit and deploy.**

## Content leftovers

- `[PARKING INFO]` — `src/components/landing/Sections.tsx:71`
- `[PHOTO 1]`, `[PHOTO 2]`, `[PHOTO 3]` — `src/components/lineup/LineupHero.tsx:320-323`
- Event details in `src/lib/event.ts` are now real (26 Jan 2027, St. Michael's Parish Hall, Vazhakkala, ₹500, gates 5:30 pm).
- `src/lib/utils.ts` is not imported anywhere (harmless).

## What to do, in order

1. **Database + auth:** create a new Supabase project (or point at another Postgres), run `npm run db:migrate`, seed seats and tiers, create admin/scanner users, set the new `DATABASE_URL` + `NEXT_PUBLIC_SUPABASE_*` in `.env.local` and in Vercel, and redo the Supabase Auth setup (LAUNCH_CHECKLIST §3a). Or decide to build the self-hosted auth spec first and only replace the database.
2. **Commit + deploy** the two uncommitted fixes.
3. **Upgrade Next** to a patched 16.4.x/16.5 and run `npm audit fix`.
4. **Payments:** decide on KonfHub (spec ready, needs approval) vs. keeping Razorpay. Until then the site cannot take real money.
5. **Email:** real Resend key + verified domain for `EMAIL_FROM`.
6. Fill in the parking and photo placeholders; confirm the external cron scheduler is calling the three cron URLs.
7. Before launch: Playwright run, ₹1 live rehearsal, venue-network scan test (LAUNCH_CHECKLIST §7).
