---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration  
**Phase:** 2 - Database, Licensing & Editorial Governance  
**Status:** planning  
**Plan:** 2.2 - Embedding model governance and vector storage

## Last Action

- Phase 1 complete: all six plans merged via PRs #4, #6, #8, #10, #12 and #14; summary at `.gsd/phases/1/1-PHASE-SUMMARY.md`.
- Completed Plan 2.1 via PR #16 (merge commit `f63aa7debd8194eefa77fa1d35fc1332d246db1a`): additive source/edition/document/chunk migration, eight independently default-denied rights, forced RLS, SELECT-only view-owner, no ai_reader base grants, composite edition lineage, and anon profile-read revocation.
- Plan 2.1 PostgreSQL 16 workflow run `47500189996` passed after switching to the supported Ubuntu `postgresql-client` package. Bootstrap, current Supabase baseline, migration and all rights/RLS/ownership SQL assertions passed.
- Plan 2.1 PR standard CI run `47500190004` passed: backend typecheck, frontend lint/build, Vitest, classical truth/precision/security.
- Plan 2.1 production certification `47500190012` passed: dependency audit, frontend build and core engine/Phase 9 checks.
- Main remains protected; all changes merged through PRs.
- The current schema now contains the four knowledge-catalog tables; embeddings, rule-version tables, approved views and AI persistence are not yet present.

## Next Steps

1. Complete Plan 2.2: provider-neutral embedding model registry, independent approval authority, pgvector storage, dimension checks, per-model HNSW activation and local/external embedding-right enforcement.
2. Complete Plan 2.3: immutable astrology rule versions, source lineage, evidence citations and two-person editorial approvals.
3. Complete Plan 2.4: hardened view-owner/reader roles, security-barrier approved views, fail-closed multi-source rights conjunction and revocation behavior.
4. Complete Plan 2.5: AI conversations/messages, user preferences/consent, memory and audit records.
5. Verify Phase 2 against PostgreSQL 16/pgvector before beginning Python implementation.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Express + `@astroworld/shared` server path; Astronomy Engine + Lahiri baseline | 2026-12-05 | All phases |
| External LLM | Provider-neutral; external transmission disabled until provider residency, ZDR/non-training, DPA/security and per-user consent gates pass | 2026-12-05 | Phases 3-4 |
| Production coordination | Shared managed Redis-compatible atomic state required for nonce replay, capability jti, idempotency, quota and cache consistency | 2026-12-05 | Phases 1, 3-4 |
| Interpretive system | Explicit `PARASHARI` / `JAIMINI` / `SHARED_CLASSICAL`; no implicit cross-system convergence | 2026-12-05 | Phases 2-3 |
| Swiss Ephemeris | Disabled for AI production until independent precision/convergence evidence and license approval | 2026-12-05 | Release gate |
| Source rights | Eight independent rights, each NOT NULL DEFAULT FALSE; source-derived rules require non-empty lineage and fail-closed conjunction | 2026-12-05 | Phase 2 |
| Embedding model governance | Provider-neutral dimensions and metrics; independent ai_governance_admin/platform_admin approval; model-specific HNSW index required before activation | 2026-12-05 | Phase 2-3 |
| Embedding transmission | Local and external embeddings are separate rights; external text transmission stays disabled unless that edition explicitly permits it | 2026-12-05 | Phase 2-3 |
| AI reader | Separate NOBYPASSRLS reader role may query approved `ai_readonly.v_approved_*` views only; zero base-table grants | 2026-12-05 | Phase 2-3 |

## Blockers

- No methodology/product blocker for Plan 2.2. No embedding vendor/model is selected in this phase; model registration remains provider-neutral.
- Deployment provisioning remains a separate gate before enabling internal service traffic: provision both key rings outside Git and inject a shared Redis-compatible atomic store.
- GitHub Actions and repository APIs are available; no live production Supabase project or deployment runtime is connected.

## Risks and Constraints

- Public availability does not imply AI/commercial/retrieval permission. All eight source rights default to false; source text is unavailable unless active rights and evidence are present.
- The view-owner cannot own base tables, bypass RLS or receive DML. It must receive SELECT only and explicit policies on every base dependency.
- `knowledge_documents` requires its own view-owner RLS policy even where chunk/document joins exist.
- PostgreSQL `BOOL_AND` ignores NULL; future rights aggregation must use `BOOL_AND(COALESCE(flag, FALSE))` and reject empty lineage for source-derived rules.
- Embedding HNSW indexes are dimension/model-specific; activation must fail until a matching partial expression index and operator class exists.
- Local embedding permission and external embedding transmission permission are independent; database writes and retrieval must check the corresponding right.
- No source text or license is preloaded. Phase 2 establishes governance mechanics only; it does not assert any edition is public domain or cleared for use.
- No Python service, provider SDK, external embedding API, public AI route or external LLM transmission is allowed in Phase 2.
- PostgreSQL test bootstrap is fixture-only and must never enter production migrations.
- Phase 1 code is complete, but production internal timing calls remain disabled until deployment provisions the required key rings and shared atomic store.

## Session Context

- GitHub connector supports repository read/write, branches, PRs and Actions logs; no local terminal or deployment runtime is exposed.
- Antigravity subagent invocation is unavailable; execute one GSD plan at a time and do not claim delegation.
- Keep all secrets outside Git. Never claim migrations were applied to the user's real Supabase project; only GitHub CI database evidence is available.
