---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration
**Phase:** 1 - Engine, Privacy & Internal Tool Hardening
**Status:** planning
**Plan:** 1.6 - Internal HMAC, one-time capabilities and bounded timing scans

## Last Action

- Completed Phase 0.2 specification and merged it to protected main via PR #1.
- Completed Plan 1.1 dependency remediation via PR #4: full/production audits zero vulnerabilities, standard Node 22/npm 10 CI and production certification passed.
- Completed Plan 1.2 strict server compute validation via PR #6: user POST requires validated BirthProfile, no demo fallback, exact evaluation instant, generic errors and explicit benchmark route; standard CI/certification passed.
- Completed Plan 1.3 fingerprint removal via PR #8: unsafe name/DOB fingerprint deleted and public export regression guard added; standard CI/certification passed.
- Completed Plan 1.4 typed facts/provenance via PR #10: structural day/night, Dasha year, dignity/transit/Dosha codes and expanded D10/strength/Bhava/Chalit/Dasha provenance; no astronomical formulas changed; CI/certification passed.
- Completed Plan 1.5 sanitized chart v1.0 via PR #12 (`03a288bb4fb399d379e91b3ca4158fbe3d2749b4`): explicit nested DTO pickers, PII/prose exclusions, registered evidence selectors, bounded Dasha, complete Shadbala gate, separate Western overlay, RFC 8785 canonical JSON, SHA-256 hash. Recursive privacy/JCS/hash tests, standard CI and production certification passed.
- Confirmed `main.protected = true`; all changes were merged through PRs.

## Next Steps

1. Complete Plan 1.6: raw-byte HMAC, key rotation, atomic nonce replay protection, one-time `jti` capability, strict request/ownership checks, and no-clamp timing engine limits.
2. Verify all Phase 1 must-haves and produce an empirical phase completion summary.
3. Start Phase 2 database/RLS/licensing/editorial governance plans only after Phase 1 is verified.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Express + `@astroworld/shared` server path; Astronomy Engine + Lahiri baseline; independent precision verification required | 2026-12-05 | Phases 1, 3, 4 |
| External LLM | Provider-neutral; external transmission disabled until residency, ZDR/non-training, DPA/security, and per-user consent gates pass | 2026-12-05 | Phases 3, 4 |
| Production coordination | Shared managed Redis-compatible atomic state required for nonce replay, capability jti, idempotency, quota and cache consistency; no new Redis SDK until deployment adapter decision | 2026-12-05 | Phases 1, 3, 4 |
| Interpretive system | Explicit `PARASHARI` / `JAIMINI` / `SHARED_CLASSICAL` rule tags; no implicit cross-system convergence | 2026-12-05 | Phases 2, 3, 4 |
| Swiss Ephemeris | Disabled for AI production until independent precision/convergence evidence and license approval | 2026-12-05 | Phase 1 release gate |
| Dependency audit | Full and production audits both clean; no advisory exceptions or forced upgrades | 2026-12-05 | Phase 1 |
| Chart identity | No derived DOB/name fingerprint; server-issued chartRefId and userId/chartId-scoped HMAC are required for AI/cache identities | 2026-12-05 | Phases 1, 2, 4 |
| Internal service security | Separate rotating INTERNAL_AUTH_KEYS_JSON and CAPABILITY_SIGNING_KEYS_JSON; HMAC raw body canonicalization; shared atomic store required in production | 2026-12-05 | Phases 1, 3, 4 |

## Blockers

- No product/methodology blocker for Plan 1.6. Production operation will remain fail-closed until deployment supplies separate key rings and injects a shared Redis-compatible atomic store; these secrets must be provisioned outside git.
- GitHub Actions is the execution environment exposed here; no local shell or deployment runtime is available.

## Concerns

- In-memory replay state is permitted only for local development and isolated tests; it cannot be used in production or staging, even for one instance.
- Internal authentication hashes exact request bytes before JSON parsing and rejects query strings. HMAC does not itself solve SSRF; private egress, static internal URLs and redirect rejection belong to the later Python/gateway deployment plans.
- The timing engine currently clamps requests above five years and silently caps sampling. Plan 1.6 must convert these to explicit validation failures at the engine entrypoint, not just route-level guards.
- The timing route must load `kundli_charts` using both `(id, user_id)` predicates and recalculate via the configured server-side ephemeris. It must not accept birth data/chart facts from Python.
- No public AI route, Python implementation, provider SDK, Redis dependency, database migration, or external model transmission is included in Phase 1.

## Session Context

- The GitHub connector provides repository read/write, branches, PRs and Actions logs; it has no local terminal or deployment runtime.
- Antigravity subagents are unavailable; follow the repository's sequential GSD fallback.
- All internal keys are deployment secrets, never source files or repository variables with broad read scopes.