---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration  
**Phase:** 2 - Database, Licensing & Editorial Governance  
**Status:** planning  
**Plan:** 2.3 - Immutable astrology rule versions, source lineage and evidence citations

## Last Action

- Phase 1 complete: all six plans merged via PRs #4, #6, #8, #10, #12 and #14; summary at `.gsd/phases/1/1-PHASE-SUMMARY.md`.
- Completed Plan 2.1 via PR #16: source/edition/document/chunk catalog, eight independently default-denied rights, forced RLS, view-owner-only SELECT, chunk/document edition lineage and anon profile read revocation. PostgreSQL 16, standard CI and production certification passed.
- Completed Plan 2.2 via PR #18 (merge commit `bc4d583bb152e1c8b275725394d0fa2caeed67c7`): pgvector extension, provider-neutral embedding model registry, server-managed reviewer grants, two-person approval events, model-specific HNSW activation validation, vector dimension enforcement, provider-specific rights and immediate RLS visibility revocation.
- Plan 2.2 PostgreSQL/pgvector workflow run `47500996686` passed both migrations and all three SQL assertion sets; standard CI `47500996683` and production certification `47500996675` passed.
- Main remains protected; all changes merged through PRs.
- Current database has knowledge catalog and embedding governance; immutable rule versions, registry snapshots, source lineage, evidence citations and approved retrieval views are next.

## Next Steps

1. Complete Plan 2.3: versioned fact/template/contradiction registries, immutable astrology rule versions, bounded AST/template validation, source lineage, independent astrology_editor approval and evidence citations.
2. Complete Plan 2.4: harden view-owner/reader roles and create security-barrier approved views with fail-closed multi-source rights aggregation and immediate revocation.
3. Complete Plan 2.5: AI conversations/messages, user preferences/consent, memory and audit records.
4. Verify all Phase 2 database acceptance against PostgreSQL 16/pgvector before beginning Python implementation.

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
| Rule governance | Immutable v1.0 fact/template/contradiction registry pins, restricted AST/template grammar, SOURCE_DERIVED lineage and independent astrology_editor approval | 2026-12-05 | Phases 2-3 |
| Originality provenance | ORIGINAL_SYNTHESIS requires content-hash-bound creator attestation plus independent astrology_editor approval; unknown provenance fails closed | 2026-12-05 | Phase 2 |
| AI reader | Separate NOBYPASSRLS reader role may query approved `ai_readonly.v_approved_*` views only; zero base-table grants | 2026-12-05 | Phase 2-3 |

## Blockers

- No methodology/product blocker for Plan 2.3.
- Deployment provisioning remains a separate gate before enabling internal service traffic: provision both key rings outside Git and inject a shared Redis-compatible atomic store.
- GitHub Actions and repository APIs are available; no live production Supabase project or deployment runtime is connected.

## Risks and Constraints

- Public availability does not imply AI/commercial/retrieval permission. All eight source rights default to false; source text is unavailable unless active rights and evidence are present.
- Every SOURCE_DERIVED rule needs >=1 edition in immutable lineage. Any linked source without storage/extraction/retrieval/commercial rights, valid license/evidence or active dates blocks approval or active-view eligibility.
- Rights conjunctions must use non-empty lineage and `BOOL_AND(COALESCE(flag,FALSE))`; NULL or an empty set is never permission.
- ORIGINAL_SYNTHESIS with unknown source origin is not a bypass: attestation is bound to content hash and independently approved.
- Rule conditions are restricted ASTs; all templates are plain text with exact registered placeholders. No eval, SQL, Jinja or arbitrary JSONPath.
- Citation quote excerpts are withheld unless the source edition separately grants allow_verbatim_quote.
- No source text or license is preloaded. No public AI route, Python service, provider SDK or external LLM/embedding network calls are allowed in Phase 2.
- Phase 1 code is complete, but production internal timing calls remain disabled until deployment provisions the required key rings and shared atomic store.

## Session Context

- GitHub connector supports repository read/write, branches, PRs and Actions logs; no local terminal or deployment runtime is exposed.
- Antigravity subagent invocation is unavailable; execute one GSD plan at a time and do not claim delegation.
- Keep all secrets outside Git. Never claim migrations were applied to the user's real Supabase project; only GitHub CI database evidence is available.
