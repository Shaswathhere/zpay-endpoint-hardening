# ZPay — Hardened `POST /v1/payments`

A hardened implementation of ZPay's payment creation endpoint, focused on the
HTTP contract and reliability behaviour: structured errors, idempotent
retries, per-user rate limiting, and backward-compatible request versioning.

Built with **Express.js**. All persistence (users/tokens, transactions,
idempotency cache) is mocked in-memory as described in the assignment brief —
swap the `src/store/*` modules for real DB/Redis clients to productionize.

## Project layout

```
src/
  server.js                 # app bootstrap, global error handlers
  routes/payments.js        # POST /v1/payments handler
  middleware/auth.js        # authenticate + requireRole
  middleware/rateLimit.js   # per-user sliding-window rate limiter
  store/userStore.js        # mock token -> {userId, role} directory
  store/transactionStore.js # mock DB keyed by transaction_ref
  store/idempotencyStore.js # mock idempotency cache
  utils/apiError.js         # structured error response builder
```

## Local setup

Requires Node.js 18+.

```bash
git clone <this-repo-url>
cd zpay-endpoint-hardening
git checkout hardened-contract
npm install
npm start
```

The server listens on `http://localhost:3000` (override with `PORT`).

## Auth (mocked)

There is no real identity provider. `src/store/userStore.js` maps bearer
tokens to users directly:

| Token                | Role     |
|-----------------------|----------|
| `token-admin-1`       | admin    |
| `token-operator-1`    | operator |
| `token-operator-2`    | operator |
| `token-viewer-1`      | viewer   |

Only `operator` and `admin` may call `POST /v1/payments`; `viewer` gets `403`.

## curl examples

### Successful payment

```bash
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-1" \
  -H "Idempotency-Key: order-1234" \
  -d '{"amount": 500, "transaction_ref": "txn_001"}'
```

```json
{"data":{"id":"pay_...","amount":500,"currency":"INR","transaction_ref":"txn_001","status":"succeeded","created_by":"user_operator_1","created_at":"..."}}
```

### Missing `amount` -> 400

```bash
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-1" \
  -d '{"transaction_ref": "txn_002"}'
```

```json
{"error":{"code":"missing_field","param":"amount","message":"The 'amount' field is required (or legacy 'amount_inr')."}}
```

### Missing/invalid token -> 401

```bash
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -d '{"amount": 500, "transaction_ref": "txn_003"}'
```

### Wrong role -> 403

```bash
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-viewer-1" \
  -d '{"amount": 500, "transaction_ref": "txn_004"}'
```

### Amount over ₹1,00,000 -> 422

```bash
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-1" \
  -d '{"amount": 150000, "transaction_ref": "txn_005"}'
```

### Duplicate `transaction_ref` -> 409

```bash
# first call succeeds
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-1" \
  -d '{"amount": 100, "transaction_ref": "txn_dup"}'

# second call with the same transaction_ref -> 409
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-1" \
  -d '{"amount": 100, "transaction_ref": "txn_dup"}'
```

### Idempotent retry (same key, same amount) -> cached response, no duplicate charge

```bash
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-2" \
  -H "Idempotency-Key: retry-key-1" \
  -d '{"amount": 200, "transaction_ref": "txn_006"}'

# retry (e.g. mobile app retrying after a timeout) — returns the exact
# same payment id/body, no new payment is created
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-2" \
  -H "Idempotency-Key: retry-key-1" \
  -d '{"amount": 200, "transaction_ref": "txn_006"}'
```

### Idempotent retry with a different amount -> 400

```bash
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-2" \
  -H "Idempotency-Key: retry-key-1" \
  -d '{"amount": 999, "transaction_ref": "txn_006"}'
```

### Rate limit -> 429 + `Retry-After`

```bash
for i in $(seq 1 55); do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3000/v1/payments \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer token-admin-1" \
    -d "{\"amount\": 10, \"transaction_ref\": \"rl-$i\"}"
done
# requests 51-55 return 429 with a `Retry-After` header
```

### Backward-compatible `amount_inr` -> `amount`

```bash
# legacy field still works
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-1" \
  -d '{"amount_inr": 300, "transaction_ref": "txn_legacy"}'

# if both are sent, `amount` wins (charges 400, not 999)
curl -s -X POST http://localhost:3000/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer token-operator-1" \
  -d '{"amount": 400, "amount_inr": 999, "transaction_ref": "txn_both"}'
```

## Error response contract

Every error follows:

```json
{
  "error": {
    "code": "error_code_slug",
    "param": "field_name",
    "message": "human readable message"
  }
}
```

| Status | code                      | param             | When                                                   |
|--------|---------------------------|--------------------|---------------------------------------------------------|
| 400    | `missing_field`           | `amount`           | `amount` (and `amount_inr`) both absent                |
| 400    | `invalid_field`           | `amount`           | `amount` present but not a positive number              |
| 400    | `missing_field`           | `transaction_ref`  | `transaction_ref` absent                                |
| 400    | `invalid_json`            | `null`             | Request body is not valid JSON                          |
| 400    | `idempotency_key_conflict`| `Idempotency-Key`  | Same key reused with a different amount                 |
| 401    | `unauthorized`            | `authorization`    | Missing/malformed/invalid bearer token                  |
| 403    | `forbidden`               | `role`             | Authenticated but role not `operator`/`admin`           |
| 409    | `duplicate_transaction`   | `transaction_ref`  | `transaction_ref` already processed                      |
| 422    | `amount_exceeds_limit`    | `amount`           | `amount` > ₹1,00,000                                     |
| 429    | `rate_limit_exceeded`     | `null`             | > 50 requests/minute for this authenticated user         |
| 404    | `not_found`               | `null`             | Unknown route                                             |
| 500    | `internal_error`          | `null`             | Unexpected server error                                   |

## Design notes / assumptions

- **Idempotency scope**: cache key is `${userId}:${Idempotency-Key}`, so two
  different users can independently reuse the same client-generated key
  string without colliding. The cached "fingerprint" compared on retry is
  the resolved `amount`; a retry with the same key must match the original
  amount or it's rejected with `400 idempotency_key_conflict`. Only
  successful (`201`) responses are cached — validation failures (e.g. `400`
  for a missing field) are not cached, since there was nothing to be
  idempotent about.
- **Idempotency-Key is optional.** If the client omits it, the request is
  processed normally without retry-safety (this mirrors Stripe-style APIs).
  In this codebase, real safety against duplicate charges when the key is
  *not* sent still comes from the `transaction_ref` uniqueness check (409),
  which is treated as mandatory on every request — the mobile app is
  expected to generate a stable `transaction_ref` per checkout attempt
  regardless of whether it also sends an `Idempotency-Key`.
- **Rate limiting** is a per-user, in-memory sliding window (50 req/min),
  implemented as `Map<userId, timestamp[]>` with lazy pruning. It's
  intentionally process-local per the assignment's "mock the cache layer"
  allowance. In a multi-instance deployment this map would be replaced by
  a Redis-backed counter (e.g. `INCR` + `EXPIRE`, or a sorted set) — the
  `rateLimit` middleware's interface (`get timestamps` / `record hit`)
  is designed to be a drop-in swap for that.
- The **batch-script traffic spike** scenario in the prompt is exactly what
  this per-user limiter is meant to contain: a runaway script authenticated
  as a single operator account gets throttled to 50 req/min and starts
  receiving `429`s with a `Retry-After` hint, rather than overwhelming
  downstream payment processing.
- **Role check runs before rate limiting**, and **rate limiting runs before
  body validation**. This ordering is deliberate: we don't want to spend
  rate-limit budget or validation work on requests that aren't even
  authorized, but a caller within their role burns their rate-limit quota
  on *every* authenticated call, including ones that go on to fail
  validation (matches how most real APIs meter usage).
- **Versioning**: `resolveAmount()` prefers `amount` over `amount_inr` when
  both are present, and falls back to `amount_inr` when `amount` is absent.
  The fallback branch is marked with `// v2: remove amount_inr fallback` so
  it's trivial to grep for and delete once the mobile app fleet has fully
  migrated off the legacy field.
- **Auth/roles/DB are mocked** in-memory per the assignment's explicit
  allowance — no real JWT verification, no real Postgres/Redis. Swapping
  `userStore.validateToken`, `transactionStore`, and `idempotencyStore` for
  real implementations shouldn't require changes to the route or
  middleware, since they're accessed only through small module functions.
- Malformed JSON bodies and unknown routes are also normalized into the
  same `{ error: { code, param, message } }` shape for a consistent client
  contract, rather than leaking Express's default HTML/error pages.

## Manual test run

A full pass of the contract (401/403/400/422/409/idempotent replay/idempotent
conflict/429 with `Retry-After`/`amount_inr` fallback) was exercised against
a running local instance with the curl commands above during development;
see the PR description for sample output.
