---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration
**Phase:** 1 - Engine, Privacy & Internal Tool Hardening
**Status:** planning
**Plan:** 1.2 - Server-authoritative chart input and validation

## Last Action

- Finalized `.gsd/SPEC.md` and merged it into protected `main` through PR #1.
- Merged the Phase 1 roadmap and Plan 1.1 planning artifacts through PR #2.
- Completed Plan 1.1 through PR #4 (`bd3fc604df0186a9ce2fe87508ae2364394b462d`).
- Dependency remediation: body-parser 1.20.9, qs 6.16.2, Vite 8.4.1, Vitest/@vitest-mocker 4.1.12, and compatible Vite/Tailwind plugins; build-time tools are now in devDependencies.
- Regenerated lockfile v3 from workspace manifests. CI verified clean `npm ci`, 0 full-workspace vulnerabilities, and 0 production vulnerabilities.
- PR #4 passed standard Node 22/npm 10 CI (backend typecheck, frontend lint/build, Vitest, Phase 9/10 truth/precision/security); core engine production certification; and dependency diagnostics.
- Verified `main.protected = true`; no direct writes to `main` were made.

## Next Steps

1. Complete Plan 1.2: strict server-side BirthProfile/request validation and exact evaluation timestamp handling for `POST /api/astrology/compute`.
2. Complete Plan 1.3: replace the privacy-leaking fingerprint and implement the strict AI chart DTO/content-hash/provenance boundary.
3. Complete Plan 1.4: HMAC service authentication, replay protection, one-time timing capabilities, and bounded timing scans.
4. Verify all Phase 1 must-haves and update the roadmap/phase summary before starting Phase 2 database governance.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Express + `@astroworld/shared` server path; Astronomy Engine + Lahiri baseline; independent precision verification required | 2026-12-05 | Phases 1, 3, 4 |
| External LLM | Provider-neutral; external transmission disabled until residency, ZDR/non-training, DPA/security, and per-user consent gates pass | 2026-12-05 | Phases 3, 4 |
| Production coordination | Shared managed Redis-compatible state required in every production deployment | 2026-12-05 | Phases 1, 3, 4 |
| Interpretive system | Explicit `PARASHARI` / `JAIMINI` / `SHARED_CLASSICAL` rule tags; no implicit cross-system convergence | 2026-12-05 | Phases 2, 3, 4 |
| Swiss Ephemeris | Disabled for AI production until independent precision/convergence evidence and license approval | 2026-12-05 | Phase 1 release gate |
| Dependency audit | Full and production audits both clean; no advisory exceptions or forced upgrades | 2026-12-05 | Phase 1 |

## Blockers

- None for Plan 1.2. Continue through feature branches and PRs; merge only after green required checks.
- GitHub Actions is the execution environment available through this connection; no local shell or deployment runtime is exposed.

## Concerns

- `computeProfileFingerprint` still includes a normalized name prefix and birth inputs in a predictable non-cryptographic hash; replace it in Plan 1.3 and audit every call site.
- `POST /api/astrology/compute` still casts raw request JSON to `BirthProfile`, silently defaults a missing profile, and forwards an unchecked evaluation date; Plan 1.2 closes this boundary.
- `GET /api/astrology/default` is an explicit benchmark route and must retain that role; do not use it as a fallback for user POST requests.
- Keep the deterministic TypeScript engine authoritative. Do not add Python calculations or change astronomical formulas in Phase 1.

## Session Context

- The GitHub connector supports repo reads/writes, branches, PRs, Actions jobs/logs/artifacts, but no shell/terminal. Never claim local command execution.
- Antigravity subagent invocation is unavailable here; follow the repository's sequential one-plan-at-a-time fallback.
- Do not install dependencies, add Python service scaffolding, or create database migrations until the applicable phase plan authorizes them.