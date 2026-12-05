---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration
**Phase:** 1 - Engine, Privacy & Internal Tool Hardening
**Status:** planning
**Plan:** 1.1 - Production dependency remediation and supply-chain gate

## Last Action

- Finalized `.gsd/SPEC.md` and merged PR #1 to protected `main` as commit `c8a8cfb37ec30c9deca4781be166dc15596778ae`.
- PR #1 CI run `47490990207` completed successfully: backend typecheck, frontend lint/build, Vitest, classical truth, engine precision, and security gates all passed.
- Verified GitHub now reports `main.protected = true`; PR #1 was merged through the normal PR merge API.
- Opened PR #2 for the roadmap, state, and Plan 1.1. PR #2 is now targeted at `main`; its CI must run on the updated head before merge.
- Inspected current code and identified Phase 1 targets: production dependency advisory paths, `computeProfileFingerprint` in `shared/engine/types.ts`, and request validation in `backend/src/routes/astrologyRoutes.ts`.

## Next Steps

1. Verify PR #2 checks pass and merge the planning artifacts to protected `main`.
2. Execute Plan 1.1 on a fresh feature branch: capture dependency graph/audit evidence, apply the minimal compatible package fix, and rerun audit/build/precision/security gates.
3. After Plan 1.1 is verified and merged, create and execute Plan 1.2 for authoritative server calculation and API input validation.
4. Continue sequentially through the remaining Phase 1 plans, updating STATE after each verified commit.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Server-side Express + `@astroworld/shared`; Astronomy Engine + Lahiri baseline; independent precision verification required | 2026-12-05 | Phases 1, 3, 4 |
| External LLM | Provider-neutral; external transmission disabled until residency, ZDR/non-training, DPA/security, and per-user consent gates pass | 2026-12-05 | Phases 3, 4 |
| Production coordination | Shared managed Redis-compatible state required in every production deployment | 2026-12-05 | Phases 1, 3, 4 |
| Interpretive system | Parashari default profile; explicit `rule_system`; no implicit cross-system convergence | 2026-12-05 | Phases 2, 3, 4 |
| Swiss Ephemeris | Disabled for AI production until independent precision/convergence evidence and license approval | 2026-12-05 | Phase 1 release gate |

## Blockers

- [ ] PR #2 is open against protected `main`; its current head has no Actions run yet after retargeting. A fresh commit will trigger CI if GitHub has not scheduled it automatically.
- [ ] GitHub reports the `main` branch as protected. Branch-protection details endpoint is not readable by the connected integration, but branch metadata confirms `protected: true`.

## Concerns

- The current `main` production certification failed `npm audit --omit=dev --audit-level=high`; Phase 1 Plan 1.1 addresses this before feature work.
- The connected GitHub integration has no shell/terminal, so dependency diagnostics and builds must be run in GitHub Actions; plans must capture actual job logs and not claim local execution.
- `computeProfileFingerprint` currently incorporates the normalized name and birth inputs into a predictable non-cryptographic hash. Audit all call sites before replacing it; it must not be treated as authentication or a privacy boundary.
- `/api/astrology/compute` currently casts request input to `BirthProfile` without a route-level schema validation step and falls back to `DEFAULT_BIRTH_PROFILE` when the request profile is absent. Tighten the user-facing route without breaking the explicit default benchmark endpoint.
- Swiss Ephemeris and the eventual external LLM provider remain gated by documented evidence/compliance decisions, not by implementation preference.

## Session Context

- The GitHub connector does not provide a shell/terminal or deployment runtime. Use GitHub Actions for empirical build/test proof; do not claim tests ran locally.
- The repository's GSD workflow requests Antigravity subagents, but this connection exposes no `invoke_subagent`; follow `PROJECT_RULES.md` degraded mode and author one execution plan per planning session.
- Do not edit application code, install dependencies, add Python service scaffolding, or create migrations until the Phase 0.2 specification PR is merged to `main` and the relevant Phase 1 plan is reviewed.