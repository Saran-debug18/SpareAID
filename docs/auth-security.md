# SpareAid authentication and authorization

This milestone adds real authentication with Supabase Auth and role-based
authorization on every API route and console page. It preserves the MA-1.2
matching engine, the frozen commit `83458ba`, the baseline `0b16870` and all
existing inventory, request and audit rows.

## Architecture

- **Identity provider:** Supabase Auth (email + password). Passwords and
  sessions stay in Supabase Auth. The Prisma `User` table has no password,
  secret or token column.
- **SSR client:** `@supabase/ssr` (`src/lib/supabase/server.ts` and
  `src/lib/supabase/middleware.ts`) stores the session in cookies. Cookies are
  `HttpOnly`-independent Supabase SSR cookies with `sameSite=lax`, `path=/` and
  `secure` in production (`NODE_ENV=production`, so local HTTP works).
- **Session validation:** every server check calls `auth.getUser()` against
  Supabase Auth. `getSession()` is never used for authorization.
- **Middleware (`middleware.ts`):** refreshes the session cookie on each
  request and redirects unauthenticated console pages to
  `/login?next=<path>`. It does not decide roles. API routes enforce their own
  session and role checks, which also lets automation use `ADMIN_TOKEN` on
  administrative routes.
- **Console layout (`app/(app)/layout.tsx`):** calls `requirePageUser()` on the
  server, so an unauthenticated request cannot render a protected page even if
  middleware is bypassed.
- **Identity mapping:** `User.authUserId` (UUID, unique) points to
  `auth.users.id` in Supabase. `User.role` and `User.holderId` are read from
  PostgreSQL on each request, never from the token metadata or request body.
  A HOLDER account is linked to exactly one holder (`User.holderId` is unique).
- **Profile creation:** `/api/auth/register` creates the Supabase Auth user and
  an ENGINEER profile. A confirmed Auth user without a profile gets an ENGINEER
  profile on first sign-in. Roles are never taken from user-supplied metadata.
- **Service-role key:** never imported by application code and never exposed
  to the browser. `.env` holds it under `SUPABASE_SERVICE_ROLE_KEY` only for the
  live test helper to create and remove confirmed test accounts. `.env.example`
  marks it server-only and optional.

### Auth endpoints

| Route | Purpose |
| --- | --- |
| `POST /api/auth/register` | Validate name/email/password, create Supabase Auth user, create ENGINEER profile. Always ENGINEER; holder linking is administrative. |
| `POST /api/auth/login` | `signInWithPassword`; sets session cookies; returns only public profile fields. |
| `POST /api/auth/logout` | Ends the local Supabase Auth session and clears cookies. |

### Account linking (administrative)

| Route | Purpose |
| --- | --- |
| `POST /api/admin/users` | Assign `role` to an existing account by email. HOLDER requires an existing `holderCode`. Requires `x-admin-token` or an authenticated ADMIN session. Writes a `user.role.assigned` audit row. |

## Database changes

Migration: `prisma/migrations/20261216120000_auth_identity/migration.sql`.

- `User.authUserId UUID NULL` + unique index `User_authUserId_key`.
- Check constraint `User_holder_role_check`: a HOLDER account must have a
  `holderId`; any other role must have `holderId IS NULL`.
- `User.email` stays unique; `User.holderId` stays unique (one holder ↔ at most
  one holder account).
- No table was dropped or recreated. No existing row was changed. The
  pre-migration row counts were 1 user, 1 holder, 8 inventory items and 1
  request; they were identical after the migration.
- The migration was applied to the live Supabase database with
  `npm run db:migrate:deploy`.

## Role permissions

| Route | No session | ENGINEER | HOLDER | ADMIN |
| --- | --- | --- | --- | --- |
| `GET /api/health` | 200 | 200 | 200 | 200 |
| `GET /api/inventory`, `GET /api/inventory/[id]` | 401 | 403 | Own holder only; foreign item 403 | All records (read-only) |
| `POST /api/inventory` | 401 | 403 | Own holder only; other holder id/code 403 | 403 |
| `PATCH /api/inventory/[id]` | 401 | 403 | Own holder only; foreign item 403 | 403 |
| `GET /api/holders` | 401 | 403 | Own holder only, public fields | All holders, public fields |
| `POST /api/holders` | 401/503 | 403 | 403 | 201 with ADMIN session or valid `x-admin-token` |
| `GET /api/requests` | 401 | Own requests only; foreign email filter 403 | 403 | All requests |
| `POST /api/requests` | 401 | 201, requester = session user | 403 | 201, requester = session user |
| `GET /api/requests/[id]/matches` | 401 | Own request only; foreign request 403 | 403 | Any request |
| `POST /api/requests/[id]/matches` | 401 | Own request only; foreign request 403 | 403 | Any request |
| `POST /api/admin/users` | 401/503 | 403 | 403 | Allowed with ADMIN session or valid `x-admin-token` |

Other rules:

- `requesterEmail`, `requesterName`, `lastVerifiedBy` and acknowledgement
  identity fields are rejected or ignored; identity comes from the session.
- `lastVerifiedBy` is written from the signed-in holder account name.
- T3 acknowledgement stores the authenticated engineer's email and user id in
  the audit row (`actorId`, `metadata.acknowledgedBy`,
  `metadata.acknowledgedByUserId`).
- Matching responses still exclude holder contact details, coordinates, bin
  locations and the verifier name.
- Inventory audits (`inventory.created`, `inventory.updated`,
  `inventory.verified`), request audits and holder registration audits record
  `actorId` when a user session performed the action.

## Frontend

- `/login` and `/signup` inside `app/(auth)/` use the existing Industrial
  Brutalist / Technical Editorial palette, display font, mono labels, sharp
  borders and safety accent.
- `/signup` explains that new accounts are engineers and holder accounts are
  linked by an administrator. After sign-up it shows a "check your inbox"
  state while email confirmation is required.
- The console layout is protected. The sidebar and topbar show the real name,
  email, role and linked holder code. The profile menu has a working Sign out
  button that calls `/api/auth/logout`.
- Navigation is role-aware: ENGINEER sees Find a Spare / My Requests; HOLDER
  sees Inventory; ADMIN sees both plus holder registration. Unrelated demo
  pages remain reachable behind sign-in and are still labelled as illustrative.
- `/inventory`: holder accounts see and edit only their own holder's stock.
  Administrators see a read-only list and the holder registration panel. Wrong
  roles get an "Not authorized" state.
- `/requests`, `/requests/new`, `/requests/[id]/matches`: engineers see their
  own requests; the request form no longer has email/name fields; holders get
  an unauthorized state; a foreign request match page shows "Not authorized".
- `/settings` shows the real signed-in profile instead of "Demo Engineer".
- Server-side page reads forward the request cookie to the app's own API
  (`src/lib/server-api.ts` and the matches page).

## Security tests and results

All live tests run against the real Next.js server, the real Supabase
PostgreSQL database and real Supabase Auth accounts. Nothing is mocked. Test
accounts are created through the Supabase admin API, signed in through the
application's `/api/auth/login` route, and removed in the cleanup hook.
`tests/helpers/auth.mjs` holds the helper. Two separate engineer accounts
(Engineer Alpha, Engineer Bravo) and two separate holder accounts (Holder
Alpha, Holder Bravo) were used to verify isolation, plus one ADMIN and one
link-target account.

### `npm run test:api:auth` (security suite)

16 tests: **15 passed, 0 failed, 1 skipped**.

Covered and passing:

1. Unauthenticated dashboard → redirect to `/login`.
2. Unauthenticated inventory list/detail/write and holder list → 401.
3. Unauthenticated request create/list/match → 401.
4. Authenticated engineer creates a request owned by the session; forged
   requester fields → 422; audit actor = session user.
5. Engineer B cannot list Engineer A's request, filter by A's email, read A's
   matches, or acknowledge A's request (403/403/403/403). Holder cannot create
   or read requests (403).
6. Holder A creates and reads its own inventory; holder comes from the session;
   verifier name comes from the session; audit actor = holder user.
7. Holder A cannot list by Holder B's code, read/edit B's item, or create stock
   with B's code/id (all 403, no data changed). Engineer and admin cannot edit
   inventory (403). Holder B does not see Holder A's item.
8. Holder registration: no auth (401/503), engineer (403), holder (403), admin
   token (201), ADMIN session (201). Admin account linking: no auth, engineer,
   holder rejected; admin token (200) and ADMIN session (200) succeed with
   audit rows.
9. Invalid/forged session cookie → 401 on API, redirect to login on dashboard.
   Wrong password → 401. Sign-out clears cookies.
10. T3 acknowledgement: candidate is T3 before; engineer B gets 403; forged
    `acknowledgedBy`/email body → 422; engineer A's POST succeeds; stored
    `acknowledgedBy` = Engineer A email; audit actor id and metadata user id =
    Engineer A; exactly one acknowledgement audit row.
12. Holder stock reaches T1 for the engineer's request after sign-in; matching
    response contains no private holder fields, bin location, verifier name,
    password or password-hash column name.

Also passing and not skipped:

- Sign-up validation (weak password → 422, no echo of password).
- Duplicate email → 409 without calling Supabase.
- Sign-up password columns check: `information_schema.columns` for `User` has
  no column containing `password`, `secret` or `token`.

**Skipped (1):** the live sign-up happy path (`POST /api/auth/register` →
201) could not run in this test window because Supabase's built-in
confirmation email sender returned `over_email_send_rate_limit` for the test
domain. The route handled the 429 with a controlled error and created no
profile row; the test verifies that and skips the 201 assertions. Configure
custom SMTP (or reset the email quota) and rerun to exercise the live 201
path.

### Updated existing suites (now authenticated)

- `npm run test:api`: 8 passed, 0 failed (health, unauth write 401, holder
  create/read, duplicate 409, engineer create/read, invalid body 422).
- `npm run test:api:workflow`: 20 passed, 0 failed, 0 skipped (holder
  registration with token, inventory create/filter/validation, edit/audit,
  inactive-holder 409, request dimensions and immediate matching).
- `npm run test:api:matching`: 16 passed, 0 failed (MA-1.2 tiers, freshness,
  privacy, acknowledgement audit, dimensions).

### Unchanged engine and unit suites

- `npm run test:matching-service`: 21 passed.
- `npm run test:matching`: 20 passed.
- `npm run test:matching:heldout`: 20 passed (frozen test untouched).
- `npm run test:matching:attributes`: 13 passed.
- `npm run test:matching:audit`: 39 passed.
- `npm run test:api-errors`: 6 passed.
- `npm run eval:matching`: 35/35 correct, exact on every tier, no false
  positives or negatives.

### Build

- `npm run typecheck`: exit 0.
- `npm run build`: exit 0. The build lists `/login`, `/signup`, `/api/auth/login`,
  `/api/auth/register`, `/api/auth/logout`, `/api/admin/users`, the protected
  console pages and the middleware.

### Rendered page checks (HTTP against the dev server)

- `/login` 200 with email and password fields and a link to `/signup`.
- `/signup` 200 with name, email and password fields and a link to `/login`.
- `/dashboard` without a session → 307 to `/login?next=%2Fdashboard`.
- Signed-in engineer dashboard 200 shows the engineer name and role; the
  sidebar does not include Inventory and includes Find a Spare.
- Signed-in holder dashboard 200 shows the holder name and holder code;
  sidebar includes Inventory and excludes Find a Spare. `/inventory` shows the
  holder, Add record and no admin Register holder panel.
- Engineer opening `/inventory` gets the "Not authorized for this screen"
  state.
- `POST /api/auth/logout` returns 200 with `signedOut: true`.

These are HTML/HTTP checks, not a visual review. The login, signup and profile
menu screens have not been inspected in a real browser by a person.

## Remaining security limitations

- **Not production-ready.** Successful login tests are not a full security
  audit. Before handling real customer data, add rate limiting, request size
  limits, CSRF protection, email verification enforcement, password recovery,
  MFA policy, monitoring and a penetration test.
- **Sign-out is local.** `POST /api/auth/logout` ends the local session and
  clears cookies. A captured access token can remain valid until its Supabase
  JWT expiry unless global sign-out is used.
- **Email confirmation is enabled** on the Supabase project. Users cannot sign
  in until they confirm their email. The built-in email sender is heavily
  rate-limited; configure custom SMTP before inviting users.
- **Self-registration is engineer-only.** Holder accounts and ADMIN accounts
  must be linked by an administrator holding `ADMIN_TOKEN` or an ADMIN session.
  There is no admin UI for account linking yet (API only).
- **`ADMIN_TOKEN` is a shared secret.** It is accepted on administrative
  routes only, but any holder of the token has full admin write access and its
  actions have `actorId = null` in the audit log.
- **Legacy rows:** the existing preview user has `authUserId = null` and cannot
  sign in until linked. A confirmed Supabase Auth user with the same email is
  linked on first sign-in.
- **No database row-level security.** Prisma connects with the database owner,
  so isolation is enforced in application code; RLS is not enabled.
- **Demo placeholder pages** (dashboard, verification, reservations, activity)
  are behind sign-in but still show illustrative data.
