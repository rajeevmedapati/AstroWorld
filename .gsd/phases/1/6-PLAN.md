---
phase: 1
plan: 6
wave: 5
depends_on: ["05"]
files_modified:
  - backend/src/services/internal/atomicReplayStore.ts
  - backend/src/services/internal/internalServiceAuth.ts
  - backend/src/services/internal/timingScanCapability.ts
  - backend/src/services/internal/timingScanRequest.ts
  - backend/src/routes/internalTimingScanRoutes.ts
  - backend/src/server.ts
  - shared/engine/timingScan.ts
  - .env.example
  - backend/tests/internal-service-auth.test.ts
  - backend/tests/timing-scan-security.test.ts
autonomous: true
user_setup: []
must_haves:
  truths:
    - "Internal requests are authenticated over exact raw-body bytes using HMAC-SHA256, strict caller/path allowlists, key IDs and constant-time signature comparison."
    - "Nonce replay and capability jti reuse are atomically rejected; local memory is never accepted as a production replay store."
    - "Timing scans require a valid signed, expiring, chart/user/request/operation/window-bound one-time capability."
    - "Timing ranges above 1,825 days and transit scans above 120 samples are rejected, never silently clamped or truncated."
    - "The Express timing-scan route loads a chart using both chartId and token.sub ownership predicates and computes only through the configured TypeScript engine."
    - "No new Redis client dependency or secret value is committed; production remains fail-closed until a shared Redis-compatible adapter and key rings are supplied."
  artifacts:
    - "AtomicReplayStore interface with local-only in-memory implementation and injected Redis-compatible SET NX EX adapter."
    - "HMAC signing/verification utilities for INTERNAL_AUTH_KEYS_JSON and INTERNAL_AUTH_ACTIVE_KEY_ID."
    - "HS256 capability issuer/verifier with separate CAPABILITY_SIGNING_KEYS_JSON, strict claims and UUID jti."
    - "Strict timing request parser and Express POST /internal/v1/engine/timing-scan route."
    - "Timing engine rejects invalid horizon/sampling requests directly."
    - "Security tests cover HMAC bytes, key rotation, timestamps, nonce replay, capability bindings/reuse, ownership, horizons and sampling boundaries."
  key_links:
    - "raw JSON bytes -> HMAC verifier -> atomic nonce store -> strict request parser -> signed capability verifier -> atomic jti store -> chart lookup (id + user_id) -> deterministic timingScan.ts functions."
    - "Production route -> injected Redis-compatible atomic store; missing shared store fails closed with a service-unavailable error."
---

# Plan 1.6: Internal HMAC, One-Time Capabilities & Bounded Timing Scans

<objective>
Secure the Express-to-Python internal service boundary and the Python-to-Express timing-scan tool boundary. Sign exact raw request bytes with caller/path-scoped HMAC-SHA256, reject replayed nonces, issue a separate short-lived one-time timing capability, bind it to a verified user/chart/request/operation/time window, enforce strict sampling budgets, and execute only against a chart loaded with server-side ownership predicates.

Purpose: Private networking alone does not authenticate a service call, and a valid HMAC alone does not authorize a timing operation. The boundary needs independent service authentication, atomic replay defense, narrow signed capability claims, and deterministic engine limits.
Output: Backend-only internal security primitives, an Express timing-scan route, direct engine guards, a Redis-compatible atomic-store contract, and adversarial regression coverage.
</objective>

<context>
Load for context:
- `.gsd/SPEC.md` — §§7.3, 8.3, 8.4, 12, 13.2; HMAC canonical string, caller/path matrix, nonce TTL, capability claims, one-time jti, 1,825-day horizon and 120-sample formula
- `.gsd/ROADMAP.md` and `.gsd/STATE.md`
- `backend/src/server.ts` — current JSON middleware and route mounting order
- `backend/src/services/supabaseService.ts` and `backend/src/routes/chartRoutes.ts` — service-role usage and mandatory `id + user_id` predicate
- `backend/src/services/ephemeris/providerRuntime.ts` — authoritative configured ephemeris calculation path
- `backend/src/validation/astrologyComputeRequest.ts` — strict BirthProfile parser
- `shared/engine/timingScan.ts` — existing horizon clamp, sampling clamp and 120-sample loop
- `backend/package.json` and `.github/workflows/ci.yml`
</context>

<tasks>

<task type="auto" effort="high">
  <name>Implement exact-byte HMAC service authentication, key rotation and atomic nonce replay protection</name>
  <files>
    `backend/src/services/internal/atomicReplayStore.ts`
    `backend/src/services/internal/internalServiceAuth.ts`
    `backend/tests/internal-service-auth.test.ts`
  </files>
  <action>
    Define an async `AtomicReplayStore.consumeOnce(key, ttlSeconds): Promise<boolean>` contract. Implement a deterministic in-memory store for development and isolated tests only. Add a Redis-compatible adapter around an injected minimal client whose operation is `SET key value EX ttl NX`; return false when the key already exists. Do not add `redis`/`ioredis` or commit an implementation that pretends an in-memory Map is shared across workers. A production/staging environment with no injected shared store must fail closed (503) rather than use memory.

    Parse `INTERNAL_AUTH_KEYS_JSON` as a strict `{ keyId: secret }` ring and require `INTERNAL_AUTH_ACTIVE_KEY_ID` to reference one configured key. Keys must be non-empty, sufficiently strong (at least 32 UTF-8 bytes), and IDs must match a bounded safe token grammar. Verification accepts any configured key to support dual-key rotation; signing uses only the active key. Never log key material.

    Implement the exact SPEC canonical string: `UPPERCASE_METHOD + '\\n' + EXACT_PATH_NO_QUERY + '\\n' + X-Service-Id + '\\n' + X-Key-Id + '\\n' + X-Timestamp + '\\n' + X-Nonce + '\\n' + lowercaseHex(SHA256(rawUtf8BodyBytes))`. Only POST and these caller/path pairs are allowed: `astroworld-backend -> /internal/v1/interpret`; `astroworld-ai -> /internal/v1/engine/timing-scan`. Reject queries, other methods, other caller/path pairs, malformed headers, unknown key IDs, non-hex signatures, and missing/empty raw bodies.

    Compare expected/received signatures using `crypto.timingSafeEqual` after validating equal-length hex buffers. Accept timestamps only as canonical integer epoch seconds and reject absolute clock skew greater than 60 seconds. After the HMAC is valid, atomically consume `internal_nonce:{serviceId}:{nonce}` with TTL 120 seconds; duplicates return 409 `REPLAY_DETECTED`. Nonces must be cryptographically random UUIDs or equivalent high-entropy bounded tokens. A valid signature is not enough if the atomic store is unavailable.

    Expose signing helpers for the backend's future outbound `/internal/v1/interpret` request and verification helpers for inbound `astroworld-ai` calls. Keep this module independent from Express so byte-level signing can be tested directly.

    AVOID: hashing `JSON.stringify(req.body)`, signing parsed/re-serialized JSON, query normalization, normal string equality for MACs, shared auth/capability secrets, or any default secret. USE: captured raw bytes, exact path, separate rotating key rings and timing-safe verification.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
  </verify>
  <done>
    Tests prove identical raw bytes sign and verify, one-byte/body/path/method/service/timestamp/key changes fail, active-key signing and old-key verification support rotation, duplicate `(serviceId, nonce)` is rejected atomically, and production memory fallback is impossible.
  </done>
</task>

<task type="auto" effort="high">
  <name>Implement one-time capability signing, strict timing request validation and direct engine scan bounds</name>
  <files>
    `backend/src/services/internal/timingScanCapability.ts`
    `backend/src/services/internal/timingScanRequest.ts`
    `shared/engine/timingScan.ts`
    `backend/tests/timing-scan-security.test.ts`
    `.env.example`
  </files>
  <action>
    Use a separate `CAPABILITY_SIGNING_KEYS_JSON` ring and active key ID. Implement compact HS256 signed tokens with a strict fixed header (`alg: HS256`, `typ: JWT`, `kid`) and only the SPEC claims: `jti` UUID v4, `iss: astroworld-backend`, `aud: astroworld-timing-scan`, verified `sub`, owned `chartId`, `requestId`, `allowedOperations`, `allowedFromUtc`, `allowedToUtc`, `maxHorizonDays: 1825`, `iat`, and `exp = iat + 120`. Never reuse `INTERNAL_AUTH_KEYS_JSON`.

    Verify signature in constant time, key ID, issuer, audience, UUID formats, integer time claims, `exp > now`, maximum lifetime 120 seconds, allowed operation set and UTC bounds. Reject unknown/malformed claims and tokens with missing/extra fields. Verify requestId equality, requested operations are unique/non-empty and a subset of the capability, and requested `[fromUtc,toUtc]` lies fully inside signed bounds.

    Implement a strict body parser for `contractVersion: '1.0'`, UUID `requestId`, `capabilityToken`, operations subset `[SCAN_TRANSITS, PLANET_SIGN_INGRESSES, HOUSE_INGRESS_WINDOWS, DASHA_WINDOWS, RANK_DOMAIN_WINDOWS]`, complete UTC timestamps, and a closed `params` allowlist (`domain`, `stepDays`, `planets`, `house`, `dashaLevel`). Validate operation-specific parameters and reject unknown fields; default `stepDays` to 30 only when `SCAN_TRANSITS` is requested.

    Compute `horizonDays = (toMs - fromMs) / 86400000`; require `horizonMs > 0`, `horizonDays <= 1825`, and `horizonDays <= token.maxHorizonDays`. Require integer `stepDays` 1..90. For `SCAN_TRANSITS`, compute `expectedSamples = Math.floor(horizonDays / stepDays) + 1`; if greater than 120 reject with `400 EXCESSIVE_SAMPLING_REQUESTED` and `details.minStepDays = Math.floor(horizonDays / 120) + 1`. Reject a horizon outside the capability with `400 SCAN_HORIZON_EXCEEDED`.

    In `shared/engine/timingScan.ts`, remove silent five-year `to` clamping, remove silent step clamping, and remove the `samples.length < MAX_SAMPLES` early-stop. Validate the same 1,825-day maximum and strict 1..90 integer step at the engine entrypoint; calculate expected sample count before scanning and throw a typed error if the request would exceed 120. All public scan helpers that share `clampDateRange` must now reject ranges above the maximum. Existing valid scan outputs and formulas must remain unchanged.

    Add the documented environment variable names to `.env.example` with empty placeholders and comments; never add usable secrets or defaults.

    AVOID: token reuse, client-supplied userId, default/implicit capabilities, silent truncation, `Math.min` clamping, or weakening existing deterministic results. USE: independent HMAC key ring, expiring signed claims, atomic `jti`, exact formula and direct engine guards.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run test:timing-lineage`
    `npm --workspace=@astroworld/backend run test:precision-core`
  </verify>
  <done>
    Capability tests prove expiry, wrong issuer/audience, invalid signature, request/chart/user binding, operation allowlists, range bounds and one-time jti. Engine tests prove 1,825 days is accepted, 1,826 is rejected, and sample-count boundaries 119/120/239/240/1825 follow the exact formula with no silent clamp/truncation.
  </done>
</task>

<task type="auto" effort="high">
  <name>Mount the private timing-scan endpoint with raw-body HMAC, owned-chart loading and deterministic execution</name>
  <files>
    `backend/src/routes/internalTimingScanRoutes.ts`
    `backend/src/server.ts`
    `backend/tests/timing-scan-security.test.ts`
  </files>
  <action>
    Export a router factory with injectable dependencies for deterministic tests: internal key ring, atomic replay store provider, capability key ring, chart-context loader, and clock. Mount only `POST /internal/v1/engine/timing-scan`. Before the global `express.json()` middleware, mount `express.raw({ type: 'application/json', limit: '64kb' })` for this path so the HMAC is verified against the exact received bytes before JSON parsing. Reject query strings and non-JSON content types.

    Middleware order: validate raw-body/request size and exact path -> verify caller `astroworld-ai` HMAC + timestamp -> consume service nonce atomically -> parse strict JSON -> verify capability signature/exp and request/chart/operation/window bindings -> validate 1,825-day horizon and sample math -> atomically consume `jti` with TTL 180 seconds -> load chart -> execute. Duplicate capability returns `409 CAPABILITY_ALREADY_CONSUMED`. If production shared store or secret ring is missing, return fail-closed 503; never silently fall back to local memory.

    The chart loader must query `kundli_charts` with BOTH `.eq('id', token.chartId)` and `.eq('user_id', token.sub)` using the server-only Supabase service client. Never trust userId, profile, chart facts, chartRefId or ownership from the request body. Validate the database profile through the existing strict parser and compute a fresh context with `computeCanonicalChartWithConfiguredEphemeris` and the configured provider.

    Execute only the operations authorized by the token, using the existing deterministic `shared/engine/timingScan.ts` functions: `scanTransits`, `findPlanetSignIngresses`, `findHouseIngressWindows`, `listDashaWindows`, and `rankDomainWindows`. Batch all requested operations into this single call. Keep response fields PII-minimized: contractVersion, requestId, opaque chartRefId, exact from/to UTC, sanitized calculationManifest, operation results, and stable generated evidence records (`EVID_TIMING_INGRESS_*`, `EVID_DASHA_BOUNDARY_*`, etc.). Do not echo birth profile, userId, coordinates, timezone, raw internal errors, key IDs beyond necessary logs, or the capability token.

    Map typed error codes to the SPEC HTTP statuses (`400` validation/horizon/sampling, `401` HMAC/capability, `403` caller/operation, `404` chart not found, `409` replay/jti reuse, `503` missing production shared store/config). Use the standardized failure envelope: `{ success:false, errorCode, message, requestId, retryable, details }`. Log only safe error categories and request IDs.

    In `server.ts`, mount the raw-body internal route before global JSON parsing. Preserve public API JSON middleware and existing CORS/session behavior. Do not add a public `/api` proxy for the internal endpoint.

    AVOID: user-session auth on the private endpoint, service-role token forwarding, missing user_id predicate, body parse before HMAC, public CORS, chart data supplied by Python, or unbounded scans. USE: raw bytes, signed capability, atomic store, configured ephemeris, and a single batched deterministic scan.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run test:phase9:all`
    `npm --workspace=@astroworld/backend run test:phase10:calculation-truth`
    `npm --workspace=@astroworld/backend run test:phase12:independent-lunar`
  </verify>
  <done>
    Route tests prove HMAC is checked against raw bytes before JSON parse, query and oversized bodies are rejected, nonce and jti replay fail, token claims bind user/chart/request/operation/time interval, Supabase ownership predicates include chart id and user id, only authorized deterministic operations execute, and responses contain no raw PII/token/exception detail. All standard and production CI gates pass.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] Internal HMAC key ring is distinct from capability signing keys and supports dual-key rotation.
- [ ] Exact raw-body canonical signature, 60-second timestamp window, path allowlists and 120-second atomic nonce replay protection are enforced.
- [ ] Production/staging cannot run on in-memory replay state; shared Redis-compatible store is required and failure is closed.
- [ ] Capability claims contain all SPEC fields, expire after 120 seconds, and bind requestId, user, chart, operations and time window.
- [ ] jti is atomically consumed once before execution; duplicate use returns 409.
- [ ] Chart ownership query always predicates on both id and user_id.
- [ ] Engine rejects >1,825 days, non-integer/out-of-range step, and >120 computed samples without clamping/truncation.
- [ ] `SCAN_TRANSITS` min-step errors use exactly `Math.floor(horizonDays / 120) + 1`.
- [ ] Timing response is minimized, deterministic and bounded; no birth profile or secret is returned.
- [ ] Backend typecheck, unit tests, timing-lineage, Phase 9, Phase 10, Phase 12, and production certification pass.
</verification>

<success_criteria>
- [ ] All three tasks verified with GitHub Actions output.
- [ ] No new dependency is added; Redis is injected through a generic atomic interface and remains a production setup requirement.
- [ ] No public AI route, external provider call, Python service, DB migration or new astronomy formula is introduced.
- [ ] One task per commit and feature branch; merge only through protected-main PR.
</success_criteria>