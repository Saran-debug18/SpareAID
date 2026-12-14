# Request-to-match integration (MA-1.2)

This milestone connects the approved MA-1.2 bearing classifier to the real
database, the API and the `/requests/[id]/matches` page. The engine in
`src/lib/matching/` is unchanged: it stays pure, deterministic and free of
Prisma, HTTP and React.

## 1. Data flow

```
SpareRequest row ─┐
                  ├─ prisma-repository.ts ─ adapter.ts ─ matchRequest() ─ dto.ts ─ route.ts ─ page.tsx
InventoryItem rows┘        (SQL)              (mapping)     (MA-1.2)      (shape)   (HTTP)   (React)
```

| File | Role |
| --- | --- |
| `src/lib/matching-service/repository.ts` | Port: `findRequest`, `listInventoryForMatching`, `countInactiveHolderInventory`, `recordAcknowledgement` |
| `src/lib/matching-service/prisma-repository.ts` | Prisma implementation and the privacy `select` |
| `src/lib/matching-service/adapter.ts` | Database row to engine input, engine result to DTO |
| `src/lib/matching-service/service.ts` | Eligibility, stale policy, ranking, T3 gate, audit write |
| `src/lib/matching-service/dto.ts` | Response types shared by the route and the page |
| `app/api/requests/[id]/matches/route.ts` | `GET` and `POST` handlers |
| `components/matching/*` | Match cards, comparison table, T3 gate, T4 list, rejected list |

The service takes a repository, so the tests run it with a fake repository and
no database.

## 2. Adapter design

The adapter is the only place that knows both shapes. It never invents a value.

| Database column | Engine input | Rule |
| --- | --- | --- |
| `InventoryItem.designation` | `designation` | Used as written |
| `InventoryItem.boreMm` | `boreMm` | `NULL` becomes "not stated" |
| `InventoryItem.outerDiameterMm` | `outerDiameterMm` | `NULL` becomes "not stated" |
| `InventoryItem.widthMm` | `widthMm` | `NULL` becomes "not stated" |
| `SpareRequest.designation` | `designation` | Used as written |
| `SpareRequest.boreMm` / `outerDiameterMm` / `widthMm` | same names | `NULL` becomes "not stated" |

Consequences, on purpose:

- A missing dimension is not filled from a table, a convention or a guess. The
  engine then returns T4 for that candidate, with the missing attribute named.
- A request without stated dimensions cannot produce T1, T2 or T3. The demo
  request form does not collect dimensions yet, so its requests show T4 only.
  This is a limitation of the data, not of the classifier.
- The engine derives seal, clearance, cage and other suffixes from the
  designation text. The adapter passes the text through and does not duplicate
  that parsing.
- Cross-reference evidence is not stored yet. The service passes an empty
  evidence list, so T2 is never produced from a guess.

The response keeps the engine's own comparison rows and adds a provenance state
per attribute: `stated`, `derived`, `convention` or `not-stated`. The dashboard
prints that state in the `SOURCE` column.

## 3. Endpoint

### `GET /api/requests/[id]/matches`

Query: `staleAfterDays` (integer 1–3650, default 90).

```json
{
  "data": {
    "request": {
      "id": "cmx…",
      "reference": "SR-429A261E",
      "designation": "6205-2RS",
      "quantity": 4,
      "urgency": "LINE_STOPPED",
      "dimensions": { "boreMm": 25, "outerDiameterMm": 52, "widthMm": 15 }
    },
    "tiers": {
      "matches": [],
      "pendingAcknowledgement": [],
      "unverified": [],
      "rejected": []
    },
    "counts": {
      "eligibleInventory": 7,
      "matches": 2,
      "pendingAcknowledgement": 2,
      "unverified": 2,
      "rejected": 1,
      "stale": 1,
      "excludedUnavailable": 1,
      "excludedInactiveHolder": 0
    },
    "policy": {
      "ruleSetVersion": "MA-1.2",
      "staleAfterDays": 90,
      "t3RequiresAcknowledgement": true,
      "crossReferenceEvidenceAvailable": false
    }
  },
  "error": null,
  "meta": {
    "ruleSetVersion": "MA-1.2",
    "staleAfterDays": 90,
    "t3RequiresAcknowledgement": true
  }
}
```

Each candidate carries `inventoryItemId`, `holderId`, `holderCode`,
`holderName`, `area`, `city`, `country`, `designation`, `parsedDesignation`,
`tier`, `rank`, `reason` (`code`, `summary`, `detail`), `comparisons`,
`provenance`, `differences`, `missing`, `requiresAcknowledgement`,
`acknowledgement`, `availability` (`confirmedQuantity`, `reservedQuantity`,
`availableQuantity`, `condition`) and `freshness` (`lastVerifiedAt`, `ageDays`,
`stale`, `confirmedAvailability`).

`rank` is a number for T1, T2 and acknowledged T3, and `null` for T4 and
rejected candidates. T4 and rejected candidates are never ranked.

### `POST /api/requests/[id]/matches`

Body: `{ "acknowledged": true, "note": "optional" }`. The schema is strict and
requires the literal `true`.

The handler re-runs the match, records one `AuditLog` row
(`request.matches.acknowledged`) with the candidate ids and the acknowledging
email, and returns the same shape with the T3 candidates moved into
`tiers.matches`. No stock is reserved and no holder is contacted.

### Errors

| Status | Code | When |
| --- | --- | --- |
| 422 | `VALIDATION_ERROR` | Bad id, bad query, bad body |
| 404 | `NOT_FOUND` | The request id does not exist |
| 503 | `DATABASE_UNAVAILABLE` | The database is unreachable |
| 500 | `INTERNAL_ERROR` | Unexpected failure |

## 4. Eligibility and freshness

A record is eligible when:

- its holder is active;
- its designation is not empty;
- `confirmedQuantity - reservedQuantity > 0`.

A record is stale when `lastVerifiedAt` is `NULL` or older than
`staleAfterDays`. Stale records are still returned, with
`freshness.confirmedAvailability: false` and a "needs check" label. The page
never presents stale stock as physically confirmed.

Excluded counts are returned so the page can explain an empty result.

## 5. T3 acknowledgement

T3 candidates stay in `tiers.pendingAcknowledgement` until an engineer sends
`POST` with `acknowledged: true`. The page shows the differences first, then the
button. The acknowledgement is recorded in `AuditLog` with the requester email
as `acknowledgedBy` (there is no authentication yet) and the candidate ids.

A later `GET` reads the latest acknowledgement row for the request, so an
accepted T3 stays accepted after a reload. The page never shows an accepted
state from the checkbox alone: the state comes from the server response.

## 6. Privacy boundary

The Prisma `select` in `prisma-repository.ts` is the boundary. It never reads
`contactName`, `contactEmail`, `phone`, `latitude`, `longitude`, `binLocation`
or `lastVerifiedBy`. The API test asserts that none of those strings appear in
the response body.

## 7. Dashboard

`/requests/[id]/matches` fetches the API route on the server, with the origin
from `headers()`. It has no demo fallback: an API failure shows an error panel
with a retry link.

- T1 and T2 render as ranked cards with the comparison table and provenance.
- T3 renders behind the acknowledgement gate.
- T4 is collapsed under "Investigation" and is never ranked.
- Rejected candidates are listed separately with the rejection reason.
- Stale records show "needs check" and "not confirmed".
- Empty results show the excluded counts and a short explanation.
- Filters: minimum quantity and "new or refurbished".

## 8. Tests

```bash
npm run test:matching-service   # service, fake repository, no database
npm run test:api:matching       # real server, real database
```

`tests/matching-service/service.test.ts` covers exact match, different base,
seal mismatch, clearance mismatch, unknown suffix, missing information, T2
without evidence, T3 with and without acknowledgement, a stored acknowledgement
on a later read, stale stock, unavailable stock, empty inventory, invalid id,
missing request and a failing repository.

`tests/api.matching.test.mjs` seeds a holder, a user, eight stock records and
three requests, then checks the HTTP contract, the privacy fields, the audit
row, the 422/404 paths, that a read writes nothing, that no reservation is
created, and that dimensions are stored by the write routes. It deletes every
row it created.

## 9. Limitations

- Requests need stated dimensions for T1–T3. The request form does not collect
  them yet.
- No cross-reference evidence table exists, so T2 is always empty.
- No authentication: the acknowledging email comes from the request record.
- The request list and the request form still use demo data
  (`lib/spareaid-data.ts`).
- Staleness is a policy value, not a physical check.
- T1 means the stated attributes agree. It is not a physical
  interchangeability check.
