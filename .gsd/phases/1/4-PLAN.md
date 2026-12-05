---
phase: 1
plan: 4
wave: 3
depends_on: ["03"]
files_modified:
  - shared/engine/types.ts
  - shared/engine/dasha.ts
  - shared/engine/dignity.ts
  - shared/engine/transits.ts
  - shared/engine/yogas.ts
  - shared/engine/canonicalChart.ts
  - shared/engine/provenance.ts
  - backend/tests/engine-provenance.test.ts
autonomous: true
user_setup: []
must_haves:
  truths:
    - "AI-required facts are exposed as typed structural values rather than being reconstructed from interpretive prose."
    - "D10, complete Shadbala, Bhava Bala, Chalit, Dosha state, and exact active Dasha boundaries have stable evidence IDs and fact paths."
    - "Every evidence record has a stable ruleReferenceCode, value type, and canonical value suitable for a future allowlisted sanitizer."
    - "Existing calculation formulas, expected values, and UI-facing description strings remain unchanged."
  artifacts:
    - "CalculationManifest exposes the exact 365.25-day Vimshottari year constant."
    - "PlanetPosition, PanchangaFacts, TransitPlanet, and DoshaFact expose typed fields required by SanitizedCanonicalChart v1.0."
    - "buildEvidencePool produces deterministic, uniquely identified, typed records for D1/D9/D10, strength, Bhava Bala, Chalit, Doshas, Dasha boundaries, and existing evidence domains."
    - "Vitest tests cover schema fields, evidence path coverage, stable IDs, uniqueness, and exact Dasha timestamps."
  key_links:
    - "canonicalChart.ts passes the same already-calculated facts into buildEvidencePool; provenance adds no independent astronomical calculation."
    - "Sanitized fields derive from typed values and registry codes, never description, classicalRule, remedy, or other prose properties."
---

# Plan 1.4: Typed Structural Facts & Complete Provenance

<objective>
Expose the typed structural facts required by the AI contract and expand the existing evidence pool to cover the important chart domains missing from it. Preserve all existing calculation algorithms and user-facing descriptions; the work is limited to surfacing deterministic outputs as typed enums/numbers/booleans, adding stable evidence references, and proving that every emitted evidence record is uniquely addressable.

Purpose: A reliable AI sanitizer must never infer a numeric or classical fact from prose. D10, strength, Chalit, Dosha and exact Dasha boundary facts need first-class typed provenance before the DTO layer can safely select them.
Output: Version-ready structural fields, a typed evidence catalog, and regression tests that prove deterministic lineage coverage.
</objective>

<context>
Load for context:
- `.gsd/SPEC.md` — §§6.1, 6.1.1, 6.2, 6.3, 6.6; structural allowlists and prohibited prose
- `.gsd/ROADMAP.md` and `.gsd/STATE.md`
- `shared/engine/types.ts` — BirthProfile, PlanetPosition, PanchangaFacts, DashaPeriod, StrengthFacts, ChalitChart, DoshaFact, TransitPlanet, EvidenceRecord, CalculationManifest, AIInterpretationContext
- `shared/engine/dasha.ts` — existing 365.25-day duration constant and exact UTC period boundaries
- `shared/engine/dignity.ts` — existing retrogradeModifier and retrogradeNote outputs
- `shared/engine/transits.ts` — existing Parashari/Western aspect calculations
- `shared/engine/yogas.ts` — existing Kuja/Kala Sarpa predicates and mitigator strings
- `shared/engine/canonicalChart.ts` — existing calculated facts and buildEvidencePool call
- `shared/engine/provenance.ts` — current D1/D9/active-Dasha/Jaimini/evidence generation
- `.github/workflows/ci.yml` and existing Vitest tests
</context>

<tasks>

<task type="auto" effort="high">
  <name>Expose typed calculation facts without changing calculation outcomes</name>
  <files>
    `shared/engine/types.ts`
    `shared/engine/dasha.ts`
    `shared/engine/dignity.ts`
    `shared/engine/transits.ts`
    `shared/engine/yogas.ts`
    `shared/engine/canonicalChart.ts`
  </files>
  <action>
    Export the existing Vimshottari day-year constant from dasha.ts as a named constant and use that exact constant in `CalculationManifest.dashaYearDays`; do not create a second numeric literal or alter any date/duration arithmetic.

    Add the optional nullable `PanchangaFacts.isDayBirth` structural field and populate it from the already-computed `isDayBirthSolar` value in canonicalChart.ts (`null` when sunrise/sunset do not establish day/night). Do not recalculate the solar horizon.

    Add the typed `PlanetPosition.retrogradeDignityModifier` enum using the existing `DignityFact.retrogradeModifier` values and populate it from `enrichPlanetaryDignity`. Retain `retrogradeDignityNote` temporarily for existing frontend/report compatibility; it is explicitly excluded from the future AI DTO.

    Add closed typed transit `aspectKind` values for conjunction, Parashari 7th, Mars 4th/8th, Jupiter 5th/9th, Saturn 3rd/10th, and Western trine/square/sextile/opposition; add `houseDistance` to Parashari entries and preserve existing `aspectDescription` and `orbDegrees` for current UI behavior. Derive labels and enums from the existing `distance`/angle branch already computed; do not modify aspect detection/orbs.

    Add a closed `DoshaMitigationCode` enum and populate `DoshaFact.mitigationCodes` only from the current verified Kuja conditions (Mars own sign/exaltation and existing Jupiter/Saturn full-aspect predicates). Kala Sarpa emits an empty list until the engine has explicit tested mitigator predicates; do not convert the generic free-text Kala Sarpa factors into factual codes. Preserve current `severity`, `description`, `mitigatingFactors`, and remedies for the existing UI.

    AVOID: changing numerical constants, planetary calculations, aspect detection, dosha presence/severity, Dasha boundaries, or existing prose fields. USE: the exact existing booleans/enums as the source of new structural facts, and keep their type definitions closed.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run test:precision-core`
  </verify>
  <done>
    The named 365.25 constant is shared by calculation and manifest; isDayBirth is nullable and sourced from existing sunrise/sunset logic; retrograde modifier, transit aspect kind/distance, and verified Dosha mitigation codes are populated. All legacy values, UI-facing descriptions, and golden calculation outputs remain unchanged.
  </done>
</task>

<task type="auto" effort="high">
  <name>Expand provenance to D10, strength, Bhava Bala, Chalit, Doshas and exact Dasha boundaries</name>
  <files>
    `shared/engine/types.ts`
    `shared/engine/provenance.ts`
    `shared/engine/canonicalChart.ts`
  </files>
  <action>
    Extend the evidence record contract with a closed `EvidenceRuleReferenceCode`, `valueType` (`NUMBER`, `BOOLEAN`, `STRING`, `ENUM`, `COMPOSITE`, `TIMESTAMP`), and `canonicalValue` (`number | boolean | string`). Preserve existing `factValue`, `ruleReference`, and `description` fields for current reports/UI compatibility. Populate the new structural fields for every emitted evidence record; no record may rely on description or free-text ruleReference to establish its machine-readable meaning.

    Add `STRENGTH`, `CHALIT`, and `DOSHA` evidence categories. Keep rule-reference codes stable and deterministic (for example `D1_PLANET_DIGNITY`, `D10_VARGA_PLACEMENT`, `SHADBALA_CLASSICAL_TOTAL`, `BHAVA_BALA_TOTAL`, `CHALIT_PLANET_PLACEMENT`, `DOSHA_STRUCTURAL_STATUS`, `DASHA_PERIOD_BOUNDARY`). Use exact fact paths under the existing typed context, and use one record per independently addressable value.

    Expand D9/D10 coverage so every D10 planet has a stable placement record as well as D9. Add one record per classical-full Shadbala planet total (using `completeShadbala` when populated), one per Bhava Bala house total, one per Chalit planet placement, and one per Dosha structural state/code set. Add exact start and end timestamp evidence records for the current Mahadasha, Antardasha, and Pratyantardasha in `currentHierarchy`; do not emit the entire 120-year nested timeline as individual evidence records.

    Pass the existing ChalitChart from canonicalChart.ts into `buildEvidencePool` (it is already computed; do not recalculate it). For Shadbala, use `completeShadbala` if available; otherwise emit a typed limitation/absence rather than falsely labeling partial Shadbala as full. All evidence IDs must be deterministic and unique within one chart; paths and rule codes must not include a user's name, DOB, coordinates, or other direct identifiers.

    Update all existing evidence-pool entries with stable ruleReferenceCode/valueType/canonicalValue values as well, so downstream sanitization never needs to fall back to narrative fields. Keep old text fields for current presentation only and explicitly document that the AI serializer must ignore them.

    AVOID: generating new astronomical calculations, changing evidence facts from the current engine, assigning unverified source verses, converting free-text descriptions into new rules, or creating thousands of evidence rows for the complete historical/future Dasha tree. USE: deterministic typed values from the current context and exact active period boundaries.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run test:timing-lineage`
  </verify>
  <done>
    Evidence includes D1, D9, D10, Shadbala, Bhava Bala, Chalit, Dosha state, current MD/AD/PD start/end boundaries, Ashtakavarga, transit and Jaimini facts. Each record has unique deterministic ID, stable ruleReferenceCode, declared valueType and canonicalValue. Existing descriptions remain presentation-only; no raw birth details are added to evidence.
  </done>
</task>

<task type="auto" effort="high">
  <name>Add provenance and structural-fact regression tests</name>
  <files>
    `backend/tests/engine-provenance.test.ts`
  </files>
  <action>
    Create deterministic fixtures using an existing canonical golden profile with explicit UTC evaluation time. Run the existing shared calculation path and assert the new fields against the facts already present in the context; do not hard-code unverified astrological interpretations.

    Assert: `calculationManifest.dashaYearDays === 365.25`; `panchanga.isDayBirth` is true/false for known day/night test fixtures and null when the horizon result is unavailable; retrogradeDignityModifier equals the already-computed dignity modifier; aspectKind/houseDistance agree with the existing aspectDescription and exact Parashari house distance; Dosha mitigation codes correspond exactly to the underlying current predicates.

    Assert: every EvidenceRecord includes a recognized ruleReferenceCode/valueType/canonicalValue; evidence IDs are unique; D10 records cover the expected nine planets; classical-full Shadbala records use `completeShadbala` totals; Bhava Bala has 12 house records; Chalit has the expected planet placements; both current boundaries for MD/AD/PD have valid ISO timestamps exactly equal to their source DashaPeriod start/end values; paths contain no direct profile identifiers.

    Include negative tests for absent `completeShadbala` (must not claim classical-full totals) and unknown evidence rule codes/value types. Preserve existing golden-vector and reference suite expectations.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run test:timing-lineage`
    `npm --workspace=@astroworld/backend run test:precision-core`
    `npm --workspace=@astroworld/backend run test:phase10:calculation-truth`
    `npm --workspace=@astroworld/backend run test:phase12:independent-lunar`
  </verify>
  <done>
    Tests prove typed fields are directly derived from existing engine values, evidence identity/path/value metadata is deterministic and complete, active Dasha timestamps match the exact source periods, and existing astronomical golden vectors remain unchanged.
  </done>
</task>

</tasks>

<verification>
After all tasks, verify:
- [ ] All new structural fields are sourced from existing calculation results; no formulas or expected calculations were changed.
- [ ] Every evidence record has a recognized code, declared value type, canonical primitive value, stable path and unique ID.
- [ ] D10, complete Shadbala, Bhava Bala, Chalit, Dosha and exact current MD/AD/PD boundaries are covered.
- [ ] Current frontend/report descriptions still compile and remain populated.
- [ ] Backend typecheck, unit/provenance tests, timing-lineage, precision, Phase 10 and Phase 12 suites pass.
</verification>

<success_criteria>
- [ ] All three tasks verified with GitHub Actions output.
- [ ] No unversioned prose is needed by the upcoming AI serializer to derive structural facts.
- [ ] No direct birth identifiers are introduced into evidence identifiers or fact paths.
- [ ] One task per commit; merge only through protected-main PR.
</success_criteria>