# Inventory management and spare-request creation

This milestone connects the inventory and request UI to PostgreSQL through the
API. No demo data is used on those pages, and no request falls back to a local
snapshot when the database cannot be reached.

## Workflows

### Inventory (`/inventory`)

1. The page loads `GET /api/inventory?page=1&pageSize=100` and
   `GET /api/holders` on the server. A failed load shows an error state.
2. The browser can search (designation, manufacturer, part number, holder
   code), filter by holder, by condition, and by "needs a physical check".
3. Each row shows the holder, the designation, the recorded quantity, the
   confirmed quantity, the reserved quantity and the derived available
   quantity, the condition, the verification state (checked date, or
   holder-reported only), a stale mark, and the stored dimensions.
4. "Add a stock record" and "Edit" open a form that posts to
   `POST /api/inventory` or `PATCH /api/inventory/[id]`. The form sends three
   separate quantities. Leaving dimensions empty means "not stated"; the
   fields are omitted, never sent as null. A "physically checked just now"
   checkbox records `lastVerifiedAt` and writes an `inventory.verified`
   audit row; without it the record stays holder-reported.
5. Edit buttons are disabled for inactive holders, and the API returns 409
   for such writes.

### Holder registration (`/inventory` panel and scrolling panel)

`POST /api/holders` is an administrative write:

- It needs `ADMIN_TOKEN` (16 or more characters) in the server environment
  and the same value in the `x-admin-token` header.
- Without `ADMIN_TOKEN` the route returns 503. With a wrong token it returns
  401. This is a shared secret, not user authentication and not identity
  verification.
- Success writes a `holder.registered` audit row and the new holder can take
  stock at once.
- `GET /api/holders` returns only id, code, name, area, city, country, active
  flag, created date and an inventory count. Private contact fields,
  coordinates and notes are never returned.

### Spare request (`/requests/new`)

1. The form posts to `POST /api/requests` and redirects to
   `/requests/{id}/matches` on success.
2. Bore, outer diameter and width in millimetres are optional. Empty means
   "not stated" and is stored as NULL. Nothing is guessed.
3. The form explains that a candidate that needs a missing dimension cannot
   reach T1 and may be T4.
4. Server validation errors come back as field messages.

### Request register (`/requests`)

`GET /api/requests` rows with designation, manufacturer, stored dimensions
(or "Not stated"), quantity, urgency, status and dates. Open a request to
run the real MA-1.2 matching API.

### Matches (`/requests/[id]/matches`)

Unchanged service behaviour. The page now also shows the request dimensions
exactly as stored, with "Not stated" for each missing value.

## Freshness and the shared shape

`src/lib/inventory-shared.ts` holds one Prisma select, the stale rule (never
checked, or checked more than 90 days ago) and the response mapper. The list,
create, detail and PATCH routes use the same shape, so `availableQuantity`
and `freshness` are identical everywhere. The mapper also derives the
"verified recently" state: a physical check inside the stale window backs
the confirmed quantity; holder-reported stock never shows as verified.

## Server-side rules

- Quantities cannot be negative.
- Reserved cannot exceed confirmed — on create, and on PATCH against the
  merged record.
- A missing holder returns 404. An inactive holder cannot add or confirm
  stock (409).
- `lastVerifiedAt` cannot be in the future.
- Every write runs in one transaction with its audit row:
  `inventory.created`, `inventory.updated`, `inventory.verified`,
  `holder.registered`, `request.created`, `request.matches.acknowledged`.
- PostgreSQL CHECK constraints back the same quantity rules.

## Tests (all against the real database)

`tests/api.inventory-workflow.test.mjs` (`npm run test:api:workflow`) starts
its own holders and stock, writes through the API, reads back through the
API and the database, then removes every row it created. It covers:

- holder registration refused without a valid token setup (401 or 503, never
  201), and — when `ADMIN_TOKEN` is set — registration, audit row, and
  immediate stock creation;
- inventory create with dimensions, derived available quantity, stale and
  holder-reported freshness;
- list filters (holder, search, condition, needs-check) and the absence of
  private fields;
- invalid dimensions and quantities (422), missing holder (404), inactive
  holder (409);
- PATCH edit of quantity and condition, physical check clearing the stale
  mark, merged reserved-over-confirmed rejection, negative quantity, future
  check date, missing record (404), inactive holder (409), audit rows;
- request creation with dimensions, invalid request dimensions, and
  immediate matching: the new stock record returns as a T1 candidate with no
  reservation created; a request without dimensions cannot reach T1.

`tests/api-errors.test.ts` (`npm run test:api-errors`) is a pure unit test of
`failureForError`: Prisma codes map to 409, 404 and 503, an environment
failure is 503, and an unknown error is a generic 500.

Latest run (dev server against the Supabase project, December 2026):
`test:api:workflow` 20 passed, 0 skipped, 0 failed — including the
token-registration test, run with `ADMIN_TOKEN` set in the server
environment and the same value passed to the test process. When
`ADMIN_TOKEN` is not set, that one test is skipped and the refusal path
(401 or 503, never 201) is still covered. A separate direct check confirmed:
no token gives 401, a wrong token gives 401, the right token creates the
holder (201); the test holder was then removed. `test:api-errors` 6/6;
`test:api` 7/7; `test:api:matching` 16/16; `test:matching` 20/20;
`test:matching:heldout` 20/20; `test:matching:attributes` 13/13;
`test:matching:audit` 39/39; `test:matching-service` 21/21; `eval:matching`
exact on every tier with no false positives or negatives. TypeScript and
`next build` exit 0.

## Superseded by the auth milestone

The gaps listed here applied to the inventory/requests milestone. Supabase Auth
and role scoping now close the authentication, requester-identity and holder
scoping gaps. See [docs/auth-security.md](./auth-security.md).

Remaining gaps after the auth milestone:

- The Excel and paste import placeholders still do nothing. Manual entry is
  real.
- The dashboard, verification, reservations and activity pages still show
  demo data (they are behind the signed-in console layout).
- Supabase Auth's built-in email sender is rate-limited. Configure custom SMTP
  before inviting many users.
