---
phase: 1
plan: 2
wave: 2
depends_on: ["01"]
files_modified:
  - backend/src/validation/astrologyComputeRequest.ts
  - backend/src/routes/astrologyRoutes.ts
  - backend/tests/astrology-compute-validation.test.ts
autonomous: true
user_setup: []
must_haves:
  truths:
    - "POST /api/astrology/compute rejects missing or malformed birth profiles with HTTP 400 before the calculation engine is called."
    - "A valid request is calculated only by the server-side configured TypeScript ephemeris and canonical-chart path."
    - "An explicit evaluation timestamp is validated and passed to the engine without timezone or millisecond loss."
    - "The explicit GET /api/astrology/default benchmark endpoint remains available and unchanged in purpose."
  artifacts:
    - "A strict BirthProfile and compute-request validator exists in backend/src/validation/astrologyComputeRequest.ts."
    - "The Express compute route uses the validator and returns stable non-sensitive validation errors."
    - "Vitest/Supertest coverage exercises valid, invalid, boundary, and default-route behavior."
  key_links:
    - "Express POST request body -> strict parser -> BirthProfile + evaluation Date -> computeCanonicalChartWithConfiguredEphemeris."
    - "Invalid input -> HTTP 400 with stable error code and no call to the deterministic calculation engine."
---

# Plan 1.2: Server-Authoritative Chart Input & Validation

<objective>
Make the authenticated Express chart-computation endpoint a strict, predictable server boundary. Validate untrusted request data before it reaches the deterministic TypeScript engine, eliminate the implicit demo-profile fallback from the user-facing POST route, preserve exact evaluation-time semantics, and keep the explicit default benchmark endpoint.

Purpose: The AI architecture requires Express and `@astroworld/shared` to remain the single authoritative chart producer. A TypeScript cast is not runtime validation, and implicit substitution of a demo profile can create a valid-looking chart for an invalid user request.
Output: A small reusable request parser, a hardened POST route, and meaningful route-level tests.
</objective>

<context>
Load for context:
- `.gsd/SPEC.md` — §13.1 finding `astrologyRoutes.ts:17`, server-authoritative chart decision, and §13.2 exact timestamp rules
- `.gsd/ROADMAP.md` — Phase 1 must-haves
- `.gsd/STATE.md` — current position and previous Plan 1.1 verification
- `shared/engine/types.ts` — `BirthProfile` contract
- `shared/engine/astronomy.ts` and `shared/engine/canonicalChart.ts` — authoritative deterministic calculation path (read only)
- `backend/src/routes/astrologyRoutes.ts`
- `backend/src/services/ephemeris/providerRuntime.ts`
- `backend/src/middleware/authMiddleware.ts`
- `backend/vitest.config.ts`
- `backend/tests/api.test.ts`
</context>

<tasks>

<task type="auto" effort="high">
  <name>Create a strict astrology compute request parser and enforce it at the Express route</name>
  <files>
    `backend/src/validation/astrologyComputeRequest.ts`
    `backend/src/routes/astrologyRoutes.ts`
  </files>
  <action>
    Implement a pure parser that accepts `unknown` and returns a discriminated success/error result. Do not use `as BirthProfile`, broad `any`, implicit coercion, or unvalidated object spread.

    Validate the root request as a plain object with only the documented `profile` and optional `evaluationDate` fields. Require `profile` for POST; do not substitute `DEFAULT_BIRTH_PROFILE` on this route. Validate a strict allowlist of `BirthProfile` fields: required `name`, `year`, `month`, `day`, `hour`, `minute`, `latitude`, `longitude`, and `timezone`; optional `second`, `cityName`, and `gender`. Reject unknown fields, wrong primitive types, non-finite coordinates, invalid calendar dates, out-of-range time/coordinates, blank/oversized strings, invalid IANA timezone identifiers, and unsupported `gender` enum values. Preserve Unicode names; do not log or echo profile values.

    If `evaluationDate` is absent, use the current server time. If present, require a complete ISO-8601 timestamp with an explicit timezone (`Z` or a valid numeric offset), reject normalized-invalid calendar/time/offset values, and return a JavaScript `Date` representing the same instant. Never parse a number, locale-formatted date, or timezone-less date as a valid request.

    Wire the route as: parse -> on failure return HTTP 400 with stable `error: 'VALIDATION_ERROR'`, a generic message, and field-path issue codes -> on success call only `computeCanonicalChartWithConfiguredEphemeris(parsed.profile, parsed.evaluationDate)`. Do not accept a client-supplied chart or calculation facts. Keep `GET /default` as the explicit benchmark path using `DEFAULT_BIRTH_PROFILE`.

    Catch calculation failures without returning raw exception messages or stack data to the client. Log only a safe error category/name and request context; never log the profile or request body.

    AVOID: changing astronomy algorithms, ephemeris provider selection, profile storage semantics, authentication/CSRF middleware, or the deterministic shared engine. AVOID: silently filling absent birth fields with demo defaults. USE: a pure validator that is independently unit-testable and a stable 400 contract.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
  </verify>
  <done>
    The route has no unchecked request-body cast and no missing-profile fallback. Every invalid profile/timestamp is rejected before the chart engine call. Valid requests pass a validated `BirthProfile` and exact `Date` instant to the existing server calculation function. `/default` remains explicitly benchmark-only. Errors do not echo raw input or internal exception details.
  </done>
</task>

<task type="auto" effort="high">
  <name>Add behavior-focused validation and route integration tests</name>
  <files>
    `backend/tests/astrology-compute-validation.test.ts`
  </files>
  <action>
    Use the repository's Vitest + Supertest setup. Isolate the route's authentication middleware and configured ephemeris function with module mocks in this test file only; do not modify production authentication or calculation code for test convenience.

    Cover: missing `profile`; null/array/string profile; missing required fields; unknown root/profile fields (including `userId` and `chart`); string-as-number; NaN/Infinity; invalid leap day; invalid hour/minute/second; latitude/longitude boundaries and out-of-range values; invalid timezone; unsupported gender; malformed/timezone-less evaluation date; invalid offset; leap-day valid profile; valid `Z` and offset timestamps; exact instant passed to the engine; invalid input makes zero engine calls; valid request calls the server engine once; calculation errors return generic 500 without leaking the internal message; `GET /default` still invokes the explicit benchmark profile.

    Use a table-driven test suite for negative inputs so every failure asserts the same stable 400 contract and that the computation mock was not called. For valid inputs assert the actual parsed profile fields and exact ISO instant received by the mocked server engine, not just that a mock was called.

    AVOID: testing only helper implementation details or tautological `toBeDefined` assertions. USE: externally observable HTTP status/body and the exact arguments crossing the Express-to-engine boundary.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:phase9:all`
    `npm --workspace=@astroworld/backend run test:phase10:calculation-truth`
    `npm --workspace=@astroworld/backend run test:phase12:independent-lunar`
  </verify>
  <done>
    Tests prove the invalid request matrix is rejected before any compute call, valid input preserves profile values and timestamp instant, internal errors are not exposed, and the explicit benchmark endpoint is preserved. All named CI commands pass.
  </done>
</task>

</tasks>

<verification>
After both tasks, verify:
- [ ] Runtime validation exactly enforces the `BirthProfile` field allowlist and numeric/date/timezone constraints.
- [ ] POST rejects missing or invalid profile and never defaults to a demo profile.
- [ ] Valid requests call only the deterministic server-side configured ephemeris/canonical-chart path.
- [ ] Exact UTC instants are preserved through parsing and engine invocation.
- [ ] GET `/api/astrology/default` continues to serve the explicit benchmark profile.
- [ ] No birth-profile values or raw exceptions appear in API errors or logs.
- [ ] Backend typecheck, unit tests, Phase 9, Phase 10, and Phase 12 suites pass in GitHub Actions.
</verification>

<success_criteria>
- [ ] All tasks verified with captured GitHub Actions output.
- [ ] No deterministic astronomical/astrological formulas or golden reference vectors changed.
- [ ] No external dependencies added.
- [ ] One task per commit; PR targets protected `main`.
</success_criteria>