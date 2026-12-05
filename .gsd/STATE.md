---
updated: 2026-12-05
---

# Project State

## Current Position

**Milestone:** AstroWorld AI Integration  
**Phase:** 2 - Database, Licensing & Editorial Governance  
**Status:** planning  
**Plan:** 2.4 - Approved read views, AI reader isolation and rights revocation

## Last Action

- Phase 1 complete: all six plans merged via PRs #4, #6, #8, #10, #12 and #14; summary at `.gsd/phases/1/1-PHASE-SUMMARY.md`.
- Plan 2.1 completed via PR #16: knowledge catalog, eight independently default-denied rights, forced RLS, edition lineage and anonymous profile-read revocation. PostgreSQL 16, standard CI and production certification passed.
- Plan 2.2 completed via PR #18 (merge commit `bc4d583bb152e1c8b275725394d0fa2caeed67c7`): pgvector, provider-neutral embedding model registry, independent approval, model-specific HNSW activation, vector dimensions and provider-specific rights.
- Plan 2.3 completed via PR #20 (merge commit `a4f799203d650045279c478025170df884796f59`): immutable v1.0 registries, bounded AST/template validation, source lineage/citations, hash-bound ORIGINAL_SYNTHESIS, two-person editor approval, active-version integrity and fail-closed lineage aggregation.
- Plan 2.3 Actions: PostgreSQL/pgvector `47503370359`, standard CI `47503370348`, production certification `47503370366` all passed.
- Main remains protected; all changes merged through PRs.
- Current database contains knowledge catalog, vector/model governance and immutable rule/source/citation governance. No ai_readonly schema/views or AI login connection has yet been exposed.

## Next Steps

1. Complete Plan 2.4: eight security-barrier views; LOGIN/NOBYPASSRLS/NOINHERIT reader with exact view-only grants; rights_epoch; service-only embedding purge queue; prove immediate view revocation and physical purge.
2. Complete Plan 2.5: AI conversations/messages, consent/preferences, user memories and security/research audit tables.
3. Verify Phase 2 PostgreSQL 16/pgvector acceptance before beginning Python implementation.

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| AI calculation authority | Express + `@astroworld/shared`; Astronomy Engine + Lahiri baseline | 2026-12-05 | All phases |
| External LLM | Provider-neutral; external transmission disabled until residency, ZDR/non-training, DPA/security and per-user consent gates pass | 2026-12-05 | Phases 3-4 |
| Production coordination | Shared managed Redis-compatible atomic state required for HMAC replay, one-time capabilities, idempotency, quotas and cache consistency | 2026-12-05 | Phases 1, 3-4 |
| Interpretive system | Explicit `PARASHARI` / `JAIMINI` / `SHARED_CLASSICAL`; no implicit cross-system convergence | 2026-12-05 | Phases 2-3 |
| Swiss Ephemeris | Disabled for AI production pending independent precision/convergence evidence and licensing approval | 2026-12-05 | Release gate |
| Source rights | Eight independent rights, each NOT NULL DEFAULT FALSE; source-derived rules require non-empty lineage and fail-closed conjunction | 2026-12-05 | Phase 2 |
| Embedding model governance | Provider-neutral dimensions/metrics; independent ai_governance_admin/platform_admin approval; model-specific HNSW required before activation | 2026-12-05 | Phases 2-3 |
| Rule governance | Immutable registry pins, restricted AST/templates, source lineage and independent astrology_editor approval | 2026-12-05 | Phases 2-3 |
| Originality provenance | ORIGINAL_SYNTHESIS without identifiable source lineage requires content-hash-bound creator attestation and independent editor review | 2026-12-05 | Phase 2 |
| AI reader | LOGIN astroworld_ai_reader may SELECT only eight security_barrier ai_readonly views; separate non-login view-owner | 2026-12-05 | Phase 2-3 |
| Rights revocation | rights_epoch increments on rights/license/evidence/date changes; views hide material immediately; retryable service-only worker purges affected vectors | 2026-12-05 | Phase 2 and cache integration |

## Blockers

- No methodology/product blocker for Plan 2.4.
- AI reader credential is an operational secret and must be provisioned/rotated out-of-band through the deployment secret manager/database console.
- Production still requires separate internal HMAC/capability key rings and a shared Redis-compatible atomic replay store.
- No live production Supabase project, secret manager or deployment runtime is connected; only PostgreSQL 16/pgvector GitHub Actions can be verified.

## Risks and Constraints

- Public availability is not a rights grant. All source rights are independent and default false.
- SOURCE_DERIVED rules require at least one identified edition; every linked edition must pass active license/evidence/date and required-right checks.
- Rights aggregation uses non-empty lineage and BOOL_AND(COALESCE(flag,FALSE)); empty lineage never means permission.
- ORIGINAL_SYNTHESIS is not a provenance bypass; its no-lineage path requires bound attestation and independent approval.
- Table owner, view-owner and reader remain strictly separate; reader has no memberships, base-table access or privileged query-function access.
- security_barrier is additional defense-in-depth, not a replacement for RLS/grants.
- Rights revocation hides through views immediately; physical vector purge is asynchronous and service-role-only.
- No source corpus, Python service, public AI route, provider SDK, external model call or user AI persistence is allowed in Plan 2.4.
- Phase 1 production timing calls remain disabled until key rings and shared atomic state are provisioned.

## Session Context

- GitHub connector supports repository read/write, protected-branch PRs and Actions logs; no local terminal or deployment runtime is exposed.
- Antigravity subagent invocation is unavailable; no delegation is claimed.
- Keep credentials outside Git. Do not claim live Supabase application; report only actual CI evidence.
