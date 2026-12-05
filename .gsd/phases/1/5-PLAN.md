---
phase: 1
plan: 5
wave: 4
depends_on: ["04"]
files_modified:
  - backend/src/services/ai/canonicalJson.ts
  - backend/src/services/ai/sanitizedCanonicalChart.ts
  - backend/tests/sanitized-canonical-chart.test.ts
autonomous: true
user_setup: []
must_haves:
  truths:
    - "AI v1.0 receives only the SPEC's strict field-level structural allowlists, never the complete AIInterpretationContext."
    - "No direct profile identifiers, coordinate/timezone/sunrise details, specialPoints, or unversioned interpretive prose are present in the sanitized payload."
    - "Shadbala uses completeShadbala only and derives meetsClassicalMinimum at the exact 1.0 ratio threshold; no heuristic verdict is serialized."
    - "Dasha output is bounded: MD and AD timeline is present, PD periods are included only for active MD/AD or an explicit requested window."
    - "Transit aspects are separated into Parashari and preference-gated Western arrays."
    - "chartContentHashSha256 is SHA-256 over RFC 8785 canonical JSON with the SPEC's exclusions."
    - "The hash is stable across chartRefId and requestedWindowUtc changes that do not change structural chart facts, and changes when an included structural value changes."
  artifacts:
    - "Backend-only RFC 8785 canonical JSON serializer rejects invalid JCS inputs and produces deterministic UTF-8 JSON."
    - "Typed SanitizedCanonicalChartV1 DTO and sanitizeChartForAI() use explicit pick functions for every nested DTO."
    - "Stable evidence factPaths are converted to registered JSON-pointer/selector paths; unknown paths fail closed."
    - "Vitest proves positive field coverage, negative PII/prose exclusions, bounded Dasha, overlay gating, hash exclusions, and JCS vectors."
  key_links:
    - "Express authoritative AIInterpretationContext -> strict DTO pickers -> evidence selector mapping -> hash projection -> SHA-256 -> SanitizedCanonicalChartV1."
    - "The serializer runs only in backend Node.js; no Node crypto or serializer implementation enters the browser-safe shared engine."
---

# Plan 1.5: SanitizedCanonicalChart v1.0 & Canonical SHA-256

<objective>
Implement the finalized SPEC's backend-only SanitizedCanonicalChart v1.0 serializer. Every nested structure must be rebuilt through explicit field-level allowlists; direct identifiers, quasi-identifying location/time fields, generated timestamps, specialPoints, and unversioned prose must be excluded. Compute the stable chart content digest using RFC 8785 JSON Canonicalization Scheme (JCS), then SHA-256.

Purpose: A typed source context is not a safe model payload. The serializer is the privacy boundary between the authoritative calculation engine and all future AI services. A hash is useful only if it is computed from a reproducible, strictly minimized canonical payload.
Output: A typed allowlisted DTO, a standards-conformant canonical JSON implementation, a deterministic hash, and privacy/hash regression coverage.
</objective>

<context>
Load for context:
- `.gsd/SPEC.md` — §6.1 top-level contract, §6.1.1 every nested allowlist, §6.1.2 specialPoints exclusion, §6.2 Shadbala, §6.3 transit separation, §6.6 canonical hash exclusions
- `.gsd/ROADMAP.md` and `.gsd/STATE.md`
- `shared/engine/types.ts` — AIInterpretationContext and all source DTOs
- `shared/engine/provenance.ts` — EvidenceRuleReferenceCode and stable structural evidence paths
- `shared/engine/vargas.ts` — D60_CONVENTION
- `shared/engine/dasha.ts` — DashaPeriod timeline semantics
- `shared/engine/shadbala.ts` — completeShadbala and full-vs-partial calculation
- `backend/package.json` and `backend/vitest.config.ts`
</context>

<tasks>

<task type="auto" effort="high">
  <name>Implement backend-only strict v1.0 sanitizer with nested field allowlists</name>
  <files>
    `backend/src/services/ai/sanitizedCanonicalChart.ts`
  </files>
  <action>
    Define a typed `SanitizedCanonicalChartV1` contract matching SPEC §6.1/§6.1.1 exactly. The function signature must require a trusted `AIInterpretationContext` produced by the server, a server-issued opaque `chartRefId`, and an explicit valid `evaluationDateUtc`. Optional input may include a validated `requestedWindowUtc`, an explicit `includeWesternOverlay` preference (false by default), and an explicit `includeGender` permission (false by default). Reject invalid IDs, invalid Dates, invalid/reversed windows, and unsupported options; never accept a client-provided `chartContentHashSha256`.

    Construct every object from scratch with explicit field picks. Do not spread source objects (`...context`, `...planet`, `...chart`, etc.), use `JSON.stringify(context)`, or rely on object destructuring that retains unknown fields. Do not mutate `AIInterpretationContext`.

    Root mandatory fields: `schemaVersion: '1.0'`, `chartRefId`, `chartContentHashSha256`, `evaluationContext`, `calculationManifest`, `ascendant`, `planets`, `houses`, `chalit`, `vargas`, `panchanga`, `dasha`, `strength`, `yogas`, `doshas`, `jaimini`, `ashtakavarga`, `transits`, `candidateTimingSignals`, and `evidencePool`. `upgrahas` is optional. Never include `birthProfile`, `ephemeris`, `generatedAtIso`, `pastCalibration`, `specialPoints`, or any unknown root field.

    `evaluationContext` contains `evaluationDateUtc` as exact ISO UTC. `ageYearsFloor` may be derived from the source civil birth date using the birth IANA timezone and the evaluation instant (never serialize exact DOB). Include `gender` only when `includeGender === true` and the source enum exists. `requestedWindowUtc` is optional and contains normalized exact UTC endpoints. Do not invent an `ageBracket` taxonomy; omit it.

    Apply the exact nested allowlists in SPEC §6.1.1: manifest excludes observer coordinates/timezone/offset/DST/computedAt; ascendant keeps structural fields; planet positions omit `retrogradeDignityNote`; houses omit `significance`; Chalit copies all listed geometric fields; all 16 vargas copy `code/name/sanskritName/divisionNumber/ascendantSign/ascendantSignIndex/planets` and optional `specialAmshaNames`, exclude `purpose`, and add `vargaConventions: { d60Method: D60_CONVENTION.name }`; Panchanga omits sunrise/sunset and keeps nullable `isDayBirth`; upgrahas omit `significance`; Jaimini omits `CharaKaraka.signification` and redundant `roleName`; Ashtakavarga copies only listed numeric/sign arrays.

    Dasha: map `balanceAtBirth` and `currentHierarchy` explicitly. Build a bounded `mahadashaTimeline` containing each generated MD and AD, but include each AD's pratyantardashas only when that MD/AD is active or the period overlaps the explicit `requestedWindowUtc`. Every serialized period uses only `level/lord/subLord/pratyantarLord/startDateIso/endDateIso/durationYears/path/activeNow`. Never include a full unbounded future/past PD tree.

    Strength: set `primaryMethodology: 'classical_full'`; source mandatory `shadbala` exclusively from `completeShadbala` (Sun through Saturn), copy the exact numeric components and `subBreakdown`, derive `meetsClassicalMinimum` as `totalVirupas >= requiredVirupas`, and omit `verdict`. Include the 12 `bhavaBala` items and 9 `avasthas`. Do not fall back to `strength.shadbala` (classical_partial) if complete data is absent; fail closed with a typed sanitizer error. Omit optional `shadbalaPartial` by default.

    Yogas: copy `id/name/category/present/formingPlanets/housesInvolved/interpretationStatus/schoolDependent`, derive `structuralRuleCode = 'YOGA_' + id.toUpperCase()`, and retain `bphsReference` only as `sourceReferenceCode` (unapproved provenance tag, never rule text). Exclude `classicalRule/effects`. Doshas: copy `id/name/present/mitigationCodes/schoolDependent/interpretationStatus`, derive `structuralConditionCode = 'DOSHA_' + id.toUpperCase()`, and exclude `severity/description/mitigatingFactors/remedies`.

    Transit: copy `queryDateIso`, `solarIngress` structural fields, and Sade Sati only as `{ active, phase, saturnSign, moonSign }`. For every planet copy only structural position/speed-state fields. Separate `PARASHARI` aspects into `parashariAspectsToNatal` with `natalPlanet/type/aspectKind/houseDistance`; separate Western aspects into `westernOptionalAspectsToNatal` only when `includeWesternOverlay === true`, mapping `WESTERN_TRINE_120` etc. to `TRINE_120/SQUARE_90/SEXTILE_60/OPPOSITION_180` and retaining `orbDegrees`. Exclude all `aspectDescription` and Sade Sati description.

    Candidate timing signals: copy only `id/domain/precision/exactTimestampUtc/windowStartIso/windowEndIso/confluenceBasis/evidenceIds` and add literal `candidateOnly: true`. Exclude `title/activeFactors/summary`. Evidence: copy only `evidenceId/category/sourceSystem/ruleReferenceCode/factPath/factValue`; exclude `ruleReference/description/valueType/canonicalValue` unless a later schema version explicitly admits them.

    Map each known `EvidenceRecord.factPath` to a stable registered JSON pointer or selector path aligned to the sanitized DTO (for example D1 planets by name, vargas by code and planet, strength by planet/house, Chalit by planet, dosha by ID, current Dasha boundaries, and the registered limitation selector). Maintain an explicit closed mapping for every emitted `EvidenceRuleReferenceCode`; unknown codes or fact paths must throw a typed sanitizer error rather than pass through. Do not include raw values from profile data in any path.

    AVOID: any generic serializer, spread of source contexts, prose fallback, unbounded PD tree, full `specialPoints`, coordinates, sunrise/sunset, exact birth date/time, or new browser-facing crypto. USE: backend-only explicit pickers and closed selector mappings.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
  </verify>
  <done>
    The DTO contract and each nested object are reconstructed by explicit pickers; all mandatory v1.0 fields are present; optional fields follow explicit gates; absent full Shadbala fails closed; unknown evidence paths/codes are rejected. No source context is mutated and no excluded field is serialized.
  </done>
</task>

<task type="auto" effort="high">
  <name>Implement RFC 8785 canonical JSON, SHA-256 hash and privacy/hash tests</name>
  <files>
    `backend/src/services/ai/canonicalJson.ts`
    `backend/src/services/ai/sanitizedCanonicalChart.ts`
    `backend/tests/sanitized-canonical-chart.test.ts`
  </files>
  <action>
    Implement RFC 8785 JCS canonicalization in the backend using ECMAScript number serialization, lexicographically sorted object keys by UTF-16 code units, valid Unicode scalar strings, JSON string escaping, and recursive array/object handling. Reject non-finite numbers, BigInt, undefined/function/symbol values, sparse arrays, cycles, accessors, symbol properties, non-plain objects, and malformed/unpaired surrogates. Do not normalize Unicode. Do not silently coerce invalid values or rely on insertion order.

    Compute `chartContentHashSha256 = SHA-256(UTF8(JCS(hashProjection)))` using Node's `node:crypto` in this backend-only module. Hash projection exclusions must match SPEC §6.6: omit `chartContentHashSha256`, `chartRefId`, `evaluationContext.requestedWindowUtc`, `generatedAtIso`, and `calculationManifest.computedAtUtcIso`. The v1.0 DTO places generated/computed timestamps in the outer service envelope, not the sanitized chart; document the exclusions in code and test the projection.

    Add RFC 8785 golden vectors covering nested key order, arrays, escaped strings, non-ASCII Unicode, empty containers, positive/negative/exponential finite numbers, `-0`, and rejection of invalid inputs. Add sanitizer tests proving every expected nested field is present and every prohibited field is absent (including all listed prose fields, PII, root `specialPoints`, `pastCalibration`, `ephemeris`, `birthProfile`, observer location/timezone, sunrise/sunset, and generated timestamps).

    Verify that chartRefId changes do not change the hash; requestedWindowUtc is omitted from the hash projection (while the bounded Dasha data may legitimately change when the requested window adds PD records); order of equivalent source object properties does not change the hash; and changing an included structural chart fact does change the hash. Verify Western overlay is excluded by default and appears only when the explicit option is true.

    Verify the source context remains byte-for-byte/structurally unchanged after sanitization. Tests must assert allowlists recursively, not just absence of a few root fields. Do not add a third-party dependency; keep Node crypto in backend only.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:phase9:all`
    `npm --workspace=@astroworld/backend run test:phase10:calculation-truth`
    `npm --workspace=@astroworld/backend run test:phase12:independent-lunar`
  </verify>
  <done>
    JCS output matches RFC 8785 golden vectors, SHA-256 is 64 lowercase hex, hash exclusions behave exactly as specified, changing any included structural value changes the digest, and recursive privacy/prose tests pass. Standard CI and production certification remain green.
  </done>
</task>

</tasks>

<verification>
After both tasks, verify:
- [ ] DTO contains only the top-level v1.0 contract and nested fields explicitly allowed by SPEC §6.1.1.
- [ ] No birthProfile, direct identifiers, coordinates, timezone, exact civil DOB/TOB, sunrise/sunset, specialPoints, pastCalibration, or generated timestamps are present.
- [ ] All current evidence codes and paths map to registered stable selectors; unknown selectors fail closed.
- [ ] Shadbala uses completeShadbala only; meetsClassicalMinimum uses exactly totalVirupas >= requiredVirupas; verdict is absent.
- [ ] Dasha PD scope is active MD/AD or explicit requested window only.
- [ ] Western transit aspects are present only for explicit preference true.
- [ ] RFC 8785 canonicalization and SHA-256 hash pass golden and exclusion tests.
- [ ] Source AIInterpretationContext is not mutated.
</verification>

<success_criteria>
- [ ] Both tasks verified with GitHub Actions output.
- [ ] No third-party dependency added; shared/browser-safe engine has no Node crypto.
- [ ] No AI provider call or external data transmission is introduced in this plan.
- [ ] One task per commit; merge only through protected-main PR.
</success_criteria>