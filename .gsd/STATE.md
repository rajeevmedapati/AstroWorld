---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration
**Phase:** 1 - Engine, Privacy & Internal Tool Hardening
**Status:** planning
**Plan:** 1.5 - SanitizedCanonicalChart v1.0 and canonical hash

## Last Action

- Completed Phase 0.2 architecture specification and merged to protected main via PR #1.
- Completed Plan 1.1 dependency remediation via PR #4: targeted compatible package/security fixes, regenerated lockfile v3, full and production audits both 0 vulnerabilities, standard Node 22/npm 10 CI and production certification passed.
- Completed Plan 1.2 server compute validation via PR #6: strict BirthProfile and timestamp parsing, no implicit demo fallback, stable 400 errors, generic calculation errors; standard CI and production certification passed.
- Completed Plan 1.3 fingerprint removal via PR #8: removed deterministic birth-profile fingerprint export; regression test confirms shared package no longer exports it; standard CI and certification passed.
- Completed Plan 1.4 typed facts/provenance via PR #10 (`47d007fb61c636344c84154764ff23f2e73aa85a`): typed Dasha year/day-night/dignity/transit/Dosha facts, D10/complete Shadbala/Bhava Bala/Chalit/Dosha/exact MD-AD-PD evidence, deterministic typed evidence codes/values; no astronomy formulas changed. Standard CI, classical precision/security suites, production audit and certification all passed.
- Confirmed protected main; all changes landed through reviewed PRs.

## Next Steps

1. Complete Plan 1.5: backend-only strict SanitizedCanonicalChart v1.0 nested allowlists and RFC 8785 canonical SHA-256 with full PII/prose exclusion tests.
2. Complete Plan 1.6: implement internal HMAC service authentication, shared replay/nonce store, scoped one-time timing capabilities, and bounded timing scans.
3. Verify Phase 1 must-haves and produce a phase completion report before Phase 2 database governance.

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

- None for Plan 1.5. Continue sequentially through protected-main PRs.
- GitHub Actions is the execution environment available through this connection; no local shell or deployment runtime is exposed.

## Concerns

- The serializer must never spread or JSON-serialize AIInterpretationContext. Every nested object is reconstructed from strict field allowlists.
- Source fact paths now exist for all key domains, but the sanitizer must translate them to registered selectors/JSON pointers and fail closed for unknown paths/codes.
- Complete Shadbala is already available separately from the legacy partial method; the sanitized DTO must use completeShadbala and derive the exact >=1.0 classical threshold rather than copy heuristic verdicts.
- The full nested Dasha tree can be very large; sanitizer must retain MD/AD and PD only for active periods or explicitly requested evaluation windows.
- No external model calls, provider SDKs, or raw birth-profile transmission are included in Phase 1.

## Session Context

- GitHub connector supports repository read/write, branches, PRs, Actions jobs/logs/artifacts; it does not expose a local shell or deployment runtime.
- Antigravity subagent invocation is unavailable here; follow sequential single-plan execution.
- Keep Node `crypto` and JCS code in backend only; `shared/engine` remains browser-safe.