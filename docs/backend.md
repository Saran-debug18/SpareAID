# SpareAid backend foundation

This milestone adds a PostgreSQL schema, a Prisma client, server-side validation
and five API routes. The existing pages and the landing page are unchanged.

## Matching engine (phase 1)

The deterministic bearing matching engine lives in `src/lib/matching/`. It is
pure TypeScript and has no Prisma or API dependency. Read
[docs/matching.md](./matching.md) for the parser, the tiers and the limits.

## Request-to-match integration

The engine is now called by `src/lib/matching-service/` through an explicit
adapter, exposed at `GET` and `POST /api/requests/[id]/matches`, and shown on
`/requests/[id]/matches`. Read
[docs/matching-integration.md](./matching-integration.md) for the adapter
mapping, the response shape, the T3 gate and the tests.

## What this milestone does NOT include

- No authentication or authorization. See the warning below.
- No Telegram integration.
- No AI text extraction.
- No matching engine changes. The matching engine stays independent of Prisma.
- No reservation lifecycle jobs (expiry, release, completion).
- No manufacturer cross-reference evidence. Do not add fictional equivalence
  records to the database.
- No real user authentication. Holder registration is guarded by an optional
  shared admin token; see the security warning.

## Requirements

- Node.js 22 or newer.
- A PostgreSQL 14 or newer server, for example a Supabase project.

No PostgreSQL server is reachable from the machine that built this milestone.
The migration was generated but **not applied**, and no real read or write has
been tested against a live database. See "Migration status" below.

## 1. Environment

Copy the example file and set the two connection strings:

```bash
cp .env.example .env
```

```dotenv
# Runtime connection (Supabase pooler, port 6543)
DATABASE_URL="postgresql://postgres.PROJECT_REF:PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1"
# Migration connection (Supabase direct host, port 5432)
DIRECT_URL="postgresql://postgres:PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres"
```

`.env` is ignored by Git. `.env.example` holds placeholders only. Never commit a
real password.

`src/lib/env.ts` validates `DATABASE_URL` with Zod on first use. A missing or
malformed value gives HTTP 503 with a short message. `DIRECT_URL` is optional at
runtime. Values are never logged or returned to a client.

Why two URLs:

- `DATABASE_URL` is used by the app. The Supabase pooler keeps many function
  instances on few database connections.
- `DIRECT_URL` is used by Prisma Migrate. Schema changes cannot go through the
  transaction pooler.
- `prisma/schema.prisma` declares both (`url` and `directUrl`).
- `npm run db:*` runs `scripts/prisma.mjs`. That wrapper copies `DATABASE_URL`
  into `DIRECT_URL` when the variable is missing, so `prisma generate` still
  works on a build machine without a direct connection.

## 2. Supabase setup (manual steps)

1. Create a project at https://supabase.com/dashboard.
2. Open **Project Settings -> Database -> Connection string**.
3. Copy the **Connection pooling** string (port `6543`) into `DATABASE_URL`. Add
   `?pgbouncer=true&connection_limit=1` if the string does not include it.
4. Copy the **Direct connection** string (port `5432`) into `DIRECT_URL`.
5. Put both values in `.env`. Do not paste them into chat, a commit or a ticket.
6. Run `npm run db:check`, then `npm run db:migrate:deploy`.
7. Start the app and run `npm run test:api`.

If the database password contains special characters, encode it in the URL.

## 3. Connection test

```bash
npm run db:check
```

The script:

- loads `.env` and checks both variables are present and well formed;
- connects with `DATABASE_URL` and runs a real `SELECT`;
- connects with `DIRECT_URL` when it differs;
- lists the SpareAid tables and the `_prisma_migrations` rows;
- prints the host, port and database, with the password masked;
- warns when `DATABASE_URL` uses port 6543 without `pgbouncer=true`;
- gives a hint for `P1000`, `P1001`, `P1002`, `P1017` and `42P05`;
- exits with code 1 when a connection or a check fails.

It never prints a password or a full connection string.

## 4. API integration tests

```bash
npm run dev          # terminal 1
npm run test:api     # terminal 2
```

The tests use Node's built-in test runner. They need a real server and a real
database. They:

- call `GET /api/health` and expect a connected database;
- create an inventory item and read it back;
- create a spare request and read it back;
- check the audit rows for both writes;
- send a duplicate inventory item and expect 409 with no extra audit row;
- send an invalid body and expect 422.

The tests call `http://localhost:3000` by default. If the server uses another
port, set `TEST_BASE_URL`. Next.js uses port 3000 unless it is busy. When it is
busy, Next.js starts on a free port and prints it, for example `59429`. Copy the
port from that line:

```bash
# Git Bash, bash, zsh
TEST_BASE_URL=http://localhost:59429 npm run test:api
```

```powershell
# PowerShell
$env:TEST_BASE_URL="http://localhost:59429"; npm run test:api
```

`API_BASE_URL` is still read as an older name for the same setting. When no
server answers, the test stops at once and prints the URL it tried, instead of
failing every test with its own network error.

The tests create a holder named
`TST-*`, then delete the rows they created. Do not run them against production.

Every write route runs the record insert and the `AuditLog` insert in one
Prisma transaction, so a failed write leaves no audit row.

## 2. Install and generate

```bash
npm install
npx prisma generate
```

`npm run db:generate` runs the same command.

## 3. Create the database and apply the migration

Create an empty database first, for example:

```bash
createdb -U postgres spareaid
```

Apply the migration:

```bash
npx prisma migrate deploy
```

For local schema changes during development use:

```bash
npx prisma migrate dev --name <change_name>
```

Other useful commands:

| Command | Purpose |
| --- | --- |
| `npm run db:validate` | Validate `prisma/schema.prisma` |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | Create and apply a development migration |
| `npm run db:migrate:deploy` | Apply committed migrations |
| `npm run db:status` | Show migration status |
| `npm run db:studio` | Open Prisma Studio |
| `npm run db:check` | Test runtime and migration connections |
| `npm run test:api` | Run API integration tests |

## 4. Run the app

```bash
npm run dev
```

The inventory, requests and matches pages read the database through the API.
The dashboard, verification, reservations, activity and settings pages are
still demo-only.

## Migration status

The migration file exists at:

`prisma/migrations/20261213090000_init/migration.sql`

It contains every table, enum, unique constraint, index, foreign key and a set of
PostgreSQL `CHECK` constraints. The `CHECK` constraints are not represented in
`prisma/schema.prisma`; PostgreSQL enforces them, and the API checks the same
rules in Zod.

**Status: applied.** Both migrations are applied to the Supabase project used
for development: `20261213090000_init` and
`20261214120000_matching_dimensions` (nullable `boreMm`, `outerDiameterMm` and
`widthMm` on `InventoryItem` and `SpareRequest`, with positive-value checks).
`npm run db:status` reports the schema as up to date.

```bash
npm run db:check
npm run db:migrate:deploy
```

Do not run `prisma migrate reset` against Supabase. It deletes all data.

## Schema summary

| Model | Purpose | Key constraints |
| --- | --- | --- |
| `User` | Account record | Unique `email`; optional unique `holderId`; role enum |
| `Holder` | Company or site that stores parts | Unique `code`; country, latitude, longitude |
| `InventoryItem` | Stock record at one holder | Unique `(holderId, normalizedDesignation, manufacturer, condition)`; recorded, confirmed and reserved quantity; freshness fields |
| `SpareRequest` | Missing-part request | Unique `reference`; quantity > 0; lifecycle enum |
| `VerificationRequest` | Physical check sent to one holder | Unique `(requestId, holderId)`; expiry timestamp; response fields |
| `Reservation` | Time-limited hold on stock | `expiresAt`, `holdMinutes`, status enum |
| `AuditLog` | Append-only event record | Indexed by entity and time; optional actor |

Inventory quantities are separate on purpose:

- `recordedQuantity`: what the holder last wrote.
- `confirmedQuantity`: what a person physically checked.
- `reservedQuantity`: held by active reservations.
- `availableQuantity` is calculated as `confirmedQuantity - reservedQuantity` in
  API responses and is not stored.

Freshness fields:

- `recordedAt`: when the quantity was recorded.
- `lastVerifiedAt`, `lastVerifiedBy`: the last physical check.

## API

All routes use the Node.js runtime and are dynamic. All return JSON.

### Response shape

```json
{ "data": { }, "error": null, "meta": null }
```

```json
{
  "data": null,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains invalid fields.",
    "details": [{ "path": "quantity", "message": "Quantity must be 1 or more." }]
  },
  "meta": null
}
```

| Status | When |
| --- | --- |
| 200 | Read succeeded |
| 201 | Record created |
| 400 | Body is not valid JSON |
| 404 | Holder or record not found |
| 409 | Unique conflict or inactive holder |
| 422 | Zod validation failed |
| 503 | Database unreachable or environment not configured |
| 500 | Unexpected error |

### Endpoints

| Method | Path | Body / query | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | none | Runs `SELECT 1`. 200 when the database answers, 503 when it does not. |
| GET | `/api/inventory` | `holderId`, `holderCode`, `designation`, `search`, `condition`, `needsCheck=true`, `staleAfterDays`, `page`, `pageSize` | Paginated list with holder summary, `availableQuantity` and `freshness`. |
| POST | `/api/inventory` | `holderId` or `holderCode`, `designation`, `manufacturer`, optional part number, description, condition, bin, quantities, `lastVerifiedAt`, `lastVerifiedBy`, optional `boreMm`, `outerDiameterMm`, `widthMm` | Creates the record and an audit log row in one transaction. 404 for a missing holder, 409 for an inactive holder. |
| GET | `/api/inventory/[id]` | none | One record with holder summary, `availableQuantity` and `freshness`. |
| PATCH | `/api/inventory/[id]` | Any subset of the create fields except the holder. At least one field is required. | Edits quantity, condition, dimensions and other fields. Reserved cannot exceed confirmed in the merged record. An inactive holder cannot be edited. Writes `inventory.updated` and, for a physical check, `inventory.verified` audit rows. |
| GET | `/api/holders` | none | Public holder list for pickers. Never returns contact details, coordinates or notes. |
| POST | `/api/holders` | `code` (AA-0000), `name`, optional contact fields, area, city, country, coordinates, notes. Header `x-admin-token` | Administrative registration. Closed (503) until `ADMIN_TOKEN` is set in the server environment; 401 for a wrong token. Writes a `holder.registered` audit row. |
| GET | `/api/requests` | `status`, `urgency`, `designation`, `requesterEmail`, `page`, `pageSize` | Paginated list with requester and counts. |
| POST | `/api/requests` | `designation`, `quantity`, `urgency`, `requesterEmail`, optional manufacturer, line, notes, `neededBy`, `requesterName`, optional `boreMm`, `outerDiameterMm`, `widthMm` | Creates the request and an audit log row. Status starts at `SOURCING`. Does not run matching. |
| GET | `/api/requests/[id]/matches` | `staleAfterDays` (1–3650, default 90) | Runs MA-1.2 on eligible stock. Returns T1/T2, T3 pending acknowledgement, T4 and rejected groups. Never reserves stock. |
| POST | `/api/requests/[id]/matches` | `{ acknowledged: true, note? }` | Records the T3 acknowledgement in `AuditLog` and returns the T3 candidates as ranked. |

### Validation

Zod schemas live in `src/lib/validation/`:

- `holderRegistrationSchema`
- `inventoryCreateSchema`, `inventoryUpdateSchema`, `inventoryQuerySchema`
- `spareRequestCreateSchema`, `requestQuerySchema`

All bodies are validated on the server. Unknown body keys are rejected. All
query parameters are validated too.

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| 503 with "The API is not configured" | `DATABASE_URL` is missing or malformed. Fix `.env` and restart. |
| 503 with "The database is not reachable" | Wrong host or port, network blocked, or the Supabase project is paused. Run `npm run db:check`. |
| 503 with "rejected the connection" | Wrong password or user. Fix the URL. Do not post the value. |
| `P1017` or dropped connections | Runtime URL points at the direct port. Use the pooler URL. |
| `P2010` with `42P05: prepared statement "s0" already exists` | The transaction pooler (port 6543) shares connections and cannot keep named prepared statements. Add `?pgbouncer=true&connection_limit=1` to `DATABASE_URL`. Keep only one `DATABASE_URL` line in `.env`. |
| `P2021` table does not exist | The migration is not applied. Run `npm run db:migrate:deploy`. |
| Migration fails through the pooler | `DIRECT_URL` is missing. Set the direct connection string. |
| `prisma generate` fails on a build host | `DIRECT_URL` is missing. The `db:*` scripts fall back to `DATABASE_URL`; run them, not `npx prisma` directly. |

## Security warning: not production-ready

**Do not expose these endpoints until authentication and authorization exist.**

- No session, token or identity check exists on the inventory, request and
  matching routes. Every route except holder registration is public.
- Holder registration (`POST /api/holders`) is an administrative write. It
  requires the `ADMIN_TOKEN` server environment variable (16 or more
  characters) and the same value in the `x-admin-token` header, compared in
  constant time. Without the variable the route returns 503. This is a shared
  secret, not a user identity, and it is not a replacement for authentication.
- `POST /api/requests` resolves the requester from the `requesterEmail` field in
  the body. Any caller can claim any email. This is a placeholder for the
  authenticated session, not authentication.
- `GET /api/inventory` returns stock for every holder. A real version must limit
  results to the caller's holder scope.
- `POST /api/inventory` accepts any holder id or code. A real version must check
  that the caller belongs to that holder.
- There is no rate limit, request size limit, CSRF protection or audit of the
  caller's identity.

`AuditLog.actorId` is null for inventory writes because no authenticated actor
exists yet.

## Frontend status

These parts read the database through the API and have no demo fallback:

- `/inventory` — live list, search, holder and condition filters, needs-check
  filter, create and edit forms, holder registration panel.
- `/requests` — live register with stored dimensions.
- `/requests/new` — real request creation with optional dimensions.
- `/requests/[id]/matches` — live MA-1.2 results with stored dimensions.
  It has no demo fallback.

These parts still use fixed demo data and do not read the database:

- Dashboard metrics, verification feed, inventory snapshot and sourcing chart
  (`lib/spareaid-data.ts`).
- Verification console and transcripts.
- Inventory import placeholders (Excel, paste). Manual entry is now real.
- Reservations, activity log and settings.
