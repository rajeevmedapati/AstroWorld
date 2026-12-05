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

- Finalized `.gsd/SPEC.md` on `phase-0.2/finalize-ai-architecture` and opened PR #1.
- PR #1 CI run `47490990207` completed successfully: backend typecheck, frontend lint/build, Vitest, classical truth, engine precision, and security gates all passed.
- Main remains at `b18792847357eaac3ccde50483f78e6c7a15933b`; no changes have been written to `main`.
- Confirmed the repository reports `main.protected = false`. The connected GitHub integration cannot write branch-protection settings; this is an owner-side repository setting.
- Inspected current code and identified the first Phase 1 targets: production dependency advisory paths, `computeProfileFingerprint` in `shared/engine/types.ts`, and unvalidated request parsing in `backend/src/routes/astrologyRoutes.ts`.

## Next Steps

1. Enable `main` branch protection in GitHub Settings (require pull requests and the successful CI status check; block force pushes and branch deletion).
2. Review/merge PR #1 only after the repository protection rule is active.
3. Merge the stacked Phase 1 planning PR after PR #1; execute Plan 1.1 against the finalized mainline.
4. Create Plan 1.2 only after Plan 1.1 is verified and committed.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Server-side Express + `@astroworld/shared`; Astronomy Engine + Lahiri baseline; independent precision verification required | 2026-12-05 | Phases 1, 3, 4 |
| External LLM | Provider-neutral; external transmission disabled until residency, ZDR/non-training, DPA/security, and per-user consent gates pass | 2026-12-05 | Phases 3, 4 |
| Production coordination | Shared managed Redis-compatible state required in every production deployment | 2026-12-05 | Phases 1, 3, 4 |
| Interpretive system | Parashari default profile; explicit `rule_system`; no implicit cross-system convergence | 2026-12-05 | Phases 2, 3, 4 |
| Swiss Ephemeris | Disabled for AI production until independent precision/convergence evidence and license approval | 2026-12-05 | Phase 1 release gate |

## Blockers

- [ ] `main` protection is currently disabled (`protected: false`). The GitHub connection supports reading branch metadata but does not expose branch-protection writes. Owner action required in repository Settings.
- [ ] PR #1 is open and its CI passed; it must land before implementation can start on `main`.
- [ ] Phase 1 planning PR is stacked on PR #1 and must be merged/rebased after the specification PR is merged.

## Concerns

- The current `main` production certification failed `npm audit --omit=dev --audit-level=high`; Phase 1 Plan 1.1 addresses this before feature work.
- `computeProfileFingerprint` currently incorporates the normalized name and birth inputs into a predictable non-cryptographic hash. Audit all call sites before replacing it; it must not be treated as authentication or a privacy boundary.
- `/api/astrology/compute` currently casts request input to `BirthProfile` without a route-level schema validation step and falls back to `DEFAULT_BIRTH_PROFILE` when the request profile is absent. Tighten the user-facing route without breaking the explicit default benchmark endpoint.
- Swiss Ephemeris and the eventual external LLM provider remain gated by documented evidence/compliance decisions, not by implementation preference.

## Session Context

- The GitHub connector does not provide a shell/terminal or deployment runtime. Use GitHub Actions for empirical build/test proof; do not claim tests ran locally.
- The repository's GSD workflow requests Antigravity subagents, but this connection exposes no `invoke_subagent`; follow `PROJECT_RULES.md` degraded mode and author one execution plan per planning session.
- Do not edit application code, install dependencies, add Python service scaffolding, or create migrations until the Phase 0.2 specification PR is merged to `main` and the relevant Phase 1 plan is reviewed.