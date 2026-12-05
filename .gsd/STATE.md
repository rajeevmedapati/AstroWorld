---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration
**Phase:** 1 - Engine, Privacy & Internal Tool Hardening
**Status:** planning
**Plan:** 1.3 - Remove unsafe birth-profile fingerprint export

## Last Action

- Completed Phase 0.2 and merged finalized architecture spec to protected main via PR #1.
- Completed Plan 1.1 dependency remediation via PR #4 (`bd3fc604df0186a9ce2fe87508ae2364394b462d`): body-parser 1.20.9, qs 6.16.2, Vite 8.4.1, Vitest/@vitest-mocker 4.1.12, patched plugins; full and production dependency audits both 0 vulnerabilities.
- Completed Plan 1.2 server compute request validation via PR #6 (`ac0bedd9a964cebd8dab53224c85b02053396cc2`): strict BirthProfile and RFC3339 evaluation timestamp parsing, no implicit demo fallback, stable 400 errors, generic calculation errors, explicit benchmark route preserved.
- PR #6 standard CI passed: backend typecheck, frontend lint/build, Vitest (new validation suite included), classical truth/precision/security gates. Production certification passed: audit, frontend build, and core-engine/Phase 9 verification.
- Confirmed `main.protected = true`; all application changes were merged through PRs.
- Repository-wide TypeScript scan across 76 source files found `computeProfileFingerprint` only at its definition in `shared/engine/types.ts`; no frontend/backend/shared callers remain.

## Next Steps

1. Complete Plan 1.3: remove the unsafe profile fingerprint export and add a regression test for the shared public API surface.
2. Complete Plan 1.4: add typed structural facts needed by the sanitizer and expand evidence provenance for D10, complete Shadbala, Bhava Bala, Chalit, Doshas, and exact Dasha boundaries.
3. Complete Plan 1.5: implement field-allowlisted SanitizedCanonicalChart v1.0 plus RFC 8785 canonical hashing and data-minimization tests.
4. Complete Plan 1.6: harden internal HMAC authentication, replay/nonce state, one-time timing capabilities, and bounded timing scans.
5. Verify all Phase 1 must-haves and produce a phase summary before Phase 2 database governance.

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

- None for Plan 1.3. Continue through feature branches and PRs; merge only after green required checks.
- GitHub Actions is the execution environment available through this connection; no local shell or deployment runtime is exposed.

## Concerns

- `computeProfileFingerprint` is currently only an exported definition; Plan 1.3 removes it. No internal TypeScript caller was found in the full source scan.
- `AIInterpretationContext` includes `birthProfile`, `ephemeris`, `pastCalibration`, and `specialPoints`; it must never be serialized wholesale to an AI service.
- `buildEvidencePool` currently includes narrative `description` strings and only partial coverage; source-derived prose and incomplete fact lineage must not cross the AI boundary.
- `provenance.ts` still lacks required D10, completeShadbala, Bhava Bala, Chalit, Dosha, and exact Dasha-boundary evidence; Plan 1.4 addresses the structural evidence contract.
- External transmission remains disabled until provider compliance and explicit user consent gates are implemented and reviewed.

## Session Context

- The GitHub connector supports repo reads/writes, branches, PRs, Actions jobs/logs/artifacts, but no shell/terminal. Never claim local command execution.
- Antigravity subagent invocation is unavailable here; follow the repository's sequential one-plan-at-a-time fallback.
- Do not add Python service scaffolding or database migrations until the appropriate later phase plan authorizes them.