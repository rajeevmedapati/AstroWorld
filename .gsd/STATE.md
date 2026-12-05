---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration  
**Phase:** 2 - Database, Licensing & Editorial Governance  
**Status:** planning  
**Plan:** 2.1 - License-aware knowledge catalog foundation

## Last Action

- Closed Phase 1 after all six implementation plans merged into protected `main` through PRs #4, #6, #8, #10, #12 and #14.
- Confirmed PRs #10, #12 and #14 standard CI and production-certification workflows completed successfully.
- Phase 1 completion evidence is recorded in `.gsd/phases/1/1-PHASE-SUMMARY.md`.
- Plan 1.6 raw-byte HMAC, separate service/capability key rings, 60-second clock skew, 120-second nonce TTL, atomic replay store, one-time capability jti, chart ownership validation and strict timing limits are merged.
- Main remains protected; no direct main writes were used.
- Current Supabase baseline contains profiles, kundli_charts, user_bookmarks and audit_logs only. No AI knowledge/rule tables or migrations directory exist yet.
- Plan 2.1 is the first additive migration for source/edition/document/chunk tables, independent rights and the constrained view-owner row boundary.

## Next Steps

1. Execute Plan 2.1 and verify the migration against a clean PostgreSQL 16 instance in GitHub Actions.
2. Execute Plan 2.2 for embedding models/vector records and server-governed embedding approval.
3. Execute Plan 2.3 for immutable astrology rule versions, source lineage, citations and approval-event integrity.
4. Execute Plan 2.4 for view-owner/reader roles, security-barrier views, fail-closed rights conjunction and query-time revocation.
5. Execute Plan 2.5 for AI conversations/messages, preferences/consent, user memory and audit records.
6. Verify Phase 2 against PostgreSQL before beginning Python implementation.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Express + `@astroworld/shared` server path; Astronomy Engine + Lahiri baseline | 2026-12-05 | All phases |
| External LLM | Provider-neutral; external transmission disabled until provider residency, ZDR/non-training, DPA/security and per-user consent gates pass | 2026-12-05 | Phases 3-4 |
| Production coordination | Shared managed Redis-compatible atomic state required for nonce replay, capability jti, idempotency, quota and cache consistency | 2026-12-05 | Phases 1, 3-4 |
| Interpretive system | Explicit `PARASHARI` / `JAIMINI` / `SHARED_CLASSICAL`; no implicit cross-system convergence | 2026-12-05 | Phases 2-3 |
| Swiss Ephemeris | Disabled for AI production until independent precision/convergence evidence and license approval | 2026-12-05 | Release gate |
| Source rights | Eight independent rights, each NOT NULL DEFAULT FALSE; source-derived rules require non-empty lineage and fail-closed conjunction | 2026-12-05 | Phase 2 |
| Rule governance | Immutable version pins for fact/template/contradiction registries; two-person approval with server-verified roles | 2026-12-05 | Phases 2-3 |
| AI reader | Separate NOBYPASSRLS reader role may query approved `ai_readonly.v_approved_*` views only; zero base-table grants | 2026-12-05 | Phase 2-3 |

## Blockers

- No methodology/product blocker for Plan 2.1.
- Deployment provisioning remains a separate gate before enabling internal service traffic: provision both key rings outside Git and inject a shared Redis-compatible atomic store.
- GitHub Actions and repository APIs are available; no live production Supabase project or deployment runtime is connected.

## Risks and Constraints

- Public availability does not imply AI/commercial/retrieval permission. All eight source rights default to false; source text is unavailable unless active rights and evidence are present.
- The view-owner cannot own base tables, bypass RLS or receive DML. It must receive SELECT only and explicit policies on every base dependency.
- `knowledge_documents` requires its own view-owner RLS policy even where chunk/document joins exist.
- PostgreSQL `BOOL_AND` ignores NULL; every rights aggregation must use `BOOL_AND(COALESCE(flag, FALSE))` and reject empty lineage for source-derived rules.
- No source text or license is preloaded. Phase 2 establishes governance mechanics only; it does not assert any edition is public domain or cleared for use.
- No Python service, provider SDK, external embedding API, public AI route or external LLM transmission is allowed in Phase 2.
- PostgreSQL test bootstrap is fixture-only and must never enter production migrations.
- Phase 1 code is complete, but production internal timing calls remain disabled until deployment provisions the required key rings and shared atomic store.

## Session Context

- GitHub connector supports repository read/write, branches, PRs and Actions logs; no local terminal or deployment runtime is exposed.
- Antigravity subagent invocation is unavailable; execute one GSD plan at a time and do not claim delegation.
- Keep all secrets outside Git. Never claim migrations were applied to the user's real Supabase project; only GitHub CI database evidence is available.
