# SPEC.md — AstroWorld AI Integration Architecture & Technical Specification

> **Status**: `FINALIZED`
>
> **Finalization Record**: Product Owner authorization received 2026-12-05. Architecture contracts and initial phase-gate decisions are resolved in this document. Implementation may proceed only through the approved GSD SPEC → PLAN → EXECUTE → VERIFY → COMMIT protocol; scope-changing decisions require a versioned specification amendment before execution.

---

## 1. Status & Metadata

| Field | Value |
|---|---|
| **Document** | `.gsd/SPEC.md` |
| **Phase** | Phase 0.2 — AI Integration Architecture & Technical Specification (Architecture Acceptance Edition) |
| **Status** | `FINALIZED` |
| **Baseline Audit** | Phase 0.1 (Repository HEAD `bc0da8a` on `main`) |
| **Target Systems** | `@astroworld/frontend`, `@astroworld/backend`, `@astroworld/shared`, `astroworld-ai` (new Python service), Supabase PostgreSQL |

---

## 2. Product Objective

Design a production-grade, source-grounded, privacy-preserving Vedic astrology AI service (`astroworld-ai`) built with Python (FastAPI + Pydantic) and integrated behind the existing AstroWorld Express backend.

The AI layer must:
1. **Never compute or alter astronomical/astrological facts** — all planetary positions, Vargas, Dashas, Shadbala, Ashtakavarga, Yogas, Jaimini Karakas, Panchanga, and Gochara scans remain computed exclusively by `@astroworld/shared` (TypeScript).
2. **Reason strictly over field-level allowlisted structural facts** (`SanitizedCanonicalChart` v1.0) with all unversioned interpretive prose stripped, paired with licensed classical texts and active, human-approved astrology rules evaluated via a **restricted typed fact registry**.
3. **Strictly separate deterministic `verifiedFindings[]` from LLM-generated `explanation`** — Python evaluates typed rule predicates pinned to immutable `fact_registry_version`, `template_registry_version`, and `contradiction_registry_version` values plus a closed `analytical_pillar` and `evidence_role` against chart facts using non-executable `{{variable_id}}` templates to produce deterministic `RuleEvaluationResult` records and `verifiedFindings[]` (including deterministic `confidenceBasis`, coded `contradictions[]`, and coded `limitations[]`), then invokes the LLM solely to explain those findings with mechanical guardrails only (without claiming deterministic semantic verification of free-form prose).
4. **Enforce strict privacy, consent, Express service-role user-isolation predicates (`userId` on all user tables), hardened PostgreSQL view-owner isolation (`astroworld_ai_view_owner` + `astroworld_ai_reader`), exact temporal cache precision, fail-closed multi-source edition licensing on chunks, embeddings, and rule-derived text, and capability-scoped tool authorization.**

---

## 3. Scope and Exclusions

### In Scope
- `SanitizedCanonicalChart` v1.0 contract with explicit field-level allowlists for every nested DTO, removal of unversioned interpretive prose (`YogaFact.classicalRule`, `DoshaFact.mitigatingFactors`, `TimingSignal.title`, `TimingSignal.activeFactors`, `TransitPlanet.aspectDescription`, `ShadbalaFactor.verdict`, etc.), and candidate-only `candidateTimingSignals`.
- Restricted typed `FactSelectorRegistry` for `condition_spec`, deterministic `RuleEvaluationResult`, and separated `verifiedFindings[]` vs `explanation` response architecture.
- PII-redaction boundary, sensitive-data posture, best-effort regex scrubbing disclaimer, external-LLM consent/disclosure rules, and intent-based `ModelPromptContext` minimization.
- Express <-> Python internal APIs (`POST /internal/v1/interpret` and `POST /internal/v1/engine/timing-scan`) with single-use `jti` capability authorization (`allowedFromUtc`, `allowedToUtc`), strict 1,825-day horizon limits, and exact `Math.floor(horizonDays / 120) + 1` sampling validation.
- Hardened PostgreSQL security model separating `astroworld_table_owner` (`FORCE ROW LEVEL SECURITY`), `astroworld_ai_view_owner` (`NOSUPERUSER`, `NOBYPASSRLS`, non-table-owner, RLS-filtered `SELECT`), and `astroworld_ai_reader` (`NOSUPERUSER`, `NOBYPASSRLS`, `security_barrier` views only), plus `astrology_rules.active_version_id` resolution, `embedding_models` approval lifecycle, and mandatory Express service-role `userId` ownership filtering on all user-owned tables.
- Fail-closed multi-source lineage (`rule_version_source_lineage`) conjunction and granular 8-flag rights enforcement across knowledge chunks, local vs external embeddings (`allow_local_embedding` vs `allow_external_embedding_transmission`), citations, and rule-derived text (`effectTemplate`, `qualificationConditions`, `contradictionNotes`), including revocation handling.
- Exact-timestamp temporal caching for boundary-sensitive Dasha/transit outputs, HMAC-SHA256 keyed birth-input caching, operational quotas/timeouts, safety guardrails, and phased rollout.

### Explicit Exclusions (Out of Scope)
- **No reuse of abandoned AI experiments:** Previous AI prompts, legacy consultation code, or removed prototypes are permanently excluded and must not be restored or referenced.
- **No astronomical calculations in Python or via LLMs:** Python must never calculate Ephemeris longitudes, Ayanamsha, Lagna, Vargas, Dashas, or Transits.
- **No full-application migration to Python:** React frontend, Express API gateway, `@astroworld/shared`, and Supabase Auth remain TypeScript/Node.
- **No automatic promotion of research material into production:** Candidate rules and extracted texts require explicit approval by a server-verified `astrology_editor` (`reviewer_id != created_by`) before production visibility.
- **No `specialPoints` in AI v1.0:** The entire existing `specialPoints` object (`shared/engine/specialPoints.ts`) is excluded from `SanitizedCanonicalChart` v1.0 by default.
- **No implementation in Phase 0.2:** No TypeScript/Python source files, `package.json` edits, or SQL migrations are created in this phase.

---

## 4. Architecture Overview

AstroWorld uses a **Gateway-Mediated Split Architecture** with strict privilege separation:
- **Express (`@astroworld/backend`)** is the sole public API gateway, user authenticator, chart ownership enforcer, consent/quota gatekeeper, HMAC-keyed cache owner, PII redaction boundary, one-time capability issuer, and deterministic calculation owner.
- **Python AI Service (`astroworld-ai`)** is an internal-only FastAPI + Pydantic reasoning service behind Express. It **never** receives `SUPABASE_SERVICE_ROLE_KEY`, end-user tokens, or raw birth inputs. It connects to PostgreSQL solely as `astroworld_ai_reader` (`NOSUPERUSER`, `NOBYPASSRLS`) querying `ai_readonly.v_approved_*` views owned by a separate non-table-owner `astroworld_ai_view_owner` (`NOSUPERUSER`, `NOBYPASSRLS`).
- **Deterministic Findings First, LLM Explanation Second:** Python evaluates typed `condition_spec` predicates against `FactSelectorRegistry` to build `RuleEvaluationResult[]` and deterministic `verifiedFindings[]`. The LLM generates only `explanation` over `verifiedFindings[]`, respecting `allow_external_llm_transmission` on both chunks and rule-derived text.

```mermaid
flowchart LR
    User["React SPA (@astroworld/frontend)"] -->|"HTTPS + HttpOnly Cookies + X-CSRF-Token"| Express["Express Gateway (@astroworld/backend)"]
    Express -->|"Deterministic Calculations"| Shared["@astroworld/shared (astronomy-engine / swisseph)"]
    Express -->|"Service Role + Server-Derived userId Predicates (RLS Bypass Defense-in-Depth)"| DB[("Supabase PostgreSQL & Auth")]
    Express -->|"POST /internal/v1/interpret (HMAC-SHA256 + SanitizedCanonicalChart + One-Time Capability)"| PyAI["Python AI Service (FastAPI + Pydantic)"]
    PyAI -->|"POST /internal/v1/engine/timing-scan (HMAC-SHA256 + One-Time Capability)"| Express
    PyAI -->|"astroworld_ai_reader -> ai_readonly.v_approved_* (approved models/chunks/rules + BOOL_AND lineage rights)"| DB
    PyAI -->|"Provider-Independent LLM Adapter (Minimized ModelPromptContext + Licensed Text Only)"| LLM["Abstracted LLM Provider"]
```

### Synchronous Consultation Request Sequence

```mermaid
sequenceDiagram
    autonumber
    participant UI as React Frontend
    participant API as Express Gateway
    participant Eng as "@astroworld/shared"
    participant DB as Supabase PostgreSQL
    participant AI as Python AI (FastAPI)
    participant LLM as LLM Provider

    UI->>API: POST /api/ai/interpret { chartId, query, evaluationWindow }
    API->>API: authenticateRequest() -> userId + CSRF + rate/quota + external-AI consent check
    API->>DB: SELECT * FROM kundli_charts WHERE id=chartId AND user_id=userId
    API->>Eng: Lookup HMAC-keyed natal cache + exact-evalDateUtc temporal state (or compute canonical chart)
    API->>API: sanitizeChartForAI() (strict field allowlists, zero unversioned prose) -> SanitizedCanonicalChart
    API->>API: Issue one-time timingScanCapabilityToken (sub, chartId, requestId, ops, allowedFromUtc, allowedToUtc, jti, exp)
    API->>DB: Load user_ai_preferences + ACTIVE consented user_memory_items + bounded turns
    API->>AI: POST /internal/v1/interpret (HMAC w/ X-Key-Id, no PII, no Supabase tokens)
    opt Multi-year timing query within capability bounds (single batched call)
        AI->>API: POST /internal/v1/engine/timing-scan (HMAC + timingScanCapabilityToken)
        API->>API: Verify HMAC + nonce + capability (exp, atomic one-time jti, requestId, ops, interval in [allowedFromUtc, allowedToUtc] <= 1825d)
        API->>DB: Load kundli_charts by token.chartId AND token.sub
        API->>Eng: timingScan.ts (reject > 120 samples per step formula; never silently truncate)
        API-->>AI: Deterministic TimingScanResponse + generatedEvidenceRecords
    end
    AI->>DB: Query ai_readonly.v_approved_* via astroworld_ai_reader (approved models, active_version_id, date/rights filters)
    AI->>AI: Verify pinned fact_registry_version & template_registry_version -> evaluate condition_spec & {{variable_id}} templates -> deterministic verifiedFindings[] (fail-closed quarantine on incompatible versions)
    AI->>AI: Enforce BOOL_AND allow_external_llm_transmission on chunks & rule-derived text; build minimized ModelPromptContext
    AI->>LLM: Grounded prompt (verifiedFindings[] + permitted slices only -> generate explanation)
    LLM-->>AI: Candidate explanation referencing verifiedFindings[].findingId
    AI->>AI: Mechanical guardrails on explanation (findingId refs, forbidden unbacked dates, disclaimers) + server-hydrated citations
    AI-->>API: InterpretResponse (verifiedFindings[], explanation, deterministic contradictions/limitations)
    API->>DB: Persist ai_conversations, ai_messages (chartId + chartContentHashSha256, no raw PII) & audit_logs
    API-->>UI: 200 OK structured AI response
```

---

## 5. System Responsibilities

| Component | Owned Responsibilities | Explicitly Forbidden |
|---|---|---|
| **React Frontend (`@astroworld/frontend`)** | UI rendering, chart visualization, authenticated requests with HttpOnly cookies + `X-CSRF-Token`, explicit AI consent capture, user memory/preference management, distinguishing `verifiedFindings[]` from `explanation` in UI. | Calling Python directly; holding Supabase service keys; running AI prompts; storing auth tokens in `localStorage`. |
| **Express Gateway (`@astroworld/backend`)** | User auth (`authMiddleware.ts`), mandatory server-derived `userId` isolation on all service-role queries (`kundli_charts`, `ai_*`, `user_*`, exports, deletions), external-AI consent enforcement, authoritative calculation (`providerRuntime.ts`), HMAC-keyed caching (with exact `evaluationDateUtc` & rights invalidation), strict field-level allowlist DTO sanitization, one-time capability issuance/consumption, `timingScan.ts` execution, rate/quota limits, persistence of conversations/memory/audit logs, server-verified editorial/governance role derivation. | Delegating auth/ownership to Python; relying on Supabase RLS when using `SUPABASE_SERVICE_ROLE_KEY`; omitting `user_id` ownership predicates; forwarding user cookies or service-role keys; trusting client/Python-supplied user/chart/conversation IDs or editorial roles; exposing unversioned prose in `SanitizedCanonicalChart`. |
| **Shared Engine (`@astroworld/shared`)** | Pure deterministic Vedic calculations (`computeCanonicalChart`, `vargas`, `dasha`, `shadbala`, `ashtakavarga`, `yogas`, `jaimini`, `panchanga`, `transits`, `timingScan`). | Network calls, database access, LLM calls, or embedding user PII in fingerprints. |
| **Python AI Service (`astroworld-ai`)** | FastAPI endpoints, Pydantic schema validation, intent classification, deterministic rule evaluation against `FactSelectorRegistry` (`RuleEvaluationResult`), deterministic construction of `verifiedFindings[]`, external-transmission licensing enforcement across chunks AND rule-derived text, intent-based prompt minimization, provider-independent LLM orchestration for `explanation`, mechanical post-generation checks. | Holding `SUPABASE_SERVICE_ROLE_KEY`; querying raw PostgreSQL base/user tables; writing to DB; computing astronomy; allowing LLMs to author `verifiedFindings[]` or invent conclusions/dates/citations; sending chunks or rule text lacking `allow_external_llm_transmission = true` to external LLMs; claiming semantic verification of arbitrary LLM prose. |
| **Supabase PostgreSQL** | Auth (`auth.users`), user tables (`profiles`, `kundli_charts`, `ai_*`, `user_memory_items`), knowledge/licensing/embedding/rule/lineage/citation/approval tables (`FORCE ROW LEVEL SECURITY`), DB-enforced submitter != approver trigger, `astroworld_ai_view_owner` RLS-filtered `ai_readonly.v_approved_*` views. | Granting `astroworld_ai_reader` or `astroworld_ai_view_owner` superuser/table ownership/`BYPASSRLS`/write privileges, or exposing unapproved/expired/unlicensed rows. |

---

## 6. Data Contracts

### 6.1 `SanitizedCanonicalChart` (v1.0) — Structural-Only Allowlist Contract

`AIInterpretationContext` (`shared/engine/types.ts:598-623`) **MUST NOT** be serialized directly to Python or an LLM. Express's `sanitizeChartForAI()` MUST construct `SanitizedCanonicalChart` v1.0 via **strict field-level allowlists** (`pick`), stripping **all** unversioned interpretive prose, heuristic thresholds, and PII, and retaining **only structural facts, numeric metrics, and stable enums/codes**.

#### Status Legend
- **`M` (Mandatory):** Always present and non-null in `SanitizedCanonicalChart` v1.0.
- **`O` (Optional):** May be `null`/omitted when absent or omitted by configuration.
- **`C` (Conditional):** Present only when an explicit precondition holds.
- **`[Enhancement]`:** Required Phase 1 engine/serializer work where current `@astroworld/shared` does not yet expose the exact structural enum/field directly.

#### Top-Level Contract

| Contract Field | Req | Source in `@astroworld/shared` | Notes & Enhancements |
|---|---|---|---|
| `schemaVersion` | `M` | Literal `"1.0"` | Set by `sanitizeChartForAI()`. |
| `chartRefId` | `M` | Server-issued opaque UUID (`kundli_charts.id` or ephemeral `ch_<uuid>`) | Never a name or `computeProfileFingerprint()`. |
| `chartContentHashSha256` | `M` | 64-char lowercase hex SHA-256 | See §6.6 (excludes timestamps, `chartRefId`, `requestedWindowUtc`). |
| `evaluationContext` | `M` | `{ evaluationDateUtc, ageYearsFloor?, ageBracket?, gender?, requestedWindowUtc? }` | Integer age floor only; `gender` is `C`. No exact DOB. |
| `calculationManifest` | `M` | `AIInterpretationContext.calculationManifest` (`types.ts:578-596`) | Always populated at runtime (`canonicalChart.ts:474-492`). **`[Enhancement: add dashaYearDays: 365.25]`**. |
| `ascendant` | `M` | `AIInterpretationContext.ascendant` (`types.ts:144-155`) | Always populated (`canonicalChart.ts:270-277`). |
| `planets` | `M` | `AIInterpretationContext.planets` (`types.ts:119-142`) | Always 9 structural items (`Sun`..`Ketu`). |
| `houses` | `M` | `AIInterpretationContext.houses` (`types.ts:157-165`) | Always 12 Whole Sign houses (`significance` excluded). |
| `chalit` | `M` | `AIInterpretationContext.chalit` (`types.ts:358-367`, `chalit.ts:260-269`) | Typed `?` in `types.ts:607`; always populated by `canonicalChart.ts:307`. |
| `vargas` | `M` | `AIInterpretationContext.vargas` (`types.ts:177-187`, `vargas.ts:394-403`) | All 16 codes (`D1..D60`) + `vargaConventions: { d60Method }` (`purpose` excluded). |
| `panchanga` | `M` | `AIInterpretationContext.panchanga` (`types.ts:189-224`) | **`[Enhancement: expose isDayBirth: boolean \| null]`** (`canonicalChart.ts:347-353` currently keeps `isDayBirthSolar` local). |
| `upgrahas` | `O` | `AIInterpretationContext.upgrahas` (`types.ts:385-398`, `upgrahas.ts:349-393`) | Typed `?` in `types.ts:608`; populated at runtime (`significance` excluded). |
| `dasha` | `M` | `AIInterpretationContext.dasha` (`types.ts:238-258`, `dasha.ts:44-209`) | Bounded `mahadashaTimeline` (MD + AD; PD only for active MD/AD or `requestedWindowUtc`). |
| `strength` | `M` | `AIInterpretationContext.strength` (`types.ts:420-429`, `shadbala.ts:945-979`) | Uses `completeShadbala` (`classical_full`); excludes unversioned `verdict`. |
| `yogas` | `M` | `AIInterpretationContext.yogas` (`types.ts:431-443`, `yogas.ts:10-393`) | 14 structural Yoga items (`classicalRule` & `effects` excluded). |
| `doshas` | `M` | `AIInterpretationContext.doshas` (`types.ts:445-455`, `yogas.ts:295-392`) | `kuja_dosha`, `kala_sarpa` (`mitigatingFactors`, `description`, `remedies` excluded; structured `mitigationCodes[]` added). |
| `jaimini` | `M` | `AIInterpretationContext.jaimini` (`types.ts:479-509`, `jaimini.ts:94-252`) | Structural karakas, Karakamsa, AL, UL, A10 (`CharaKaraka.signification` excluded). |
| `ashtakavarga` | `M` | `AIInterpretationContext.ashtakavarga` (`types.ts:511-518`, `ashtakavarga.ts:108-198`) | 7-planet `bav`, 12-sign `sav` (337), strong/average/weak signs. |
| `transits` | `M` | `AIInterpretationContext.transits` (`types.ts:538-552`, `transits.ts:191-269`) | Structured `aspectKind`/`houseOffset` enums (`aspectDescription` & `sadeSati.description` excluded). |
| `candidateTimingSignals` | `M` | `AIInterpretationContext.timingSignals` (`types.ts:564-576`, `predictions.ts:17-139`) | **Candidate signals only (`candidateOnly: true`) — NOT validated classical conclusions.** `title`, `activeFactors`, and `summary` excluded. |
| `evidencePool` | `M` | `AIInterpretationContext.evidencePool` (`types.ts:554-562`, `provenance.ts:25-178`) | **`[Enhancement: expand provenance.ts to cover D10, completeShadbala, Bhava Bala, Chalit, Doshas, exact Dasha boundaries, and valid factPaths]`**. |
| `specialPoints` | **EXCLUDED** | `AIInterpretationContext.specialPoints` (`types.ts:622`, `specialPoints.ts:1984-2093`) | **Excluded in full for AI v1.0** (see §6.1.2). |

#### 6.1.1 Field-Level Allowlists for Every Nested DTO (Zero Unversioned Prose)

| Nested DTO | Strict Allowlisted Fields (Structural / Numeric / Enum / Code Only) | Explicitly Excluded Fields & Rationale |
|---|---|---|
| **`SanitizedCalculationManifest`** | `engineName`, `engineVersion`, `ephemerisDataset`, `zodiacType`, `ayanamshaSystem`, `ayanamshaDegrees`, `houseSystem`, `lunarNodeType`, `nutationApplied`, `timeScaleUsed`, `licenseComplianceMode`, `dashaYearDays` (`365.25` `[Enhancement]`) | `observerLatitude`, `observerLongitude`, `timezoneIana`, `utcOffsetSeconds`, `isDstActive` (geo/time PII); `computedAtUtcIso` (moved to envelope so hash stays stable). |
| **`AscendantInfo`** | `tropicalLongitude`, `siderealLongitude`, `sign`, `signIndex`, `degreeInSign`, `formattedDegree`, `nakshatra`, `nakshatraNumber`, `nakshatraLord`, `pada` | *(None — purely structural)* |
| **`SanitizedPlanetPosition`** | `name`, `sanskritName`, `tropicalLongitude`, `siderealLongitude`, `sign`, `signIndex`, `degreeInSign`, `formattedDegree`, `houseNumber`, `nakshatra`, `nakshatraNumber`, `nakshatraLord`, `pada`, `speed`, `retrograde`, `combust`, `combustionLevel`, `dignity`, `dignityScore`, `signLord`, `naturalRelationshipToLord`, plus optional `retrogradeDignityModifier?: 'VAKRI_NEECHA_UCHCHA_PHALA' \| 'VAKRI_UCHCHA_NEECHA_PHALA' \| 'NONE'` (`[Enhancement]` mapped from `dignity.ts:37`) | **`PlanetPosition.retrogradeDignityNote`** (unversioned interpretive prose; replaced by typed enum `retrogradeDignityModifier`). |
| **`SanitizedHouseInfo`** | `houseNumber`, `sign`, `signIndex`, `lord`, `occupants`, `aspectingPlanets` | **`HouseInfo.significance`** (`canonicalChart.ts:96-109` — unversioned interpretive prose). |
| **`ChalitChart` (`ChalitBhava`, `ChalitPlanetPlacement`, `midheaven`)** | `bhavas[]`: `houseNumber`, `bhavaMadhya`, `bhavaMadhyaFormatted`, `bhavaMadhyaSign`, `bhavaMadhyaSignIndex`, `aarambhSandhi`, `aarambhSandhiFormatted`, `viramSandhi`, `viramSandhiFormatted`, `occupants`, `spanDegrees`. `planets[]`: `planet`, `siderealLongitude`, `rashiHouse`, `chalitHouse`, `shifted`, `shiftDirection`, `awasiyaBalaShashtiamsha`, `awasiyaBalaPercent`, `bhavaHalf`. `midheaven`: `longitude`, `sign`, `degreeInSign`, `formattedDegree` | *(None — purely geometric/numerical)* |
| **`SanitizedVargaChart` & `VargaPlanetPlacement`** | `VargaChart`: `code`, `name`, `sanskritName`, `divisionNumber`, `ascendantSign`, `ascendantSignIndex`, `planets`, `specialAmshaNames` (`O`). `VargaPlanetPlacement`: `planet`, `sourceSign`, `vargaSign`, `vargaSignIndex`, `degreeInVargaSign`, `houseNumber`, `dignity`. Top-level `vargaConventions`: `{ d60Method }` | **`VargaChart.purpose`** (`vargas.ts:50-65` — unversioned interpretive prose). |
| **`SanitizedPanchangaFacts`** | `tithi` (`number`, `name`, `paksha`, `completedPercent`), `vara` (`number`, `name`, `rulingPlanet`), `nakshatra` (`number`, `name`, `lord`, `pada`, `completedPercent`), `yoga` (`number`, `name`), `karana` (`number`, `name`, `type`), `ayanamsa` (`type`, `valueDegrees`, `formatted`), `isDayBirth` (`boolean \| null` `[Enhancement]`) | `sunriseUtc`, `sunsetUtc` (coordinate triangulation risk). |
| **`SanitizedUpgrahasFacts` & `SanitizedUpgrahaInfo`** | `UpgrahasFacts`: `dhuma`, `vyatipata`, `parivesha`, `indrachapa`, `upaketu`, `mandi`, `gulika`, optional `kala`, `mrityu`, `ardhaprahara`, `yamaghantaka`, `allUpgrahas`. `UpgrahaInfo`: `name`, `sanskritName`, `associatedPlanet`, `calculationType`, `siderealLongitude`, `sign`, `signIndex`, `degreeInSign`, `formattedDegree`, `houseNumber`, `nakshatra`, `pada` | **`UpgrahaInfo.significance`** (`upgrahas.ts:86-340` — unversioned interpretive prose). |
| **`SanitizedDashaFacts` & `DashaPeriod`** | `balanceAtBirth`: `rulingLord`, `balanceYears`, `balanceMonths`, `balanceDays`, `fullDurationYears`. `currentHierarchy`: `mahadasha`, `antardasha`, `pratyantardasha`. `mahadashaTimeline`: bounded `DashaPeriod` items (`level`, `lord`, `subLord`, `pratyantarLord`, `startDateIso`, `endDateIso`, `durationYears`, `path`, `activeNow`) | Unbounded future/past `pratyantardashas` outside active MD/AD or `requestedWindowUtc`. |
| **`SanitizedStrengthFacts` (`SanitizedShadbalaFactor`, `BhavaBalaItem`, `PlanetaryAvasthas`)** | `primaryMethodology: "classical_full"`, `shadbala` (from `completeShadbala`) & optional `shadbalaPartial`: `planet`, `sthanaBala`, `digBala`, `kalaBala`, `chestaBala`, `naisargikaBala`, `drikBala`, `totalVirupas`, `totalRupas`, `requiredVirupas`, `strengthRatio`, `meetsClassicalMinimum` (`boolean`: `totalVirupas >= requiredVirupas`, derived cleanly from `1.0` classical threshold), `rank`, `ishtaPhala`, `kashtaPhala`, `subBreakdown` (`sthana`, `dig`, `kala`, `chesta`, `drik`). `bhavaBala`: `houseNumber`, `sign`, `lord`, `bhavadhipatiBala`, `bhavaDigBala`, `bhavaDrishtiBala`, `totalVirupas`, `totalRupas`, `rank`. `avasthas`: `planet`, `baladi`, `jagradadi`, `deeptadi`, `functionalNature` | **`ShadbalaFactor.verdict`** (`shadbala.ts:645-647` uses unversioned `1.15`/`0.95` heuristic cutoffs instead of classical `1.0` minimum); `strength.shadbala` (`classical_partial`) omitted by default; `methodology.notes` omitted from `SanitizedStrengthFacts` (metadata only in manifest/docs). |
| **`SanitizedYogaFact`** | `id`, `name`, `category`, `present`, `formingPlanets`, `housesInvolved`, `structuralRuleCode` (`"YOGA_" + id.toUpperCase()`, e.g. `"YOGA_GAJAKESARI"`), `sourceReferenceCode` (`bphsReference` kept ONLY as unapproved provenance tag, never treated as approved rule text), `interpretationStatus`, `schoolDependent` | **`YogaFact.classicalRule`** (unversioned free-text rule description) and **`YogaFact.effects`** (unversioned interpretive prose). |
| **`SanitizedDoshaFact`** | `id`, `name`, `present`, `structuralConditionCode` (`"DOSHA_" + id.toUpperCase()`), `mitigationCodes` (`('MARS_IN_OWN_SIGN' \| 'MARS_EXALTED' \| 'JUPITER_FULL_ASPECT_ON_MARS' \| 'SATURN_FULL_ASPECT_ON_MARS')[]` `[Enhancement]` replacing free text; `kala_sarpa` emits `[]` because `yogas.ts:368-371` currently hardcodes generic strings), `schoolDependent`, `interpretationStatus` | **`DoshaFact.mitigatingFactors`** (includes generic unverified strings in `yogas.ts:368-371`), **`DoshaFact.description`**, **`DoshaFact.remedies`**, and unversioned **`DoshaFact.severity`** (`yogas.ts:319` derives `'MILD'`/`'MEDIUM'` from heuristic `mitigating.length`, whereas classical rules determine qualification). |
| **`SanitizedJaiminiFacts` & `SanitizedCharaKaraka`** | `JaiminiFacts`: `charaKarakas`, `atmakaraka`, `amatyakaraka` (`O`), `amatyakarakaDetails` (`O`: `planet`, `degreeInSign`, `formattedDegree`, `d1Sign`, `d1House`, `d9Sign`, `d9House`, `d10Sign`, `d10House`), `karakaScheme` (`O`), `karakamsaSign`, `karakamsaNavamshaSign`, `tenthFromKarakamsaNavamsha` (`O`: `sign`, `signIndex`, `occupants`), `arudhaLagna` (`sign`, `houseNumber`), `upapadaLagna` (`sign`, `houseNumber`), `rajyaPadaA10` (`O`: `sign`, `signIndex`, `houseNumber`). `CharaKaraka`: `role`, `planet`, `degreeInSign`, `formattedDegree`, `sign` | **`CharaKaraka.signification`** (`jaimini.ts:23-29` — unversioned interpretive prose) and display string `CharaKaraka.roleName` (redundant with `role` enum `'AK'..'DK'`). |
| **`AshtakavargaFacts`** | `bav`, `sav`, `sarvashtakavargaTotal`, `strongSigns`, `averageSigns`, `weakSigns` | *(None — purely numerical/structural)* |
| **`SanitizedTransitFacts` & `SanitizedTransitPlanet`** | `TransitFacts`: `queryDateIso`, `planets`, `solarIngress` (`O`: `timestampUtc`, `targetSign`), `sadeSati`: `{ active, phase, saturnSign, moonSign }`. `TransitPlanet`: `planet`, `siderealLongitude`, `sign`, `degreeInSign`, `formattedDegree`, `retrograde`, `natalLagnaHouse`, `chandraLagnaHouse`, `ashtakavargaBindus`, `parashariAspectsToNatal[]` (`natalPlanet`, `type: 'PARASHARI'`, `aspectKind: 'CONJUNCTION' \| 'PARASHARI_7TH' \| 'MARS_4TH' \| 'MARS_8TH' \| 'JUPITER_5TH' \| 'JUPITER_9TH' \| 'SATURN_3RD' \| 'SATURN_10TH'`, `houseDistance: 1..12` `[Enhancement]`), `westernOptionalAspectsToNatal[]` (`C`: only if `includeWesternOverlay === true`, with `natalPlanet`, `type: 'WESTERN_OPTIONAL'`, `aspectKind: 'TRINE_120' \| 'SQUARE_90' \| 'SEXTILE_60' \| 'OPPOSITION_180'`, `orbDegrees`) | **`TransitPlanet.aspectsToNatal[].aspectDescription`** (`transits.ts:43,58,78` — replaced by `aspectKind` + `houseDistance`/`orbDegrees`) and **`sadeSati.description`** (`transits.ts:244-252` — unversioned interpretive prose). |
| **`SanitizedCandidateTimingSignal`** | `id`, `domain`, `precision`, `exactTimestampUtc`, `windowStartIso`, `windowEndIso`, `confluenceBasis`, `evidenceIds`, `candidateOnly: true` | **`TimingSignal.title`**, **`TimingSignal.activeFactors`**, and **`TimingSignal.summary`** (`predictions.ts:37-136` — unversioned narrative/interpretive strings). **Treated strictly as non-authoritative candidate signals, NOT validated classical conclusions.** |
| **`SanitizedEvidenceRecord`** | `evidenceId`, `category`, `sourceSystem`, `ruleReferenceCode`, `factPath`, `factValue` (`factPath` aligned to stable JSON pointer / registered selector) | **`EvidenceRecord.description`** (contains interpretive commentary such as `provenance.ts:128,174`). |
| **Root Exclusions** | — | `birthProfile`, `ephemeris`, `generatedAtIso` (envelope-only), `pastCalibration`, and entire `specialPoints` object (`shared/engine/specialPoints.ts`). |

#### 6.1.2 `specialPoints` Exclusion & Future Admission Gate
The entire existing `specialPoints` object (`shared/engine/specialPoints.ts` — including `induLagna`, `yogiAvayogi`, `bhriguBindu`, `fertilitySphutas`, `latta`, `karmicNakshatras`, `pushkaraSummary`, `planetAnalyses`, `tripushkaraYoga`, `vaisheshikamsha`, `ayurvedicTridosha`, `kotaChakra`, `lajjitadiAvasthas`, `lalKitabTevas`, `nabhasaYogas`, `tajikaSahams`, `academicStream`) **MUST BE EXCLUDED by default from `SanitizedCanonicalChart` v1.0**.

Future inclusion of any individual sub-module requires ALL five gates:
1. Documented mathematical/astrological calculation methodology.
2. Explicit school/tradition attribution.
3. Deterministic golden/edge-case unit tests in `backend/tests/` or `backend/scripts/`.
4. Structured `EvidenceRecord` provenance and source edition/verse references.
5. Explicit `SanitizedCanonicalChart` schema version bump (`"1.1"` or `"2.0"`).

### 6.2 Shadbala Representation (`SanitizedStrengthFacts`)
Verified against `shared/engine/shadbala.ts:637-671, 945-979`:
- `shadbala` (`M`): Populated exclusively from `AIInterpretationContext.strength.completeShadbala` (`classical_full` across `Sun..Saturn`, including `subBreakdown`), computing `meetsClassicalMinimum = totalVirupas >= requiredVirupas` and omitting `ShadbalaFactor.verdict` (`1.15`/`0.95` heuristic thresholds).
- `primaryMethodology` (`M`): `"classical_full"`.
- `shadbalaPartial` (`O`): Mapped from `strength.shadbala` (`classical_partial`); omitted by default.
- `bhavaBala` (`M`): 12 `BhavaBalaItem` records.
- `avasthas` (`M`): 9 `PlanetaryAvasthas` records.

### 6.3 Transit Aspect Separation (`SanitizedTransitPlanet`)
`shared/engine/transits.ts:63-82` combines `PARASHARI` and `WESTERN_OPTIONAL` in `aspectsToNatal`. `SanitizedCanonicalChart` separates them into `parashariAspectsToNatal` (`M`) and conditional `westernOptionalAspectsToNatal` (`C`, present **only** if `userPreferences.includeWesternOverlay === true`), replacing `aspectDescription` free text with typed `aspectKind` enums + `houseDistance` / `orbDegrees`.

### 6.4 Restricted Typed Fact Registry & `RuleEvaluationResult`

#### 6.4.1 `FactSelectorRegistry`, Immutable Registry Pinning & Version Compatibility
Every `astrology_rule_versions` row MUST pin immutable versions for all registries that can change its evaluation or output:
- `fact_registry_version` (e.g., `1.0`): freezes the exact set of valid condition selectors and types.
- `template_registry_version` (e.g., `1.0`): freezes the exact set of valid placeholders, variable types, and formatters for `effect_template`, `qualification_conditions`, and `contradiction_notes` (§6.4.3).
- `contradiction_registry_version` (e.g., `1.0`): freezes contradiction codes, severity, evidence requirements, mitigation rules, and unresolved-resolution policy (§6.5.3).
- `analytical_pillar`: exactly one required value from the closed `AnalyticalPillar` enum (§6.5.2); it identifies the rule's primary interpretive evidence family.
- `evidence_role`: exactly one required value from `PRIMARY`, `QUALIFYING`, or `CONTEXTUAL`; it controls how a match may contribute to a finding.
- `rule_system`: exactly one required value from `PARASHARI`, `JAIMINI`, or `SHARED_CLASSICAL`; it identifies the interpretive tradition, not the analytical pillar. A `SHARED_CLASSICAL` rule requires editorial evidence that the rule is genuinely common to the traditions supported by the cited edition(s).
All registry pins, `analytical_pillar`, `evidence_role`, and `rule_system` are included in `astrology_rule_versions.content_hash_sha256`, immutable after creation, and exposed in the corresponding evaluation result.

Every leaf predicate in `astrology_rule_versions.condition_spec` MUST reference an exact key from the rule version's pinned `FactSelectorRegistry`. **Arbitrary JSONPath filters (e.g., `planets[?name=='Saturn'].houseNumber`), dynamic expressions, Python `eval`, executable code, or SQL are strictly forbidden.**

- **AST Grammar:** `ALL(children[]) | ANY(children[]) | NOT(child) | LEAF(selector, op, value)`
- **Whitelisted Operators by Data Type:**
  - `enum` (`ZodiacSign`, `PlanetName`, `DignityType`, `NakshatraName`, `SadeSatiPhase`, `CombustionLevel`, `YogaId`, `DoshaId`): `EQ`, `NEQ`, `IN`, `NOT_IN`
  - `integer` (`house_number 1..12`, `nakshatra_number 1..27`, `tithi_number 1..30`, `pada 1..4`, `sav_bindus 0..337`, `bav_bindus 0..8`): `EQ`, `NEQ`, `GT`, `GTE`, `LT`, `LTE`, `IN`, `NOT_IN`
  - `number` (`degree_in_sign`, `strength_ratio`, `total_virupas`, `awasiya_bala_percent`): `GT`, `GTE`, `LT`, `LTE`
  - `boolean` (`retrograde`, `combust`, `shifted`, `present`, `is_day_birth`, `meets_classical_minimum`, `sade_sati.active`): `EQ`
  - `enum_array` (`house.*.occupants`, `house.*.aspecting_planets`, `yoga.*.forming_planets`, `dosha.*.mitigation_codes`): `CONTAINS`, `NOT_CONTAINS`, `CONTAINS_ANY`, `IS_EMPTY`, `LEN_EQ`, `LEN_GTE`
- **Registered Selector Examples (Static Key -> Fixed DTO Location in `fact_registry_version: "1.0"`):**
  - `ascendant.sign`, `ascendant.nakshatra`
  - `planet.<planet_key>.house_number`, `planet.<planet_key>.sign`, `planet.<planet_key>.dignity`, `planet.<planet_key>.retrograde`, `planet.<planet_key>.combust` (where `<planet_key>` is one of the 9 fixed enum keys `sun..ketu`)
  - `house.<1..12>.lord`, `house.<1..12>.occupants`, `house.<1..12>.aspecting_planets`
  - `varga.<varga_code>.planet.<planet_key>.sign`, `varga.<varga_code>.planet.<planet_key>.house_number`, `varga.<varga_code>.planet.<planet_key>.dignity`
  - `shadbala.<classical_planet_key>.strength_ratio`, `shadbala.<classical_planet_key>.meets_classical_minimum`, `bhava_bala.<1..12>.total_virupas`
  - `dasha.current.mahadasha.lord`, `dasha.current.antardasha.sub_lord`, `dasha.current.pratyantardasha.pratyantar_lord`
  - `ashtakavarga.sav.sign_<sign_key>`, `ashtakavarga.bav.<classical_planet_key>.sign_<sign_key>`
  - `transit.<planet_key>.natal_lagna_house`, `transit.<planet_key>.chandra_lagna_house`, `transit.<planet_key>.ashtakavarga_bindus`, `transit.sade_sati.active`, `transit.sade_sati.phase`
  - `yoga.<yoga_id>.present`, `dosha.<dosha_id>.present`, `jaimini.atmakaraka`, `jaimini.amatyakaraka`, `jaimini.karakamsa_navamsha_sign`
- **Compatibility Matrix & Fail-Closed Quarantine:**
  - `SanitizedCanonicalChart.schemaVersion` and the Python evaluator declare an explicit supported version matrix mapping `(evaluatorRelease, chartSchemaVersion)` -> `{supportedFactRegistryVersions, supportedTemplateRegistryVersions, supportedContradictionRegistryVersions}` (v1.0: `schemaVersion: 1.0` pairs with all three registry pins at `1.0`).
  - If an active row from `ai_readonly.v_approved_rule_versions` pins a **retired, unknown, or incompatible** fact, template, or contradiction registry, or has an unknown pillar/evidence role, Python **MUST quarantine/skip** that rule. It must never reinterpret selectors, templates, contradictions, or rule classification using a newer registry. Emit `RULE_SKIPPED_REGISTRY_INCOMPATIBLE` with structured `ruleCode`, incompatible registry name/version, and `ruleVersionId` in limitation context.
- Rule submission and pre-approval transaction gates validate `condition_spec` against the exact pinned `fact_registry_version`, and every parameterized template field against the exact pinned `template_registry_version`.

#### 6.4.2 Deterministic `RuleEvaluationResult`
Before invoking the LLM, Python evaluates active approved compatible rules (`ai_readonly.v_approved_rule_versions`) against `SanitizedCanonicalChart` (and `TimingScanResponse`) and emits:

```json
{
  "evaluationResultId": "eval_uuid",
  "ruleId": "uuid",
  "ruleCode": "RULE_BPHS_10TH_LORD_STRENGTH",
  "ruleVersionId": "uuid",
  "ruleVersionNumber": 3,
  "factRegistryVersion": "1.0",
  "templateRegistryVersion": "1.0",
  "contradictionRegistryVersion": "1.0",
  "analyticalPillar": "DASHA",
  "evidenceRole": "PRIMARY",
  "ruleSystem": "PARASHARI",
  "matched": true,
  "matchedConditionFacts": [
    {
      "selector": "planet.saturn.house_number",
      "observedValue": 10,
      "evidenceId": "EVID_PLANET_SATURN_D1"
    }
  ],
  "supportingEvidenceIds": ["EVID_PLANET_SATURN_D1", "EVID_DASHA_ACTIVE_Moon_Rahu"],
  "citationIds": ["uuid-citation-1"],
  "allowExternalLlmTransmission": true,
  "effectTemplate": "Saturn occupies the {{planet.saturn.house_number}}th house...",
  "qualificationCodes": ["QUAL_CHECK_SHADBALA_RATIO", "QUAL_CHECK_COMBUSTION"],
  "qualificationConditions": ["Evaluate Shadbala ratio and combustion state"],
  "contradictionCode": "CONTRA_STRENGTH_AFFLICTION_MODERATED",
  "contradictionNotes": "Affliction or sub-minimum Shadbala moderates manifestation."
}
```

#### 6.4.3 Non-Executable `effect_template` Grammar & Validation
`astrology_rule_versions.effect_template` (and any parameterized `qualification_conditions` or `contradiction_notes` template strings) uses a **strictly non-executable plain-text placeholder grammar** — keeping `condition_spec` as the sole typed AST:

- **Allowed Grammar:** UTF-8 plain text containing literal static prose and zero-or-more `{{variable_id}}` placeholders where `variable_id` strictly matches `^[a-z][a-z0-9_.]{1,95}$` (e.g., `{{planet.saturn.house_number}}`, `{{dasha.current.mahadasha.lord}}`, `{{matched.primary_evidence_id}}`). This identical grammar applies to every parameterized field: `effect_template`, `qualification_conditions`, `contradiction_notes`, and any approved contradiction/limitation catalog template that accepts variables.
- **Variable Resolution (`TemplateVariableRegistry`):** Every `variable_id` MUST resolve strictly through the immutable `TemplateVariableRegistry` pinned to `ruleVersion.template_registry_version` (mapping each variable to either a registered scalar/enum key in `fact_registry_version` or a fixed match-context constant such as `matched.primary_value`).
- **Strictly Forbidden Constructs:** Jinja2/Handlebars/Mako blocks (`{% ... %}`, `{# ... #}`), Python `eval`/`exec`/f-strings/`str.format`, SQL, loops, conditionals, arithmetic, pipes/filters (`|`), bracket indexing (`[...]`), function calls (`()`), HTML/script tags, or arbitrary object/attribute traversal.
- **Escaping & Type Formatting:** Substituted values are formatted strictly by canonical type formatters (`enum` -> canonical label, `integer`/`number` -> normalized decimal string, `boolean` -> canonical boolean label, ISO date -> UTC ISO-8601 string) and stripped of control characters (`\r`, `\n`, ANSI sequences). Output is plain text only (never interpreted as HTML, Markdown templates, or code).
- **Fail-Closed Null / Missing-Value Handling:** If any referenced `{{variable_id}}` evaluates to `null`, `undefined`, missing optional sub-record, or unregistered key at evaluation time, template rendering **fails closed**: Python MUST NOT emit `"None"`, `"null"`, `"undefined"`, blank gaps, or guessed fallback text. Instead, Python suppresses emitting that `RULE_INTERPRETATION` finding and records deterministic limitation code `TEMPLATE_VARIABLE_UNAVAILABLE` (referencing `ruleCode` and `variable_id`) in `InterpretResponse.limitations[]`.
- **Two-Stage Validation Gate:** The Express editorial API enforces strict grammar + `TemplateVariableRegistry` allowlist validation for **every parameterized field** (`effect_template`, `qualification_conditions`, `contradiction_notes`, and parameterized approved contradiction/limitation templates) both at rule submission (`DRAFT` / `IN_REVIEW`) and inside the approval transaction immediately before transitioning a version to `APPROVED`. Validation also checks the rule's pinned fact/template/contradiction registry versions and each template variable's declared value type. Any unregistered placeholder, malformed delimiter, incompatible registry pin, or forbidden syntax rejects with `422 INVALID_EFFECT_TEMPLATE` or `422 RULE_REGISTRY_INCOMPATIBLE`, as applicable.

### 6.5 Output Separation: `verifiedFindings[]` vs `explanation`

| Output Layer | Producer | Authority & Content | Verification Guarantee |
|---|---|---|---|
| **`verifiedFindings[]`** | **Python Deterministic Engine** (zero LLM authorship across all fields) | Built deterministically from `RuleEvaluationResult[]` (`matched === true`) + registered chart facts + non-executable `effect_template` (§6.4.3) (or deterministic `DIRECT_ASTRONOMICAL_FACT` descriptors). Includes exact `ruleApplications[]`, `evidenceIds[]`, server-hydrated `sourceCitations[]`, deterministic `confidenceBasis`, `timingPrecision`, `exactEventType`, `timingWindow`, and coded `contradictions[]`/`limitations[]`. | **Deterministically verified:** Every rule predicate evaluated `true` under pinned compatible registry versions, every `ruleId`/`ruleVersionId` is active & `APPROVED`, `coreStatement` comes solely from validated plain-text template or engine descriptors, every `evidenceId` resolves to engine output, every citation is server-hydrated from PostgreSQL, and exact dates match exact engine boundary records. |
| **`explanation`** | **LLM via Abstracted Provider** | Natural-language synthesis explaining `verifiedFindings[]` tailored to `query.text`, `userPreferences`, and `approvedMemoryRefs`. Must reference existing `verifiedFindings[].findingId` values and respect multi-source `allow_external_llm_transmission` licensing. | **Mechanical guardrails only (NOT deterministic semantic verification):** Validates JSON schema, checks `findingId` references exist in `verifiedFindings[]`, blocks unrecognized calendar date strings outside `verifiedFindings[]` / `evaluationWindow`, verifies required `HEALTH`/`FINANCE` disclaimers, and labels `explanation` as unverified narrative over `verifiedFindings[]`. AstroWorld **explicitly does NOT claim deterministic semantic verification of arbitrary free-form LLM prose.** |

#### 6.5.1 `verifiedFindings[]` Field-by-Field Ownership, Evidence & Licensing Matrix
Every field of every item in `verifiedFindings[]` is deterministically produced by Python with zero LLM input:

| Field | Producer | Value Type & Deterministic Origin | Evidence Binding | Source & External-LLM Licensing Rule |
|---|---|---|---|---|
| `findingId` | Python Engine | Sequential stable ID (`FND_001`..) assigned deterministically after sorting matched findings. | Binds finding to `explanation.findingExplanations[].findingId`. | Structural ID; always permitted in `ModelPromptContext`. |
| `findingType` | Python Engine | Closed enum: `RULE_INTERPRETATION` \| `DIRECT_ASTRONOMICAL_FACT`. | Derived from evaluator source (matched rule vs engine coordinate/boundary). | Structural enum; always permitted. |
| `domain` | Python Engine | Closed domain enum (`astrology_rules.domain` or resolved chart domain). | Coupled to `ruleId` or chart evidence slice. | Structural enum; always permitted. |
| `coreStatement` | Python Engine | `RULE_INTERPRETATION`: plain-text render of approved `effect_template` + `TemplateVariableRegistry`; `DIRECT_ASTRONOMICAL_FACT`: registered static format over verified coordinate/boundary facts. | Cites matched facts / evidence IDs used to populate template variables. | User response always receives approved plain-text statement; passed to external LLM `ModelPromptContext` **ONLY** if `allowExternalLlmTransmission === true` (if `false`, stripped from prompt and replaced with structural metadata only). |
| `ruleApplications[]` | Python Engine | Array of `{ ruleId, ruleVersionId, factRegistryVersion, templateRegistryVersion, contradictionRegistryVersion, analyticalPillar, evidenceRole, ruleSystem, evaluationResultId, matchedConditionFacts, supportingEvidenceIds, citationIds }` (`[]` only for `DIRECT_ASTRONOMICAL_FACT`). | Every `matchedConditionFacts[].evidenceId` and `supportingEvidenceIds[]` must exist in engine evidence pool. | Registry IDs, pillar/evidence-role enums, and matched structured facts always permitted; source-derived qualification/contradiction prose is stripped when external-transmission rights are false. |
| `evidenceIds[]` | Python Engine | Deduplicated sorted list of all supporting engine evidence keys (`EVID_*`). | Every ID must resolve in `sanitizedChart.evidencePool` or `timingScanResponse.generatedEvidenceRecords`. | Engine evidence IDs are AstroWorld calculation keys; always permitted. |
| `sourceCitations[]` | Python + PostgreSQL | Server-hydrated from `ai_readonly.v_approved_evidence_citations` via `citationIds[]`. | Anchored to approved `rule_version_id` -> `source_editions`. | Active valid edition required (`allow_commercial_use = true` + valid dates); `quoteExcerpt` masked to `NULL` unless `allow_verbatim_quote = true`; `quoteExcerpt` stripped from external LLM prompt unless `allow_external_llm_transmission = true`. |
| `confidenceBasis` | Python Engine | Closed enum (`DIRECT` \| `SUPPORTED` \| `CONVERGENT` \| `CONTEXTUAL` \| `UNRESOLVED`) assigned strictly per §6.5.2. | Derived solely from matched rules, supporting `evidenceIds[]`, and `contradictions[]`. | Structural enum; always permitted (LLM cannot override). |
| `timingPrecision` | Python Engine | Closed enum (`EXACT` \| `EVENT_WINDOW` \| `UNKNOWN`) derived strictly from `evidenceIds[]` record type (§7.2). | `EXACT` requires exact ingress/Dasha boundary evidence record; `EVENT_WINDOW` requires window evidence. | Structural enum; always permitted. |
| `exactEventType` | Python Engine | Closed enum (`SOLAR_SIGN_INGRESS` \| `PLANET_SIGN_INGRESS` \| `DASHA_PERIOD_BOUNDARY`) or `null`. | Non-null iff `timingPrecision === "EXACT"` and backed by matching boundary evidence record. | Structural enum; always permitted. |
| `timingWindow` | Python Engine | `{ exactTimestampUtc, windowStartIso, windowEndIso }` copied verbatim from verified engine timestamps/boundaries. | Mutual-exclusion invariant enforced against `evidenceIds[]`. | AstroWorld calculation timestamps; always permitted. |
| `contradictions[]` | Python Engine | Deterministic array (§6.5.3) of `{ contradictionCode, severity, statement, positiveFactors, challengingFactors, unresolved, citationIds }`. | `positiveFactors` & `challengingFactors` contain real `evidenceIds[]` only. | Severity/unresolved are registry-derived structural fields; source-derived statement/citation text reaches an external LLM only when all linked editions permit it. |
| `limitations[]` | Python Engine | Deterministic array (§6.5.4) of `{ limitationCode, message, context? }` from registered closed catalog. Context may contain only the applicable subset of `ruleCode`, `factRegistryVersion`, `templateRegistryVersion`, `variableId`, and `editionId`. | Anchored to system/chart/licensing telemetry and the exact affected record. | Non-licensed structural/system notices; always permitted. Context values are opaque identifiers/version strings, not source excerpts. |

#### 6.5.2 Analytical Pillars & Deterministic `confidenceBasis` Classification Rules

`AnalyticalPillar` is a closed, versioned enum pinned to each immutable rule version:
- `NATAL_D1` — D1 Rashi placements, houses, lords, and structural combinations.
- `DIVISIONAL_VARGA` — explicitly identified varga charts such as D9 and D10; D1-derived facts alone cannot be re-labelled as Varga evidence.
- `PLANETARY_STRENGTH` — complete Shadbala, Bhava Bala, and approved strength/avastha facts.
- `DASHA` — Vimshottari MD/AD/PD periods and exact boundary records.
- `TRANSIT` — sidereal gochara, ingress, and Parashari transit evidence.
- `ASHTAKAVARGA` — BAV/SAV bindus and sign strength.
- `JAIMINI` — approved Jaimini karaka/pada facts.
- `PANCHANGA` — tithi, vara, nakshatra, yoga, and karana facts.

Every rule version has exactly one `analytical_pillar` and one `evidence_role`:
- `PRIMARY` rules may independently support an interpretive finding.
- `QUALIFYING` rules may add a qualification or limitation but cannot independently establish the finding.
- `CONTEXTUAL` rules provide descriptive background only and cannot be used to assert an outcome or event prediction.

The evaluator derives an `evidenceFamilyKey` from the registered evidence `sourceSystem` plus the normalized `FactSelectorRegistry` family prefix. Reusing the same `evidenceId`, the same evidence family, or multiple rules from the same pillar never counts as independent corroboration. Distinct evidence IDs alone do not prove independence. `CONVERGENT` evidence must use the same `rule_system`; cross-system aggregation is prohibited unless a separately versioned and independently approved interoperability registry explicitly authorizes that exact mapping. Comparative mode reports each tradition's findings in parallel and does not turn disagreement into convergence. `confidenceBasis` is an **evidence-support classification, not a probability, statistical confidence score, or guarantee of an event**.

Python computes `confidenceBasis` deterministically with this strict precedence (LLM output NEVER sets or modifies it):
1. **`UNRESOLVED`:** At least one contradiction is marked unresolved under the pinned `ContradictionCodeRegistry`; this class takes precedence over all other classes.
2. **`DIRECT`:** The finding is `DIRECT_ASTRONOMICAL_FACT`, has no rule applications, and is backed directly by verified engine coordinate/ingress/Dasha-boundary evidence with no unresolved contradiction.
3. **`CONVERGENT`:** At least two active `APPROVED` `PRIMARY` rule versions match within the same domain, each has a different `analytical_pillar`, and their supporting evidence families are distinct and non-overlapping. At least two distinct evidence records must resolve. This is cross-pillar corroboration, not statistical independence.
4. **`SUPPORTED`:** Exactly one active `APPROVED` `PRIMARY` rule version matches with non-empty `matchedConditionFacts[]` and valid supporting evidence; `SOURCE_DERIVED` rules also require valid citation IDs and complete active lineage. Any additional matches are only `QUALIFYING` or `CONTEXTUAL`.
5. **`CONTEXTUAL`:** No `PRIMARY` rule matched, but at least one `QUALIFYING` or `CONTEXTUAL` rule matched and all evidence resolves; it must be presented as context only, not as a deterministic prediction.
6. **No eligible evidence:** Do not manufacture a finding or assign a fallback class. Emit the applicable deterministic limitation instead.

#### 6.5.3 Deterministic Contradiction Registry & Resolution

Every contradiction code is an immutable entry in the versioned `ContradictionCodeRegistry` identified by each rule's `contradiction_registry_version`. Each entry MUST define:
- `contradictionCode` (unique closed enum key) and registry version.
- Exact registered predicate/selectors and required evidence categories.
- `severity`: one of `INFORMATIONAL`, `QUALIFYING`, `MATERIAL`, `BLOCKING`.
- `resolutionPolicy`: `NEVER_AUTO_RESOLVED`, `RESOLVED_ONLY_BY_REGISTERED_MITIGATOR`, or `QUALIFICATION_ONLY`.
- Any allowed mitigation code and its exact required selector/evidence predicates.
- A registered non-executable statement template and source lineage, where source-derived.

Deterministic resolution rules:
- `BLOCKING` is always `unresolved = true` when its registered predicate matches.
- `MATERIAL` is `unresolved = true` unless the registry's exact registered mitigation predicate is positively established with supporting evidence; no text similarity or LLM judgement may resolve it.
- `INFORMATIONAL` and `QUALIFYING` are `unresolved = false` and remain visible as information/qualification.
- Missing evidence, unknown code/version, unavailable mitigation selector, or incompatible registry fails closed: do not claim the contradiction is resolved; quarantine the affected rule/finding and emit a structured limitation.
- `positiveFactors[]` and `challengingFactors[]` MUST reference existing engine evidence IDs. A contradiction statement cannot create new astrological facts.

The v1.0 registry includes the initial approved codes `CONTRA_SHADBALA_BELOW_MINIMUM`, `CONTRA_PLANET_COMBUST_OR_RETROGRADE`, `CONTRA_ADVERSE_GOCHARA_TRANSIT`, and `CONTRA_DASHA_NATAL_DIVERGENCE`. Each code's exact predicate, severity, evidence requirements, and mitigation policy must be declared in the immutable registry manifest before a rule using it can be approved. An unregistered code is rejected.

#### 6.5.4 Deterministic `limitations[]` Generation

- `verifiedFindings[].limitations[]` and top-level `InterpretResponse.limitations[]` are 100% deterministic closed-catalog outputs. Each entry contains `limitationCode`, a static approved `message`, and optional structured `context` containing only the applicable subset of `ruleCode`, `factRegistryVersion`, `templateRegistryVersion`, `variableId`, and `editionId`.
- Initial codes include `RULE_SKIPPED_REGISTRY_INCOMPATIBLE`, `TEMPLATE_VARIABLE_UNAVAILABLE`, `SOURCE_TEXT_WITHHELD_BY_LICENSE`, `SHADBALA_PROVISIONAL_LIMITED`, `TRANSIT_WINDOW_CLAMPED`, and `TIMING_SCAN_DISABLED_EXACT_ONLY_BY_EPHEMERIS`.
- The LLM cannot create or modify finding or top-level limitations. `explanation.limitationsStated[]` may only refer to deterministic codes already present; it cannot introduce new limitations.

### 6.6 Privacy, Sensitive-Data Classification, Consent & Canonical Hashing

#### Sensitive-Data Posture
`SanitizedCanonicalChart` removes direct identifiers (`name`, `email`, `phone`, `cityName`, `latitude`, `longitude`, exact civil DOB/TOB, `notes`), **but derived astrological coordinates and Dasha timelines remain quasi-identifying sensitive personal data.**

#### Privacy Handling, Best-Effort Scrubbing & External-Model Consent

| Data Surface | Handling, Consent & Licensing Rules |
|---|---|
| **User Consent & Disclosure (External LLM Gate)** | Express **MUST** verify explicit affirmative consent (`external_ai_consent_granted = true` + `consent_policy_version`) prior to external LLM processing, disclosing: (a) derived chart data, queries, bounded history, and active memories are processed by external model providers, (b) residency/ZDR/non-training terms, and (c) guidance not to enter direct identifiers or sensitive third-party details. |
| **User Query Text (`query.text`)** | Direct untrusted input. Express runs regex-based scrubbing (emails, phones, common numeric IDs) — **explicitly documented as best-effort defense-in-depth**, NOT reliable detection for free-form names or indirect identifiers. |
| **Safe Handling When Sensitive Input Cannot Be Minimized** | If user input embeds unminimizable direct/third-party PII (or relies on rule-derived/chunk text where `allow_external_llm_transmission = false`), Express/Python **MUST NOT** send unvetted sensitive text or restricted source text to external LLM providers: reject with guidance to rephrase (`422 UNMINIMIZABLE_PII_REJECTED`), omit restricted prose and pass only permissible structured facts, or route exclusively to an authorized private/self-hosted model. |
| **Rule-Derived Text & Chunk Licensing Gate** | Before constructing `ModelPromptContext` for an external LLM, Python enforces `BOOL_AND` multi-source lineage rights (`allow_external_llm_transmission`, §10) on **both** retrieved `knowledge_chunks` **and** `RuleEvaluationResult` (`effectTemplate`, `qualificationConditions`, `contradictionNotes`, contradiction/citation excerpts). If `false` (or any linked source edition lacks active date/license/evidence), Python strips that source-derived text from the external LLM prompt, emits limitation `SOURCE_TEXT_WITHHELD_BY_LICENSE`, and sends only permissible structured facts (`ruleCode`, `matchedConditionFacts`, `supportingEvidenceIds`, structural enums). |
| **Intent-Minimized `ModelPromptContext`** | Contains only `verifiedFindings[]` (with source-derived text filtered by `allow_external_llm_transmission`), the minimal `SanitizedCanonicalChart` slice needed for `resolvedIntent`, bounded scrubbed turns (`<= 6`), and active consented memories (`<= 300` chars). |
| **Logs & Telemetry** | Log **only** `requestId`, `serviceId`, `chartRefId`, `chartContentHashSha256`, `resolvedIntent`, latency, token counts, and error codes. **NEVER** log `BirthProfile`, `SanitizedCanonicalChart`, `ModelPromptContext`, `query.text`, `approvedMemoryRefs`, or tokens. |

#### Canonical Integrity Hashing
1. **`chartContentHashSha256`:** `SHA-256(RFC_8785_canonical_json(sanitizedChart))` excluding `chartContentHashSha256`, `chartRefId`, `evaluationContext.requestedWindowUtc`, `generatedAtIso`, and `calculationManifest.computedAtUtcIso`.
2. **`chartRefId`:** Opaque server-issued UUID (`kundli_charts.id` or `ch_<uuid>`). Not an anonymization claim.
3. **HMAC Cache Keys (§13.2):** Server-only `HMAC-SHA256` with `cacheKeyVersion` and `(userId, chartId)` scope.
4. **`computeProfileFingerprint()` Prohibited:** `shared/engine/types.ts:79-99` leaks `name.slice(0, 8)` and is forbidden across all AI/cache/logging paths; replaced in Phase 1.

---

## 7. API Definitions

### 7.1 Public Gateway Boundary (Express — Future Endpoints)
All public AI endpoints reside on Express under `/api/ai/*`, protected by `authenticateRequest` (`authMiddleware.ts`) + CSRF validation + per-user rate/quota middleware. Because Express uses `SUPABASE_SERVICE_ROLE_KEY` (which bypasses PostgreSQL RLS), every endpoint below and every chart/export/account endpoint **MUST** scope all queries and child-record joins by server-derived `userId` (§8.2):
- `POST /api/ai/interpret` — Verifies auth, external-AI consent, rate/quota, `kundli_charts.user_id === userId`, and (when continuing a thread) `ai_conversations.user_id === userId`; computes/retrieves chart; sanitizes DTOs; issues one-time capability; calls `/internal/v1/interpret`; persists `ai_conversations`/`ai_messages` (`user_id = userId`) + `audit_logs`.
- `GET /api/ai/conversations`, `DELETE /api/ai/conversations/:id`, `GET/PUT /api/ai/preferences`, `GET/POST/DELETE /api/ai/memory` — Enforce strict `user_id = req.auth.userId` predicates on both parent tables and child rows (`ai_messages`, memory deletes).

### 7.2 Express -> Python: `POST /internal/v1/interpret`

#### Request Schema (`InterpretRequest`)
```json
{
  "contractVersion": "1.0",
  "requestId": "uuid-v4",
  "chartRefId": "uuid",
  "chartContentHashSha256": "64-char-hex",
  "computedAtUtcIso": "2026-12-03T08:00:00.000Z",
  "conversationId": "uuid | null",
  "query": {
    "text": "string (1..2000 chars)",
    "intent": "CAREER | RELATIONSHIPS | FINANCE | HEALTH | EDUCATION | SPIRITUALITY | TIMING | GENERAL | AUTO",
    "locale": "en-IN"
  },
  "evaluationWindow": {
    "evaluationDateUtc": "2026-12-03T08:00:00.000Z",
    "fromUtc": "2026-12-03T08:00:00.000Z",
    "toUtc": "2028-12-03T08:00:00.000Z"
  },
  "toolCapabilities": {
    "timingScanCapabilityToken": "signed-one-time-capability-token | null"
  },
  "userPreferences": {
    "school": "PARASHARI | JAIMINI | HYBRID",
    "readingDepth": "CONCISE | STANDARD | TECHNICAL",
    "includeSanskritTerms": true,
    "includeWesternOverlay": false
  },
  "approvedMemoryRefs": [
    {
      "memoryId": "uuid",
      "category": "CAREER_CONTEXT | LIFE_STAGE | PREFERENCE",
      "statement": "string (max 300 chars, consented & screened)"
    }
  ],
  "recentConversationTurns": [
    {
      "role": "user | assistant",
      "content": "string (bounded, best-effort scrubbed)",
      "createdAtUtc": "ISO-8601"
    }
  ],
  "sanitizedChart": { "...": "SanitizedCanonicalChart v1.0" }
}
```

#### Response Schema (`InterpretResponse`)
```json
{
  "contractVersion": "1.0",
  "requestId": "uuid-v4",
  "chartRefId": "uuid",
  "chartContentHashSha256": "64-char-hex",
  "resolvedIntent": "CAREER",
  "verifiedFindings": [
    {
      "findingId": "FND_001",
      "findingType": "RULE_INTERPRETATION | DIRECT_ASTRONOMICAL_FACT",
      "domain": "CAREER",
      "coreStatement": "Deterministic rendering from approved rule effectTemplate or verified astronomical boundary fact.",
      "ruleApplications": [
        {
          "ruleId": "uuid",
          "ruleVersionId": "uuid",
          "factRegistryVersion": "1.0",
          "templateRegistryVersion": "1.0",
          "contradictionRegistryVersion": "1.0",
          "analyticalPillar": "DASHA",
          "evidenceRole": "PRIMARY",
          "evaluationResultId": "eval_uuid",
          "matchedConditionFacts": [
            {
              "selector": "planet.saturn.house_number",
              "observedValue": 10,
              "evidenceId": "EVID_PLANET_SATURN_D1"
            }
          ],
          "supportingEvidenceIds": ["EVID_PLANET_SATURN_D1", "EVID_DASHA_ACTIVE_Moon_Rahu"],
          "citationIds": ["uuid-citation-1"]
        }
      ],
      "evidenceIds": ["EVID_PLANET_SATURN_D1", "EVID_DASHA_ACTIVE_Moon_Rahu"],
      "sourceCitations": [
        {
          "citationId": "uuid-citation-1",
          "sourceId": "uuid",
          "editionId": "uuid",
          "workTitle": "Brihat Parashara Hora Shastra",
          "editionName": "R. Santhanam Translation (1984)",
          "chapter": "Ch. 24",
          "verseRange": "vv. 12-14",
          "pageRange": "pp. 210-211",
          "quoteExcerpt": "null (populated only if allow_verbatim_quote = true)"
        }
      ],
      "confidenceBasis": "DIRECT | SUPPORTED | CONVERGENT | CONTEXTUAL | UNRESOLVED",
      "timingPrecision": "EXACT | EVENT_WINDOW | UNKNOWN",
      "exactEventType": null,
      "timingWindow": {
        "exactTimestampUtc": null,
        "windowStartIso": "2026-08-01T00:00:00.000Z",
        "windowEndIso": "2027-06-15T00:00:00.000Z"
      },
      "contradictions": [
        {
          "contradictionCode": "CONTRA_STRENGTH_AFFLICTION_MODERATED",
          "severity": "MATERIAL",
          "statement": "Deterministic contradiction note from registered code or approved rule template.",
          "positiveFactors": ["EVID_..."],
          "challengingFactors": ["EVID_..."],
          "unresolved": true,
          "citationIds": ["uuid-citation-1"]
        }
      ],
      "limitations": [
        {
          "limitationCode": "SHADBALA_PROVISIONAL_LIMITED",
          "message": "Deterministic plain-text limitation description from closed LimitationCode catalog.",
          "context": {
            "ruleCode": null,
            "factRegistryVersion": null,
            "templateRegistryVersion": null,
            "variableId": null,
            "editionId": null
          }
        }
      ]
    }
  ],
  "limitations": [
    {
      "limitationCode": "RULE_SKIPPED_REGISTRY_INCOMPATIBLE",
      "message": "Deterministic cross-finding evaluation notice (e.g., quarantined incompatible rule or stripped restricted source text).",
      "context": {
        "ruleCode": "RULE_EXAMPLE",
        "factRegistryVersion": "1.0",
        "templateRegistryVersion": "1.0",
        "variableId": null,
        "editionId": null
      }
    }
  ],
  "explanation": {
    "summary": "LLM-generated summary strictly explaining verifiedFindings[]",
    "executiveNarrative": "LLM-generated narrative strictly explaining verifiedFindings[]",
    "findingExplanations": [
      {
        "findingId": "FND_001",
        "narrative": "LLM explanation mapped to FND_001"
      }
    ],
    "unverifiedProseNotice": "Explanation is LLM-generated narrative over verifiedFindings[]. Authoritative findings, rule references, citations, and timing boundaries reside solely in verifiedFindings[].",
    "addressedContradictions": ["string"],
    "limitationsStated": ["string"]
  },
  "disclaimers": [
    "string (mandatory for HEALTH or FINANCE domains)"
  ],
  "toolCallsExecuted": [
    {
      "toolName": "timing-scan",
      "operations": ["RANK_DOMAIN_WINDOWS"],
      "windowUtc": { "fromUtc": "...", "toUtc": "..." }
    }
  ],
  "providerMetadata": {
    "provider": "abstracted-provider-id",
    "model": "model-id",
    "latencyMs": 1420,
    "promptTokens": 1750,
    "completionTokens": 480
  }
}
```

#### Deterministic Verification & Mechanical Guardrail Invariants
1. **Deterministic `verifiedFindings[]` Construction & Binding:**
   - Every `RULE_INTERPRETATION` finding MUST be generated deterministically by Python from a `RuleEvaluationResult` with `matched === true` (using active compatible approved rules from `ai_readonly.v_approved_rule_versions`). Its `coreStatement` comes strictly from the validated non-executable `effect_template` (§6.4.3) + pinned `TemplateVariableRegistry` (`matchedConditionFacts`), failing closed with `TEMPLATE_VARIABLE_UNAVAILABLE` if any variable resolves null/missing, and its `ruleApplications[]` carries exact `ruleId`, `ruleVersionId`, `factRegistryVersion`, `templateRegistryVersion`, `evaluationResultId`, `matchedConditionFacts`, `supportingEvidenceIds`, and `citationIds`.
   - Active rules pinning retired or incompatible `fact_registry_version` / `template_registry_version` are quarantined/skipped and recorded as `RULE_SKIPPED_REGISTRY_INCOMPATIBLE` in `InterpretResponse.limitations[]`.
   - `confidenceBasis` (§6.5.2), `contradictions[]`, and `limitations[]` (§6.5.3) are computed 100% deterministically in Python with zero LLM authorship.
   - `DIRECT_ASTRONOMICAL_FACT` findings may have `ruleApplications: []`, and `coreStatement` is deterministically formatted solely from verified `evidenceIds` (e.g., active Dasha boundary or solar ingress).
   - **Evidence ID Resolution:** All `supportingEvidenceIds[]`, `evidenceIds[]`, `positiveFactors[]`, and `challengingFactors[]` MUST resolve to real computed records in `sanitizedChart.evidencePool` or `timingScanResponse.generatedEvidenceRecords`.
   - **Server-Hydrated Citations:** All `sourceCitations[]` MUST be resolved directly from `ai_readonly.v_approved_evidence_citations` (`quoteExcerpt` null unless `allow_verbatim_quote = true`).
2. **Supported Exact Event Types & Timing Field Rules:**
   - `timingPrecision === "EXACT"` is restricted exclusively to three deterministic `exactEventType` values:
     - `SOLAR_SIGN_INGRESS` — requires event-specific `EVID_TRANSIT_SUN_INGRESS_<SIGN>` or `EVID_TIMING_INGRESS_SUN_*` whose `timestampUtc === exactTimestampUtc`.
     - `PLANET_SIGN_INGRESS` — requires event-specific `EVID_TIMING_INGRESS_<PLANET>_<FROM>_<TO>_<YYYYMMDDTHHMMZ>` from `timingScan` whose `timestampUtc === exactTimestampUtc`.
     - `DASHA_PERIOD_BOUNDARY` — requires event-specific Vimshottari boundary evidence `EVID_DASHA_BOUNDARY_<LEVEL>_<PATH>_<START|END>_<YYYYMMDD>` (`[Phase 1 provenance.ts enhancement]`) computed under `dashaYearDays = 365.25`, whose `startDateIso`/`endDateIso === exactTimestampUtc`.
   - Mutually exclusive timing fields:
     - `EXACT`: `exactTimestampUtc` & `exactEventType` required; `windowStartIso` & `windowEndIso` MUST be `null`.
     - `EVENT_WINDOW`: `windowStartIso` & `windowEndIso` required (`windowEndIso > windowStartIso`); `exactTimestampUtc` & `exactEventType` MUST be `null`; backed by Dasha/transit window evidence.
     - `UNKNOWN`: `exactTimestampUtc`, `windowStartIso`, `windowEndIso`, and `exactEventType` MUST ALL be `null`.
3. **LLM `explanation` Guardrails (Explicitly Non-Semantic Scope):**
   - Python checks that every `explanation.findingExplanations[].findingId` exists in `verifiedFindings[]`, rejects any unexpected `YYYY-MM-DD`/ISO calendar date strings not present in `verifiedFindings[]` or `evaluationWindow`, enforces multi-source `allowExternalLlmTransmission` stripping prior to prompt construction, and verifies mandatory `disclaimers[]` for `HEALTH`/`FINANCE`.
   - **No False Semantic Claim:** Mechanical/structural checks guarantee valid schema structure, `findingId` bindings, and disallowed date patterns; AstroWorld **explicitly does NOT claim deterministic semantic verification of arbitrary free-form LLM prose.**
4. **Hash Echo:** `InterpretResponse.chartContentHashSha256` must match `InterpretRequest.chartContentHashSha256`.

### 7.3 Python -> Express: `POST /internal/v1/engine/timing-scan`

Exposes [`shared/engine/timingScan.ts`](file:///c:/Users/RAJIV%20MEDAPATI/Desktop/astroworld/shared/engine/timingScan.ts) behind Express capability authorization. Because `timingScanCapabilityToken` uses a **one-time `jti`**, Python batches all needed timing operations for one `/internal/v1/interpret` turn into **one** `/internal/v1/engine/timing-scan` call.

#### Capability Token (`timingScanCapabilityToken`)
Issued by Express per `InterpretRequest`, signed with `CAPABILITY_SIGNING_KEYS_JSON` + `kid`:
- `jti`: UUID v4 (**strictly one-time consumption**)
- `iss`: `"astroworld-backend"`, `aud`: `"astroworld-timing-scan"`
- `sub`: verified `userId`
- `chartId`: authorized `kundli_charts.id` (or server-side ephemeral chart key)
- `requestId`: bound `InterpretRequest.requestId`
- `allowedOperations`: subset of `["SCAN_TRANSITS", "PLANET_SIGN_INGRESSES", "HOUSE_INGRESS_WINDOWS", "DASHA_WINDOWS", "RANK_DOMAIN_WINDOWS"]`
- `allowedFromUtc`: ISO-8601 UTC lower bound
- `allowedToUtc`: ISO-8601 UTC upper bound (`allowedToUtc - allowedFromUtc <= 1,825 days`)
- `maxHorizonDays`: `1825`
- `iat`, `exp`: (`exp = iat + 120` seconds)

#### Request Schema
```json
{
  "contractVersion": "1.0",
  "requestId": "uuid-v4",
  "capabilityToken": "signed-one-time-capability-token",
  "operations": [
    "SCAN_TRANSITS",
    "PLANET_SIGN_INGRESSES",
    "HOUSE_INGRESS_WINDOWS",
    "DASHA_WINDOWS",
    "RANK_DOMAIN_WINDOWS"
  ],
  "fromUtc": "2026-12-03T00:00:00.000Z",
  "toUtc": "2029-12-02T00:00:00.000Z",
  "params": {
    "domain": "career",
    "stepDays": 30,
    "planets": ["Jupiter", "Saturn", "Rahu"],
    "house": 10,
    "dashaLevel": "ANTARDASHA"
  }
}
```

#### Authorization, Horizon & Sampling Validation (No Silent Clamping/Truncation)
1. **One-Time `jti` Consumption & Binding:**
   - Express verifies signature and `exp > now`, then **atomically consumes `jti` before executing** (single-instance LRU or multi-instance Redis `SET cap_jti:{jti} 1 NX EX 180`; reuse fails with `409 CAPABILITY_ALREADY_CONSUMED`).
   - Express verifies `request.requestId === token.requestId`, every operation in `operations[]` is in `token.allowedOperations`, and `[fromUtc, toUtc]` fits within `[token.allowedFromUtc, token.allowedToUtc]`.
   - Express loads the chart strictly by `(token.chartId, token.sub)`.
2. **Exact Horizon Limit (1,825 Days):**
   - `horizonMs = toMs - fromMs`, `horizonDays = horizonMs / 86400000`.
   - Must satisfy `horizonMs > 0`, `horizonDays <= 1825`, and `<= token.maxHorizonDays` (`400 SCAN_HORIZON_EXCEEDED` otherwise; Phase 1 guards `timingScan.ts:116` before it can silently clamp).
3. **Sampling Formula & Boundary Verification (`stepDays: 1..90` vs `MAX_SAMPLES = 120`):**
   - `stepDays` must be integer `1..90` (default `30`).
   - `expectedSamples = Math.floor(horizonDays / stepDays) + 1`.
   - Exact minimum valid integer `stepDays` guaranteeing `expectedSamples <= 120` is:
     **`minStepDays = Math.floor(horizonDays / 120) + 1`**.
   - If `SCAN_TRANSITS` is requested and `expectedSamples > 120` (`stepDays < minStepDays`), Express rejects with `400 EXCESSIVE_SAMPLING_REQUESTED` returning `details.minStepDays` (never silently truncates).

   | `horizonDays` | `minStepDays = Math.floor(horizonDays / 120) + 1` | Samples at `minStepDays - 1` (Rejected) | Samples at `minStepDays` (Accepted) |
   |---|---|---|---|
   | `119` | `1` | *(N/A, min step is 1)* | `120` (`<= 120`) |
   | `120` | `2` | `121` (`> 120` at step `1`) | `61` (`<= 120`) |
   | `239` | `2` | `240` (`> 120` at step `1`) | `120` (`<= 120`) |
   | `240` | `3` | `121` (`> 120` at step `2`) | `81` (`<= 120`) |
   | `1825` | `16` | `122` (`> 120` at step `15`) | `115` (`<= 120`) |

4. **Response Schema:** Returns `contractVersion`, `requestId`, `chartRefId`, `fromUtc`, `toUtc`, sanitized `calculationManifest`, requested arrays, and `generatedEvidenceRecords[]` (`EVID_TIMING_INGRESS_*`, `EVID_DASHA_BOUNDARY_*`, etc.).

---

## 8. Security Requirements

### 8.1 Hardened PostgreSQL Boundary (`astroworld_ai_view_owner` + `astroworld_ai_reader`)

#### Role Separation & Execution Semantics
In PostgreSQL:
- **Ordinary views execute with the view owner's privileges and RLS context by default** (unless `security_invoker = true` is explicitly selected on PG 15+).
- **Table owners normally bypass RLS** unless `ALTER TABLE ... FORCE ROW LEVEL SECURITY` is enabled.
- **`WITH (security_barrier = true)`** prevents leaky-operator side-channel probing across view filters — it is an **additional planner guardrail, NOT a replacement for least-privilege grants, non-superuser view ownership, or RLS**.

Therefore, AstroWorld defines **three strictly separated database roles**:
1. **`astroworld_table_owner` (Migration / Schema Owner):** Owns knowledge/rule/lineage/citation base tables. All knowledge/rule base tables enable RLS **and** `FORCE ROW LEVEL SECURITY`.
2. **`astroworld_ai_view_owner` (Dedicated View-Owner Role):**
   ```sql
   CREATE ROLE astroworld_ai_view_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
   ```
   - **Not** owner of any underlying knowledge, rule, or user base tables.
   - Granted **minimum `SELECT` privileges ONLY** on: `knowledge_sources`, `source_editions`, `knowledge_documents`, `knowledge_chunks`, `embedding_models`, `knowledge_chunk_embeddings`, `astrology_rules`, `astrology_rule_versions`, `rule_version_source_lineage`, `evidence_citations`.
   - Zero `INSERT`/`UPDATE`/`DELETE` privileges; zero grants on `auth.*`, `profiles`, `kundli_charts`, `user_bookmarks`, `audit_logs`, `ai_conversations`, `ai_messages`, `user_ai_preferences`, `user_memory_items`, `rule_approval_events`, `embedding_model_approval_events`, `research_audit_logs`.
   - Subject to **explicit RLS policies on every referenced base table**, including `knowledge_documents`: its policy must bind `knowledge_documents.edition_id` to an edition satisfying commercial-use, retrieval, active-license, evidence, and date predicates; the chunk policy must additionally require `approval_status = 'APPROVED'`; the embedding policy must enforce the applicable local/external embedding right. The view owner sees only approved, commercially permitted, license-valid (`license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')` AND `license_evidence_ref IS NOT NULL`), date-valid (`(effective_from IS NULL OR effective_from <= CURRENT_DATE) AND (expires_at IS NULL OR expires_at > CURRENT_DATE)`) records. Every base-table dependency of every `v_approved_*` view must have a least-privilege `SELECT` grant and explicit RLS policy before the view is deployable.
3. **`astroworld_ai_reader` (Python Service Login Role):**
   ```sql
   CREATE ROLE astroworld_ai_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
   ```
   - `REVOKE ALL` on `public.*`, `auth.*`, base knowledge/rule tables, functions, and sequences.
   - Granted `USAGE ON SCHEMA ai_readonly` and `SELECT` **ONLY** on `WITH (security_barrier = true)` views owned by `astroworld_ai_view_owner`:
     - `ai_readonly.v_approved_knowledge_sources`
     - `ai_readonly.v_approved_source_editions` (`allow_commercial_use = true` AND `license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')` AND `license_evidence_ref IS NOT NULL` AND `(effective_from IS NULL OR effective_from <= CURRENT_DATE)` AND `(expires_at IS NULL OR expires_at > CURRENT_DATE)` — omits internal editorial notes)
     - `ai_readonly.v_approved_knowledge_chunks` (`kc.approval_status = 'APPROVED'` AND active license/date-valid edition with `se.allow_retrieval = true AND se.allow_commercial_use = true`; projects `se.allow_external_llm_transmission`)
     - `ai_readonly.v_approved_embedding_models` (`em.approval_status = 'APPROVED' AND em.is_active = true`; omits draft/deprecated/internal metadata)
     - `ai_readonly.v_approved_chunk_embeddings` (joins `knowledge_chunk_embeddings kce` -> `embedding_models em` (`em.approval_status = 'APPROVED' AND em.is_active = true`) -> `knowledge_chunks kc` (`kc.approval_status = 'APPROVED'`) -> `knowledge_documents kd` -> `source_editions se` (`se.allow_commercial_use = true AND se.allow_retrieval = true AND se.license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED') AND se.license_evidence_ref IS NOT NULL AND (se.effective_from IS NULL OR se.effective_from <= CURRENT_DATE) AND (se.expires_at IS NULL OR se.expires_at > CURRENT_DATE)` AND `((em.is_external_provider = false AND se.allow_local_embedding = true) OR (em.is_external_provider = true AND se.allow_external_embedding_transmission = true))`); **no `knowledge_chunk_embeddings.approval_status` column exists**)
     - `ai_readonly.v_approved_rules` (`is_active = true AND active_version_id IS NOT NULL`)
     - `ai_readonly.v_approved_rule_versions` (`INNER JOIN astrology_rules r ON r.active_version_id = rv.id WHERE rv.status = 'APPROVED' AND r.is_active = true`; aggregates linked `rule_version_source_lineage` / `source_editions` fail-closed via `BOOL_AND`: `SOURCE_DERIVED` rules require `>= 1` linked edition and **all** linked editions active/date-valid/licensed with `allow_commercial_use = true AND allow_retrieval = true`; computes `allow_external_llm_transmission` using `BOOL_AND(COALESCE(se.allow_external_llm_transmission, FALSE) ...)` — `false` if any linked edition denies/is NULL/restricts/expires/lacks evidence, or `true` for lineage-free `ORIGINAL_SYNTHESIS` only when the content-hash-bound originality attestation and independent editorial provenance approval are valid)
     - `ai_readonly.v_approved_evidence_citations` (joined to active approved rule versions + active license/date-valid `source_editions` with `se.allow_commercial_use = true AND se.allow_retrieval = true`; `quote_excerpt` masked to `NULL` unless `se.allow_verbatim_quote = true`)
   - **Zero `SECURITY DEFINER` query RPCs** exposed to `astroworld_ai_reader`; `astroworld-ai` NEVER receives `SUPABASE_SERVICE_ROLE_KEY`.

### 8.2 Express Service-Role User Isolation & Tenant Predicates
Because [`supabaseService.ts`](file:///c:/Users/RAJIV%20MEDAPATI/Desktop/astroworld/backend/src/services/supabaseService.ts) connects with `SUPABASE_SERVICE_ROLE_KEY`, **all Express database operations bypass Supabase PostgreSQL RLS**:
- **RLS is Defense-in-Depth Only:** RLS on user tables protects client/PostgREST access and never substitutes for backend authorization filtering.
- **Mandatory Server-Derived `userId` Filtering:** Every backend query, insert, update, delete, export, and purge operating on user-owned or child tables **MUST** derive `userId` exclusively from verified auth middleware (`req.auth.userId`) and enforce explicit ownership predicates:
  - `kundli_charts` & `user_bookmarks`: `.eq('user_id', userId)` on every select/update/delete.
  - `ai_conversations` & `ai_messages`: `.eq('user_id', userId)` on conversations AND parent ownership check (`ai_conversations.user_id = userId AND ai_messages.user_id = userId`) on every child message lookup, append, or delete.
  - `user_ai_preferences` & `user_memory_items`: `.eq('user_id', userId)` (and `(id, user_id)` match for updates/deletes).
  - `/api/auth/export` & `/api/auth/account`: every exported and cascaded/deleted table filters strictly by authenticated `userId` and invalidates user-scoped caches.
- **Never Trust Client Resource IDs:** Client-supplied `user_id`, `chart_id`, `conversation_id`, `message_id`, or `memory_id` values are treated as untrusted lookup keys that fail closed (`403`/`404`) unless matched with server-derived `userId`.

### 8.3 Internal Service-to-Service Authentication (Express <-> Python)
1. **Transport & Network Isolation:** Python runs on a private VPC / internal Docker network with zero public ingress or CORS. Cross-host internal traffic requires **HTTPS (TLS 1.2+)**.
2. **HMAC-SHA256 Canonical Signing:**
   - Headers: `X-Service-Id`, `X-Key-Id`, `X-Timestamp`, `X-Nonce`, `X-Signature`.
   - `canonicalString = "{UPPERCASE_METHOD}\n{EXACT_PATH_NO_QUERY}\n{X-Service-Id}\n{X-Key-Id}\n{X-Timestamp}\n{X-Nonce}\n{LOWERCASE_HEX_SHA256(rawUtf8BodyBytes)}"`.
   - Reject unexpected query strings on internal POST endpoints (`400`); hash `rawUtf8BodyBytes` prior to JSON parsing; compare with `timingSafeEqual` / `compare_digest`.
3. **Replay & Clock Window:** Reject `|serverEpochSec - X-Timestamp| > 60` (`401`). Store `(X-Service-Id, X-Nonce)` for `TTL = 120s` (duplicate -> `409 REPLAY_DETECTED`). In-memory nonce/LRU state is **local development and isolated tests only**. Every production deployment, including a single instance, requires shared atomic Redis-compatible state (`SET NX EX 120`) for replay protection, one-time capability consumption, idempotency, and cross-worker consistency.
4. **Route Allowlists & Rotation:** `astroworld-backend` -> `/internal/v1/interpret`; `astroworld-ai` -> `/internal/v1/engine/timing-scan`. Dual-key rotation via `INTERNAL_AUTH_KEYS_JSON` + `INTERNAL_AUTH_ACTIVE_KEY_ID` (separate from `CAPABILITY_SIGNING_KEYS_JSON` and `CACHE_KEY_HMAC_KEYS_JSON`).
5. **SSRF Defense (Not Solved by HMAC):** Static env-configured internal base URLs, disabled HTTP redirects (`redirect: 'error'` / `follow_redirects=False`), strict private egress firewall rules, and operation/path allowlists.

### 8.4 Operational Limits, Timeouts & Prompt Injection Controls
- **Body Limits:** Express public API `1 MB`; `/internal/v1/interpret` `512 KB`; `/internal/v1/engine/timing-scan` `64 KB`.
- **Rate Limits & Quotas:** Per-user request rate limit and daily token/consultation quotas enforced at Express before calling Python.
- **Concurrency & Token Budgets:** Bounded concurrent in-flight LLM calls per worker; intent-based `ModelPromptContext` input cap and depth-based `max_output_tokens` cap.
- **Timeouts, Retries & Idempotency:** Public `/api/ai/interpret` `30s`; `/internal/v1/interpret` `25s`; LLM call `18s`; `/internal/v1/engine/timing-scan` `3s`. Max `1` retry on transient LLM `429`/`503` within remaining deadline (`>= 8s`), max `1` guardrail repair retry on `explanation`; propagate `AbortController` cancellation; support `X-Idempotency-Key` and `requestId` deduplication.
- **Prompt Injection Defense:** User `query.text`, `approvedMemoryRefs`, `recentConversationTurns`, and licensed chunks are delimited as untrusted data; `verifiedFindings[]` is computed deterministically before LLM execution so injected instructions can never alter `verifiedFindings[]`, `ruleApplications[]`, or `sourceCitations[]`.

### 8.5 Editorial & Embedding Model Governance Authority (Server-Verified)
- Approval endpoints MUST derive `reviewer_id` and governance role exclusively from trusted server-side Supabase auth state (`auth.users.raw_app_meta_data->>'role'` or server-managed `editorial_role_grants` writable only by `service_role`) — **NEVER** from client-supplied `reviewer_id` or `reviewer_role` fields. Self-registered `user` accounts have zero editorial or model-approval privileges.
- **`astrology_rule_versions` Approval (`astrology_editor`):** PostgreSQL approval transaction/trigger on `rule_approval_events` enforces verified `astrology_editor` authority AND `reviewer_id <> rule_version.created_by`; for `ORIGINAL_SYNTHESIS`, it also requires independent review of the creator's originality/provenance attestation. Before approval it validates `condition_spec`, `analytical_pillar`, `evidence_role`, and every parameterized `effect_template`, `qualification_conditions`, `contradiction_notes`, contradiction, or limitation template against the exact pinned fact/template/contradiction registry versions. No rule may be approved when source origin or required rights are uncertain.
- **`embedding_models` Approval (`ai_governance_admin` / `platform_admin`):** Model registration (`DRAFT`), approval (`APPROVED` + `is_active` toggle), and retirement (`DEPRECATED`) are restricted to server-verified `ai_governance_admin` / `platform_admin` roles recorded in `embedding_model_approval_events` with PostgreSQL trigger enforcing `reviewer_id <> embedding_model.created_by`.

---

## 9. Privacy & Safety Governance

### 9.1 Applicable Privacy Obligations & Consent
AstroWorld must comply with applicable privacy and data-protection obligations in target markets (including India's DPDPA, EU/UK GDPR, and US state privacy laws where applicable):
1. **Derived Charts Treated as Sensitive Personal Data:** Protect `SanitizedCanonicalChart`, `ModelPromptContext`, conversations, and caches with tenant isolation, encryption, and bounded retention.
2. **External AI Processing Disclosure & Consent:** Recorded in `user_ai_preferences` (`external_ai_consent_granted`, `consent_policy_version`, `consent_timestamp`) prior to dispatching to external LLMs.
3. **Granular Export & Erasure:** `GET /api/auth/export` includes `profiles`, `kundli_charts`, `user_bookmarks`, `ai_conversations`, `ai_messages`, `user_ai_preferences`, and `user_memory_items`. `DELETE /api/auth/account` cascades/deletes all user tables above, **purges all user/chart-scoped cache entries**, and erases or irreversibly anonymizes user-linked identifiers in `audit_logs` per legal retention rules.
4. **LLM Residency & ZDR Gate:** No external LLM provider may enter production until data residency, ZDR, non-training guarantees, and DPAs are approved.

### 9.2 Domain Safety Guardrails (Health & Finance)
- **Health:** Never diagnose conditions, advise altering medical/psychiatric treatment, or present astrology as clinical advice. Include explicit non-medical disclaimers and crisis-resource redirection where appropriate.
- **Finance:** Never provide personalized financial/investment/tax advice or guarantee returns/outcomes/exact wealth dates. Include explicit non-advisory disclaimers.

---

## 10. Database Logical Design

### Existing `supabase/schema.sql` Baseline
Existing tables: `public.profiles`, `public.kundli_charts`, `public.user_bookmarks`, `public.audit_logs`.
*Hardening item for Phase 2 migration:* Revoke `anon` `SELECT` on `public.profiles` (`supabase/schema.sql:157-159`).

### Proposed Logical Schema Additions & Filtered Views

```mermaid
erDiagram
    knowledge_sources ||--o{ source_editions : "has editions"
    source_editions ||--o{ knowledge_documents : "ingested as"
    knowledge_documents ||--o{ knowledge_chunks : "split into"
    embedding_models ||--o{ knowledge_chunk_embeddings : "defines vector space"
    knowledge_chunks ||--o{ knowledge_chunk_embeddings : "embedded per model"
    embedding_models ||--o{ embedding_model_approval_events : "governance audit"
    astrology_rules ||--o{ astrology_rule_versions : "has versions"
    astrology_rule_versions ||--o| astrology_rules : "active_version_id"
    astrology_rule_versions ||--o{ rule_version_source_lineage : "derived from"
    source_editions ||--o{ rule_version_source_lineage : "source lineage"
    astrology_rule_versions ||--o{ evidence_citations : "cited by"
    source_editions ||--o{ evidence_citations : "referenced edition"
    knowledge_chunks ||--o{ evidence_citations : "optional chunk span"
    astrology_rule_versions ||--o{ rule_approval_events : "workflow audit"
    auth_users ||--o| editorial_role_grants : "server-verified roles"
    editorial_role_grants ||--o{ rule_approval_events : "authorizes"
    editorial_role_grants ||--o{ embedding_model_approval_events : "authorizes"

    auth_users ||--o{ kundli_charts : "owns"
    auth_users ||--o{ ai_conversations : "owns"
    kundli_charts ||--o{ ai_conversations : "contextualizes"
    ai_conversations ||--o{ ai_messages : "contains"
    auth_users ||--|| user_ai_preferences : "configures & consents"
    auth_users ||--o{ user_memory_items : "controls"
    auth_users ||--o{ audit_logs : "audited"
```

#### Granular Source Rights, Multi-Source Conjunction & Revocation Enforcement
Every `source_editions` record explicitly separates 8 distinct rights flags, each defined `BOOLEAN NOT NULL DEFAULT FALSE`; **public accessibility != commercial AI permission** and a missing/NULL right is always denial. Legacy NULL values must be migrated to `FALSE` before the constraint is enabled. The flags are backed by `license_status` (`PUBLIC_DOMAIN_VERIFIED`, `LICENSED`, `RESTRICTED`, `REVOKED`), `license_evidence_ref`, `restrictions_notes`, `territory_scope`, `effective_from`, `expires_at`, and `next_review_at`:
1. `allow_storage` -> Checked at **Ingestion**.
2. `allow_extraction_transform` -> Checked at **Chunking / Rule Extraction**.
3. `allow_local_embedding` -> Checked for **Local/Self-Hosted Embedding** (independent from external embedding).
4. **`allow_external_embedding_transmission`** -> Checked before sending chunks to any **External Embedding API** (never conflated with `allow_local_embedding`).
5. `allow_retrieval` -> Enforced in RLS & **`ai_readonly.v_approved_knowledge_chunks`** / **`v_approved_chunk_embeddings`** / **`v_approved_rule_versions`**.
6. **`allow_external_llm_transmission`** -> Enforced at **Prompt Construction** across **both** retrieved `knowledge_chunks` **and** source-derived `astrology_rule_versions` (`effect_template`, `qualification_conditions`, `contradiction_notes`) via `rule_version_source_lineage`.
7. `allow_verbatim_quote` -> Enforced in **`ai_readonly.v_approved_evidence_citations`** before exposing `quote_excerpt`.
8. `allow_commercial_use` -> Enforced in RLS & all **`ai_readonly.v_approved_*`** views alongside active valid license checks (`license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')`, `license_evidence_ref IS NOT NULL`, `(effective_from IS NULL OR effective_from <= CURRENT_DATE)`, `(expires_at IS NULL OR expires_at > CURRENT_DATE)`).

##### Multi-Source Lineage Aggregation (`rule_version_source_lineage`)
- `SOURCE_DERIVED` rules MUST link `>= 1` `source_editions` row via `rule_version_source_lineage` (empty lineage fails DB/approval checks and excludes the rule from active views).
- Rights across all linked editions aggregate by **fail-closed conjunction (`BOOL_AND`)**. For every flag `F`, use `BOOL_AND(COALESCE(se.F, FALSE))`; NULL is never ignored as if it were permission. Also require non-empty lineage for every `SOURCE_DERIVED` rule and reject missing/invalid edition rows:
  - **Active View Eligibility (`v_approved_rule_versions`):** Excluded unless **all** linked editions have `allow_commercial_use = true`, `allow_retrieval = true`, `license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')`, non-null `license_evidence_ref`, and valid active `[effective_from, expires_at)`.
  - **External LLM Transmission (`allow_external_llm_transmission`):** Computed as `false` if **any** linked edition denies the right, is NULL, expires, loses `license_evidence_ref`, becomes `RESTRICTED`/`REVOKED`, or if a `SOURCE_DERIVED` rule has zero lineage rows. A lineage-free `ORIGINAL_SYNTHESIS` rule is eligible only when its creator supplies a non-empty `originality_attestation` affirming original authorship and complete source-provenance disclosure, the attestation is bound to the immutable content hash, and an independent server-verified `astrology_editor` (not the creator/attester) approves that provenance. If the creator cannot confidently attest that no identifiable source edition materially informed the rule, it MUST be classified `SOURCE_DERIVED`; if the source cannot be identified or its rights cannot be established, the rule is not approved for external transmission. No missing/unknown provenance defaults to original synthesis.

##### Rights Revocation & Expiry Behavior
When a `source_editions` row expires (`expires_at <= CURRENT_DATE`), changes `license_status` to `'RESTRICTED'`/`'REVOKED'`, or revokes any `allow_*` flag:
1. **Retrieval:** `ai_readonly.v_approved_*` views and view-owner RLS exclude affected editions, chunks, embeddings, rules, and citations **immediately** on the next query.
2. **Embeddings:** `ai_readonly.v_approved_chunk_embeddings` stops surfacing affected vectors immediately when `allow_local_embedding` (internal model) or `allow_external_embedding_transmission` (external model) is revoked; an asynchronous revocation sweep **purges** physical `knowledge_chunk_embeddings` rows for revoked embedding permissions.
3. **External LLM Transmission:** Blocked immediately before `ModelPromptContext` assembly; restricted rule/chunk/citation prose is stripped and limitation `SOURCE_TEXT_WITHHELD_BY_LICENSE` emitted.
4. **Cached Outputs:** Express/Python caches storing derived rule text, retrieved chunk snippets, or generated interpretations bump `rightsEpoch` / invalidate keys referencing affected editions so revoked source text is never served stale from cache (while immutable user conversation history in `ai_messages` is never re-fed into external LLM prompts when linked source rights are revoked).

#### Table & View Summary

| Object | Key Columns & Constraints | Access / RLS / Ownership | Indexes |
|---|---|---|---|
| **1. `knowledge_sources`** | `id`, `slug` UNIQUE, `title`, `sanskrit_title`, `author_or_sage`, `tradition` | `FORCE RLS`; owned by `astroworld_table_owner`; Python reads `ai_readonly.v_approved_knowledge_sources` only | `(tradition, slug)` |
| **2. `source_editions`** | `id`, `source_id`, publication/ISBN metadata, 8 distinct `allow_* BOOLEAN NOT NULL DEFAULT FALSE` flags, `license_status` (`PUBLIC_DOMAIN_VERIFIED`, `LICENSED`, `RESTRICTED`, `REVOKED`), `license_evidence_ref`, `restrictions_notes`, `territory_scope`, `effective_from`, `expires_at`, `next_review_at` | `FORCE RLS`; `astroworld_ai_view_owner` RLS policy filters `allow_commercial_use = true`, valid license/evidence, & active date window; Python reads `ai_readonly.v_approved_source_editions` | `(source_id, license_status, effective_from, expires_at)` |
| **3. `knowledge_documents` & `knowledge_chunks`** | Docs: `id`, `edition_id`, `checksum_sha256`, `ingestion_status`. Chunks: `id`, `document_id`, `edition_id`, `chapter`, `verse_ref`, `page_number`, `chunk_text`, `token_count`, `approval_status` (`DRAFT`, `APPROVED`, `ARCHIVED`) | `FORCE RLS`; Python queries `ai_readonly.v_approved_knowledge_chunks` only (`APPROVED` + valid edition + `allow_retrieval`) | GIN FTS on `chunk_text`; `(edition_id, chapter, verse_ref)` |
| **4. `embedding_models` & `knowledge_chunk_embeddings`** | `embedding_models`: `id`, `provider`, `model_name`, `model_version`, `dimensions` INT, `distance_metric`, `is_external_provider` BOOL, `approval_status` (`DRAFT`, `APPROVED`, `DEPRECATED`), `is_active` BOOL, `created_by` UUID, `approved_by` UUID NULL, `approved_at` TIMESTAMPTZ NULL. `knowledge_chunk_embeddings`: `(chunk_id, embedding_model_id)` PK, `embedding` `vector`, `created_at` (no row `approval_status` column) | `FORCE RLS`; model approval requires server-verified `ai_governance_admin`/`platform_admin` (`approved_by <> created_by`, §8.5); `v_approved_embedding_models` requires `em.approval_status = 'APPROVED' AND em.is_active = true`; `v_approved_chunk_embeddings` joins approved active `embedding_models` + approved `knowledge_chunks` + valid `source_editions` enforcing separate `allow_local_embedding` vs `allow_external_embedding_transmission` | Per-active-model HNSW index; partial `(is_active) WHERE approval_status = 'APPROVED'` |
| **5. `astrology_rules`, `astrology_rule_versions` & `rule_version_source_lineage`** | `astrology_rules`: `id`, `rule_code` UNIQUE, `domain`, `school`, `title`, `is_active` BOOL, `active_version_id` UUID NULL. `astrology_rule_versions`: `id`, `rule_id`, `version_number`, `fact_registry_version` TEXT, `template_registry_version` TEXT, `contradiction_registry_version` TEXT, `analytical_pillar` (closed `AnalyticalPillar` enum), `evidence_role` (`PRIMARY`, `QUALIFYING`, `CONTEXTUAL`), `rule_system` (`PARASHARI`, `JAIMINI`, `SHARED_CLASSICAL`), `origin_type` (`ORIGINAL_SYNTHESIS` or `SOURCE_DERIVED`), `originality_attestation` TEXT NULL, `originality_attested_by` UUID NULL, `originality_attested_at` TIMESTAMPTZ NULL, `condition_spec` JSONB (registered `FactSelectorRegistry` AST only), `effect_template`, `qualification_conditions`, and `contradiction_notes` (non-executable templates validated against the pinned `TemplateVariableRegistry`), `status` (`DRAFT`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `DEPRECATED`), `content_hash_sha256`, `created_by`. DB constraints require all registry/pillar/role/tradition fields; `ORIGINAL_SYNTHESIS` requires a content-hash-bound attestation and independent approval; uncertain origin cannot be approved. `rule_version_source_lineage`: `(rule_version_id, edition_id)` PK | `astrology_rule_versions` is **immutable**. `FORCE RLS`. Submission & approval gates validate `condition_spec`, `analytical_pillar`, `evidence_role`, and every parameterized template against their exact pinned fact/template/contradiction registry versions (§6.4.1–§6.4.3). Trigger enforces `active_version_id` points only to `APPROVED` version of same `rule_id` and `SOURCE_DERIVED` rules link `>= 1` `source_editions`. Python queries `ai_readonly.v_approved_rule_versions` (joined on `r.active_version_id = rv.id`), applying `BOOL_AND` lineage rights | Unique `(rule_id, version_number)`; partial index `WHERE status = 'APPROVED'` |
| **6. `evidence_citations`** | `id`, `rule_version_id`, `edition_id`, `chunk_id` NULL, `chapter`, `verse_range`, `page_range`, `fact_path_selectors`, `quote_excerpt` | `FORCE RLS`; Python queries `ai_readonly.v_approved_evidence_citations` (`quote_excerpt` masked unless `allow_verbatim_quote = true`) | `(rule_version_id)`, `(edition_id)` |
| **7. `editorial_role_grants`, `rule_approval_events` & `embedding_model_approval_events`** | `editorial_role_grants`: `(user_id PK, role)` (`astrology_editor` \| `ai_governance_admin` \| `platform_admin`) writable only by `service_role`/DB admin. `rule_approval_events` & `embedding_model_approval_events`: `id`, target FK, `from_status`, `to_status`, `reviewer_id`, `rationale`, `created_at` | Triggers verify server-assigned governance role AND `reviewer_id <> created_by`. Append-only. | `(rule_version_id, created_at DESC)`, `(embedding_model_id, created_at DESC)` |
| **8. `ai_conversations` & `ai_messages`** | Conv: `id`, `user_id` CASCADE, `chart_id` ON DELETE SET NULL, `title`, timestamps. Msg: `id`, `conversation_id` CASCADE, `user_id` CASCADE, `role`, `verified_findings_json` JSONB, `explanation_json` JSONB, `chart_content_hash_sha256`, `rule_version_ids`, `created_at` | RLS `auth.uid() = user_id` (**defense-in-depth only**). Express `SUPABASE_SERVICE_ROLE_KEY` MUST enforce server-derived `user_id` predicates on every query/mutation/child join (§8.2). **Zero Python / view-owner access.** | `(user_id, updated_at DESC)`, `(conversation_id, created_at ASC)` |
| **9. `user_ai_preferences`** | `user_id` PK CASCADE, `preferred_school`, `reading_depth`, `include_sanskrit_terms`, `include_western_overlay`, `external_ai_consent_granted`, `consent_policy_version`, `consent_timestamp`, `locale` | RLS `auth.uid() = user_id` (defense-in-depth); Express MUST scope by server `user_id` (§8.2). **Zero Python / view-owner access.** | PK `user_id` |
| **10. `user_memory_items`** | `id`, `user_id` CASCADE, `category`, `statement` (max 300), `consent_granted`, `consent_timestamp`, `origin`, `status`, `expires_at` | RLS `auth.uid() = user_id` (defense-in-depth); Express MUST scope by `(id, user_id)` (§8.2). **Zero Python / view-owner access.** | Partial `(user_id) WHERE status = 'ACTIVE' AND consent_granted = true` |
| **11. `audit_logs` & `research_audit_logs`** | Security/AI audit (`request_id`, `chart_id`, `chart_content_hash_sha256` — zero PII) and editorial audit | `service_role` only (`REVOKE ALL` from `anon`, `authenticated`, `astroworld_ai_view_owner`, `astroworld_ai_reader`) | `(user_id, created_at DESC)`, `(resource_type, created_at DESC)` |

---

## 11. Versioning Strategy

1. **API Contract Version:** `/internal/v1/...` + `contractVersion: "1.0"`.
2. **Pinned Chart Schema & Registry Compatibility:** `SanitizedCanonicalChart.schemaVersion: "1.0"` pairs via the explicit evaluator compatibility matrix with immutable rule pins `fact_registry_version: "1.0"`, `template_registry_version: "1.0"`, and `contradiction_registry_version: "1.0"`, plus the rule's closed `analytical_pillar` and `evidence_role` (§6.4.1). Retired/incompatible pins are quarantined fail-closed (`RULE_SKIPPED_REGISTRY_INCOMPATIBLE`), never silently reinterpreted.
3. **Engine & Methodology Version:** `calculationManifest` (`engineName`, `engineVersion`, `ephemerisDataset`, `ayanamshaSystem`, `houseSystem`, `lunarNodeType`, `nutationApplied`, `timeScaleUsed`, `dashaYearDays: 365.25`).
4. **Knowledge, Rule, Embedding & Rights Versions:** `astrology_rules.active_version_id` -> immutable `astrology_rule_versions`, `source_editions` (`rightsEpoch` cache invalidation), and `embedding_models` (`approval_status = 'APPROVED' AND is_active = true`).

---

## 12. Error Handling

Standardized error envelope: `{ success: false, errorCode, message, requestId, retryable, details }`.

| Error Code | HTTP | Source | Policy |
|---|---|---|---|
| `VALIDATION_ERROR` | `400` | Express / Python | Schema failure, unregistered `FactSelectorRegistry` key, invalid UTC date, or query string on internal POST. |
| `SCAN_HORIZON_EXCEEDED` | `400` | Express | `horizonDays > 1825` or outside capability `[allowedFromUtc, allowedToUtc]`. |
| `EXCESSIVE_SAMPLING_REQUESTED` | `400` | Express | `SCAN_TRANSITS` `expectedSamples > 120`. Includes `details.minStepDays = Math.floor(horizonDays / 120) + 1`. |
| `UNAUTHORIZED_SERVICE` | `401` | Express / Python | Invalid/missing HMAC, unknown `X-Key-Id`, expired `X-Timestamp`, invalid capability signature/exp. |
| `CONSENT_REQUIRED` / `FORBIDDEN_OPERATION` | `403` | Express | Missing external-LLM consent, wrong caller, unallowlisted operation, cross-user resource access, or unauthorized editorial/model approver. |
| `REPLAY_DETECTED` / `CAPABILITY_ALREADY_CONSUMED` | `409` | Express / Python | Reused `(X-Service-Id, X-Nonce)` or re-presented capability `jti`. |
| `CHART_NOT_FOUND` | `404` | Express | Chart/conversation/memory missing or fails server-derived `user_id` ownership predicate. |
| `UNMINIMIZABLE_PII_REJECTED` | `422` | Express | Sensitive input cannot be minimized for external LLM and no private/ZDR route is available. |
| `INVALID_EFFECT_TEMPLATE` | `422` | Express | Any parameterized `effect_template`, `qualification_conditions`, `contradiction_notes`, or approved contradiction/limitation template fails non-executable `{{variable_id}}` grammar, type/escaping validation, or pinned registry allowlist at submission or pre-approval. |
| `RULE_REGISTRY_INCOMPATIBLE` | `422` / Metric | Express / Python | Rule pins retired or incompatible `fact_registry_version`, `template_registry_version`, or `contradiction_registry_version`, or contains an unknown `analytical_pillar` / `evidence_role` (rejected at submission/approval; quarantined fail-closed at runtime with `RULE_SKIPPED_REGISTRY_INCOMPATIBLE`). |
| `GROUNDING_VERIFICATION_FAILED` | `502` | Python | Deterministic `verifiedFindings[]` construction invariant failure or `explanation` mechanical guardrail violation (invalid `findingId`, disallowed date, missing domain disclaimer). |
| `LLM_PROVIDER_UNAVAILABLE` | `503` | Python | Provider timeout/5xx (`retryable: true`). Core deterministic UI unaffected. |

---

## 13. Calculation Authority, Caching & Architectural Trade-offs

### 13.1 Phase 0.1 Finding Resolutions & Encoded Product Decisions

| Finding / Topic | Classification | Specification Decision |
|---|---|---|
| Client-side calculation (`App.tsx:201`) vs backend `providerRuntime.ts` | **Authoritative Source Gap** | **Express is the single authoritative chart producer for AI.** AI requests must use a chart produced/verified by server `/api/astrology/compute`; frontend-local calculations may remain preview-only and are never authoritative AI input. |
| Ephemeris selection (`astronomy-engine` vs `swiss-ephemeris`) | **Approved v1.0 Decision** | Use `astronomy-engine` as the selected v1.0 AI provider baseline with server-side calculation authority and Lahiri settings. Phase 1 release acceptance must independently verify supported dates, time scales, coordinate outputs, and known boundary cases against suitable reference data; passing existing repository tests alone is not a new independent certification. Keep Swiss Ephemeris disabled for AI production until separate precision/convergence certification passes and AGPL obligations or a commercial license are documented and approved (`ASTROWORLD_SWISS_LICENSE_MODE`). |
| `profiles.preferred_ayanamsa` (`schema.sql:35`) | **Encoded Decision** | **Lahiri-only (`Lahiri_Chitrapaksha`) for AI v1.0.** |
| `strength.shadbala` vs `completeShadbala` & `ShadbalaFactor.verdict` | **Verified Inconsistency / Heuristic** | `SanitizedStrengthFacts.shadbala` maps `completeShadbala` (`classical_full`), drops unversioned `verdict` (`1.15`/`0.95`), and adds `meetsClassicalMinimum` (`>= 1.0`). |
| `specialPoints` (`shared/engine/specialPoints.ts`) | **Encoded Decision** | **Entire `specialPoints` object excluded from AI v1.0** (§6.1.2). |
| `computeProfileFingerprint()` (`types.ts:79-99`) | **Verified Privacy Bug** | Leaks `name.slice(0, 8)`. Forbidden in AI/cache/logs; replace in Phase 1. |
| `swissEphemerisAdapter.ts` nutation mismatch vs `CalculationManifest.nutationApplied` | **Verified Discrepancy** | Align nutation and manifest accuracy before enabling Swiss Ephemeris for AI. |
| `astrologyRoutes.ts:17` missing validation | **Verified Bug** | Add strict schema validation returning `400` in Phase 1. |
| Unversioned DTO prose (`classicalRule`, `mitigatingFactors`, `title`, `activeFactors`, `aspectDescription`, `significance`, `effects`, `remedies`, `summary`, `signification`, `description`) | **Sanitization Contract** | Stripped by `sanitizeChartForAI()` field allowlists; structural enums (`retrogradeDignityModifier`, `mitigationCodes`, `aspectKind`) & `isDayBirth`, `dashaYearDays`, expanded `provenance.ts` implemented in Phase 1. |

### 13.2 HMAC-Keyed Split Cache Design & Exact Temporal Precision
All cached chart data is **sensitive personal data** — accessible only by Express, scoped by verified server-derived `(userId, chartId)` (§8.2), encrypted at rest if using external Redis, and purged on chart edit/delete, account erasure, or `source_editions` rights revocation (`rightsEpoch` cache invalidation).

1. **Static Natal Cache (`planets`, `houses`, `vargas`, `chalit`, `upgrahas`, `strength`, `yogas`, `doshas`, `jaimini`, `ashtakavarga`, `panchanga`):**
   - **Key Format:** `"natal:" + cacheKeyVersion + ":" + userId + ":" + chartId + ":" + staticNatalHmac`
   - **`staticNatalHmac`:** `HMAC_SHA256(CACHE_KEY_HMAC_SECRET[cacheKeyVersion], RFC8785({ birthUtcIso, latitude6dp, longitude6dp, timezoneIana, ayanamshaSystem, houseSystem, lunarNodeType, nutationApplied, timeScaleUsed, ephemerisProvider, ephemerisDataset, ephemerisVersion, engineVersion, schemaVersion }))`
   - **TTL & Invalidation:** `24h`; immediately invalidated on `kundli_charts` `PUT`/`DELETE`, account deletion, or key/engine version bump.
2. **Exact-Timestamp Temporal Evaluation (`dasha.currentHierarchy`, `candidateTimingSignals`, `transits`):**
   - **No Coarser Bucketing Across Dasha Boundaries:** `dasha.currentHierarchy` (and any output sensitive to an exact Vimshottari `MD`/`AD`/`PD` boundary or exact ingress timestamp) **MUST** use exact `evaluationDateUtc` (millisecond ISO-8601 UTC) as its temporal input/cache key — OR be recomputed directly from cached static natal `Moon.siderealLongitude` + `birthUtcIso` + `exactEvaluationDateUtc`.
   - **Coarser Bucketing Permitted Only Under Engine-Proven Invariance:** A coarser bucket (e.g., `"15m"` or `"1h"`) may ONLY be used for a sub-output when the engine explicitly proves the output is invariant across the entire `[bucketStart, bucketEnd]` interval (e.g., no sign ingress or Sade Sati phase change occurs within the bucket).
   - **Temporal Cache Key Format:** `"temporal:" + cacheKeyVersion + ":" + userId + ":" + chartId + ":" + HMAC_SHA256(CACHE_KEY_HMAC_SECRET[cacheKeyVersion], RFC8785({ staticNatalHmac, evaluationDateUtcExactOrProvenInvariantBucket, invarianceProofFlag, dashaYearDays: 365.25, ephemerisProvider, ephemerisDataset, ephemerisVersion, engineVersion, schemaVersion }))`
3. **Timing-Scan Cache (`/internal/v1/engine/timing-scan`):**
   - **Key Format:** `"timingscan:" + cacheKeyVersion + ":" + userId + ":" + chartId + ":" + HMAC_SHA256(CACHE_KEY_HMAC_SECRET[cacheKeyVersion], RFC8785({ staticNatalHmac, fromUtcExact, toUtcExact, operationsSorted, stepDays, domain, planetsSorted, house, dashaLevel, dashaYearDays: 365.25, ephemerisProvider, ephemerisDataset, ephemerisVersion, engineVersion, schemaVersion }))`
   - **TTL:** `15m`–`60m` (scoped to `(userId, chartId)` and exact scan parameters).

### 13.3 Architectural Trade-offs
- **HTTP vs Async Messaging:** Sync HTTP/JSON for interactive `/internal/v1/interpret` + batched `/internal/v1/engine/timing-scan` (optional SSE later).
- **Vector Store:** Supabase PostgreSQL + `pgvector` keeps vector similarity in the same ACID transaction as `approval_status`, `effective_from`/`expires_at`, and `source_editions` rights filters.
- **Rule Store:** Relational PostgreSQL (`astrology_rules.active_version_id` -> `astrology_rule_versions` + `rule_version_source_lineage` + `rule_approval_events`) fits immutable versioning and approval triggers cleanly without graph DB overhead.
- **Caching:** Split HMAC-keyed natal/exact-temporal cache prevents Dasha-boundary staleness while eliminating redundant 16-Varga/full-Shadbala recomputation.
- **Deployment Topology:** Co-located private network initially; multi-instance/multi-region requires shared Redis for atomic nonces/one-time `jti`/cache + mTLS.

---

## 14. Testing and Acceptance Criteria

1. **Allowlist & Prose-Exclusion Parity:** Tests confirm `SanitizedCanonicalChart` drops `YogaFact.classicalRule`, `YogaFact.effects`, `DoshaFact.mitigatingFactors`, `DoshaFact.description`, `DoshaFact.remedies`, `TimingSignal.title`, `TimingSignal.activeFactors`, `TimingSignal.summary`, `TransitPlanet.aspectDescription`, `ShadbalaFactor.verdict`, `HouseInfo.significance`, `PlanetPosition.retrogradeDignityNote`, `CharaKaraka.signification`, `UpgrahaInfo.significance`, `VargaChart.purpose`, `sadeSati.description`, `EvidenceRecord.description`, all `specialPoints`, and all PII fields.
2. **Deterministic `verifiedFindings[]`, Registry Pinning, Non-Executable Templates & Mechanical `explanation` Guardrails:**
   - Tests verify `condition_spec` rejects unregistered selectors/code/SQL against the rule's pinned `fact_registry_version`, `effect_template` rejects Jinja/eval/loops/unregistered `{{variable_id}}` placeholders at **both** submission and pre-approval (`422 INVALID_EFFECT_TEMPLATE`), template values are plain-text escaped, and runtime null/missing template values fail closed with `TEMPLATE_VARIABLE_UNAVAILABLE`.
   - Tests verify active rules pinning retired/incompatible `fact_registry_version` or `template_registry_version` are quarantined cleanly (`RULE_SKIPPED_REGISTRY_INCOMPATIBLE`), never silently reinterpreted.
   - Tests verify `verifiedFindings[]` (`coreStatement`, `ruleApplications[]`, deterministic `confidenceBasis`, coded `contradictions[]`, coded `limitations[]`, exact timing boundaries, citations) is 100% deterministically reproducible without an LLM.
   - Tests verify **mechanical-only** `explanation` guardrails reject unknown `findingId` references, unrecognized calendar dates, and missing `HEALTH`/`FINANCE` disclaimers (**explicitly NOT claiming deterministic semantic verification of arbitrary LLM prose**).
3. **Hardened PostgreSQL View-Owner, Model Governance & Service-Role Tenant Isolation:**
   - DB tests confirm `astroworld_table_owner` base tables enforce `FORCE ROW LEVEL SECURITY`, `astroworld_ai_view_owner` (`NOSUPERUSER NOBYPASSRLS`) sees only approved/valid-date/licensed rows, `astroworld_ai_reader` (`NOSUPERUSER NOBYPASSRLS`) accesses `ai_readonly.v_approved_*` views only, `astrology_rules.active_version_id` pins the sole active approved rule version, `embedding_models` enforces `approval_status = 'APPROVED' AND is_active = true` (`approved_by <> created_by`, non-admin rejected), and `v_approved_chunk_embeddings` requires approved model + approved chunk + valid edition without any `knowledge_chunk_embeddings.approval_status` column.
   - **Service-Role IDOR & Isolation Tests:** Security tests verify that even though Express queries Supabase with `SUPABASE_SERVICE_ROLE_KEY` (bypassing RLS), every query/mutation on `kundli_charts`, `ai_conversations`, `ai_messages`, `user_ai_preferences`, `user_memory_items`, `/api/auth/export`, and `/api/auth/account` blocks cross-user reads/writes/deletes (`403`/`404`) when presented with forged `user_id` or another user's `chart_id`, `conversation_id`, `message_id`, or `memory_id`.
4. **Granular Multi-Source Licensing & Revocation:** Tests verify `rule_version_source_lineage` applies `BOOL_AND` conjunction (a `SOURCE_DERIVED` rule with missing lineage or linking any expired/revoked/`license_evidence_ref = NULL` edition fails closed or sets `allow_external_llm_transmission = false`), separate enforcement of `allow_local_embedding` vs `allow_external_embedding_transmission` (embedding), `allow_retrieval` (views), `allow_verbatim_quote` (citations), and `allow_external_llm_transmission` across **both** chunks and source-derived rule text (`effectTemplate`, `qualificationConditions`, `contradictionNotes`), plus immediate rights-revocation enforcement across retrieval views, embedding vector purge, external LLM prompts, and cached outputs.
5. **Capability, Horizon & Sampling Math:** Tests confirm `timingScanCapabilityToken` enforces `allowedFromUtc`/`allowedToUtc`, `requestId`, `allowedOperations`, one-time `jti` (`409` on reuse), `<= 1825d` (`400`), and exact `minStepDays = Math.floor(horizonDays / 120) + 1` rejection (`400`, zero silent truncation) across boundaries (`119, 120, 239, 240, 1825` days).
6. **HMAC & Cache Precision/Privacy:** Tests verify canonical HMAC (`X-Key-Id`), replay (`409`), HMAC-keyed user/chart-scoped split caches, rights-revocation invalidation, and exact `evaluationDateUtc` precision across Dasha boundaries (`dasha.currentHierarchy`).
7. **Editorial Separation, Consent & Guardrails:** DB tests confirm trusted server-derived `astrology_editor` / `ai_governance_admin` role enforcement and `reviewer_id <> created_by`; API tests confirm external-AI consent gate, best-effort PII rejection (`422`) when unminimizable, health/finance disclaimers, and complete export/erasure (including caches).

---

## 15. Risks and Approved Phase-Gate Decisions

### Key Risks
- **Inference & Quasi-Identification:** Mitigated by treating derived charts as sensitive personal data, Express service-role `userId` ownership isolation, intent-minimizing `ModelPromptContext`, explicit external-AI consent, and HMAC-keyed scoped caches.
- **Hallucinated Astrology / Dates / Citations:** Mitigated by `FactSelectorRegistry`, pinned immutable registry versions, non-executable templates, deterministic `verifiedFindings[]` separated from LLM `explanation`, mechanical-only narrative guardrails, restricted exact event types, and server-hydrated citations.
- **Privilege / Licensing Bypass:** Mitigated by `FORCE ROW LEVEL SECURITY`, complete view-owner base-table grants/RLS policies, non-NULL fail-closed rights, source-lineage conjunction, original-synthesis provenance review, embedding approval, and revocation sweeps.
- **Production Dependency Security:** The current baseline production certification is failing `npm audit --omit=dev --audit-level=high` because of reported production dependency advisories (including `body-parser`, `qs`, and the Vite dependency tree). Phase 1 must remediate with compatible targeted updates/overrides and rerun certification; no blind `npm audit fix --force` or unreviewed major upgrade.

### Approved Architecture Decisions (No Phase 0.2 Blocker)
1. **Ephemeris Authority:** AI v1.0 selects server-side Express + `@astroworld/shared` with `astronomy-engine` and Lahiri as its default implementation baseline; this document does not claim independent accuracy certification. Swiss Ephemeris remains optional and disabled for AI production until independent reference/convergence tests and a documented AGPL-compliance or commercial-license decision are approved. The frontend may retain local chart previews, but only server calculation is passed to AI.
2. **LLM Provider & Residency:** The architecture remains provider-independent; no LLM vendor is selected by this specification. A provider may be enabled for production only after data-residency assessment, ZDR/non-training contractual guarantees, DPA/security review, prompt-data minimization, and explicit per-user external-AI consent. Until then, deterministic findings and local/private model development remain available; external transmission is disabled.
3. **Deployment & Shared State:** Initial production is single-region with stateless Express/Python services and managed PostgreSQL. A shared managed Redis-compatible store is required from the first production deployment for atomic HMAC nonce replay protection, one-time capability `jti`, idempotency, distributed quotas/locks, shared caches, and `rightsEpoch` invalidation. In-memory nonce/LRU state is local-development only. Multi-region active-active is deferred until consistency, residency, and disaster-recovery certification.
4. **Rule/Tradition Governance:** Every approved rule is tagged `PARASHARI`, `JAIMINI`, or `SHARED_CLASSICAL`; Parashari is the initial v1.0 default profile, while Jaimini rules are available only when separately source-reviewed, registry-compatible, and approved. Comparative output labels each tradition separately. Cross-tradition convergence requires a separately approved interoperability registry and is off by default.

These decisions close the Phase 0.2 architecture gates. Vendor onboarding, Swiss Ephemeris enablement, and multi-region activation remain explicitly gated deployment activities; they do not authorize weakening the v1.0 contracts.

---

## 16. Future Implementation Phases

- **Phase 1 — Engine, Privacy & Internal Tool Hardening (TypeScript/Express):** First remediate the known production dependency audit findings with compatible targeted upgrades/overrides and verify `npm audit --omit=dev --audit-level=high`; do not use force upgrades or unreviewed major versions. Then replace `computeProfileFingerprint()`, add `/api/astrology/compute` validation, align `swissEphemerisAdapter` nutation/manifest, add `panchanga.isDayBirth`, `calculationManifest.dashaYearDays`, `meetsClassicalMinimum`, `retrogradeDignityModifier`, `mitigationCodes`, and structured transit `aspectKind`/`houseDistance`, expand `provenance.ts` (D10, completeShadbala, Chalit, Doshas, `EVID_TIMING_INGRESS_*`, `EVID_DASHA_BOUNDARY_*`), implement strict field-allowlist `sanitizeChartForAI()` + `chartContentHashSha256`, and implement one-time-`jti` capability-protected `POST /internal/v1/engine/timing-scan` (`<= 1825d`, `Math.floor(horizonDays / 120) + 1`).
- **Phase 2 — Database Schema, Hardened View-Owner & Editorial Governance (Supabase):** Create migrations for knowledge, 8-flag `source_editions` licensing, `embedding_models` (`approval_status`, `created_by`, `approved_by`, `approved_at`, `is_active`) + `embedding_model_approval_events`, `astrology_rules` (`active_version_id`) + immutable `astrology_rule_versions` (`fact_registry_version`, `template_registry_version`, `contradiction_registry_version`, `analytical_pillar`, `evidence_role`, `rule_system`, original-synthesis provenance attestation, `FactSelectorRegistry` AST, uniformly validated non-executable templates) + `rule_version_source_lineage` (`BOOL_AND`), `evidence_citations`, `editorial_role_grants`, `rule_approval_events` (`reviewer_id <> created_by`), `ai_*` (`verified_findings_json` + `explanation_json`) & `user_memory_items` + external-AI consent columns, `FORCE ROW LEVEL SECURITY` on base tables, `astroworld_ai_view_owner` + `astroworld_ai_reader` (`NOSUPERUSER NOBYPASSRLS`) + `ai_readonly.v_approved_*` (`security_barrier = true`) views, revoke `anon` select on `profiles`, add revocation vector purge jobs, and enforce service-role `userId` isolation across routes + export/delete.
- **Phase 3 — Python FastAPI AI Service (`astroworld-ai`):** Implement FastAPI + Pydantic v2 contracts, canonical HMAC-SHA256 (`X-Key-Id`) + replay middleware, `astroworld_ai_reader` client, pinned fact/template/contradiction registry compatibility validator (`RULE_SKIPPED_REGISTRY_INCOMPATIBLE` quarantine), non-executable uniformly validated `{{variable_id}}` renderer (`TEMPLATE_VARIABLE_UNAVAILABLE` fail-closed), `AnalyticalPillar` / `evidence_role` / `rule_system` taxonomy, versioned `ContradictionCodeRegistry`, `FactSelectorRegistry` deterministic evaluator (`RuleEvaluationResult` -> `verifiedFindings[]` with deterministic `confidenceBasis` + coded `contradictions`/`limitations`), `BOOL_AND` `allow_external_llm_transmission` gating on chunks AND rule-derived text, intent-minimized `ModelPromptContext` builder, provider-independent LLM adapter (`explanation` only), mechanical post-generation guardrails + server-hydrated citations, and health/finance safety guardrails.
- **Phase 4 — Express Gateway, HMAC Cache & Frontend Integration:** Implement `/api/ai/*` public routes with strict server-derived `userId` isolation on all parent/child service-role queries (external-AI consent gate, rate/quota, `X-Idempotency-Key`, one-time capability issuance, HMAC-keyed split natal + exact-evalDate temporal + timing-scan cache + `rightsEpoch` invalidation), server-verified two-stage editorial & model approval APIs (`app_metadata` / `editorial_role_grants`), React UI clearly separating `verifiedFindings[]` from `explanation` + consent/memory controls, and full end-to-end security/IDOR/licensing verification.

---

*Last updated: 2026-12-05 | Status: `FINALIZED` (Product Owner Authorized; Phase 0.2 Architecture Accepted)*
