---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration
**Phase:** 1 - Engine, Privacy & Internal Tool Hardening
**Status:** planning
**Plan:** 1.4 - Typed structural facts and evidence provenance

## Last Action

- Completed Phase 0.2 and merged finalized architecture spec to protected main via PR #1.
- Completed Plan 1.1 dependency remediation via PR #4: patched production/test dependency graph, clean full and production audits, standard CI and production certification passed.
- Completed Plan 1.2 server compute request validation via PR #6: strict BirthProfile and RFC3339 evaluation timestamp parsing, no implicit demo fallback, stable 400 errors, generic calculation errors, benchmark route preserved; standard CI and production certification passed.
- Completed Plan 1.3 fingerprint removal via PR #8 (`bc3a618439cca671c31fab3cd042f557bbd69716`): removed unsafe deterministic name/DOB/time/location fingerprint; no internal callers existed; shared public export regression test added; standard CI and production certification passed.
- Verified `main.protected = true`; all application changes remain PR-only.
- Audited current engine: Dasha uses an internal 365.25-day constant; canonicalChart computes day/night classification locally; dignity already emits a typed retrograde modifier but PlanetPosition only exports prose; transit aspects contain free-text labels but no aspectKind/houseDistance; provenance lacks D10, strength, Bhava Bala, Chalit, Dosha and exact active Dasha boundary records.

## Next Steps

1. Complete Plan 1.4: expose typed structural fields and expand provenance using only existing calculation outputs.
2. Complete Plan 1.5: implement strict field allowlists for SanitizedCanonicalChart v1.0, canonical RFC 8785 serialization and SHA-256 hash.
3. Complete Plan 1.6: implement internal HMAC service authentication, shared nonce/replay store, one-time capabilities and bounded timing scans.
4. Verify Phase 1 must-haves and produce the phase summary before Phase 2 database governance.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Express + `@astroworld/shared` server path; Astronomy Engine + Lahiri baseline; independent precision verification required | 2026-12-05 | Phases 1, 3, 4 |
| External LLM | Provider-neutral; external transmission disabled until residency, ZDR/non-training, DPA/security, and per-user consent gates pass | 2026-12-05 | Phases 3, 4 |
| Production coordination | Shared managed Redis-compatible state required in every production deployment | 2026-12-05 | Phases 1, 3, 4 |
| Interpretive system | Explicit `PARASHARI` / `JAIMINI` / `SHARED_CLASSICAL` rule tags; no implicit cross-system convergence | 2026-12-05 | Phases 2, 3, 4 |
| Swiss Ephemeris | Disabled for AI production until independent precision/convergence evidence and license approval | 2026-12-05 | Phase 1 release gate |
| Dependency audit | Full and production audits both clean; no advisory exceptions or forced upgrades | 2026-12-05 | Phase 1 |
| Chart identity | No derived DOB/name fingerprint; server-issued chartRefId and userId/chartId-scoped HMAC are required for AI/cache identities | 2026-12-05 | Phases 1, 2, 4 |

## Blockers

- None for Plan 1.4. Continue through feature branches and PRs; merge only after green required checks.
- GitHub Actions is the execution environment available through this connection; no local shell or deployment runtime is exposed.

## Concerns

- `AIInterpretationContext` includes `birthProfile`, `ephemeris`, `pastCalibration`, and `specialPoints`; it must never be serialized wholesale to an AI service.
- `buildEvidencePool` currently includes legacy narrative `description` and `ruleReference` fields for the existing UI. The new `ruleReferenceCode`, `valueType`, and `canonicalValue` fields are the only structural evidence fields for the future AI serializer.
- `provenance.ts` currently covers D1/D9 and only active MD/AD summaries; Plan 1.4 expands D10, complete Shadbala, Bhava Bala, Chalit, Doshas and exact current MD/AD/PD boundaries.
- External transmission remains disabled until provider compliance and explicit user consent gates are implemented and reviewed.

## Session Context

- The GitHub connector supports repo reads/writes, branches, PRs, Actions jobs/logs/artifacts, but no shell/terminal. Never claim local command execution.
- Antigravity subagent invocation is unavailable here; follow the repository's sequential one-plan-at-a-time fallback.
- Do not add Python service scaffolding or database migrations until the appropriate later phase plan authorizes them.