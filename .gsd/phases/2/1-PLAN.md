---
phase: 2
plan: 1
wave: 1
depends_on: []
autonomous: true
user_setup: []
files_modified:
  - supabase/migrations/20261205085000_ai_knowledge_catalog.sql
  - supabase/schema.sql
  - backend/scripts/db/phase2-test-bootstrap.sql
  - backend/scripts/db/verify-knowledge-catalog.sql
  - .github/workflows/database-integration.yml
must_haves:
  truths:
    - Every source right is BOOLEAN NOT NULL DEFAULT FALSE; unknown rights fail closed.
    - Only service_role can mutate the knowledge catalog; anon/authenticated cannot read source text.
    - ai_view_owner sees only commercially permitted, licensed, date-active, retrievable content and approved chunks.
    - Every knowledge base table enforces ENABLE and FORCE ROW LEVEL SECURITY with an explicit view-owner policy.
    - anon SELECT on public.profiles is revoked.
    - The migration is tested against PostgreSQL 16 in CI.
  artifacts:
    - Additive Supabase migration for sources, editions, documents, chunks, roles, grants and policies.
    - Test-only Supabase-compatible PostgreSQL bootstrap fixture.
    - SQL assertions covering rights, RLS, privileges, lineage and anon profile revocation.
    - GitHub Actions PostgreSQL 16 migration/security workflow.
  key_links:
    - service_role performs ingestion writes; astroworld_table_owner owns base tables; astroworld_ai_view_owner is SELECT-only and subject to forced RLS; astroworld_ai_reader has no base-table access.
    - knowledge_sources -> source_editions -> knowledge_documents -> knowledge_chunks; chunk edition must match parent document edition.
    - Source rights, license evidence and active dates -> row visibility. No approved retrieval view is added in this plan.
---

# Plan 2.1: License-Aware Knowledge Catalog Foundation

<objective>
Create the first additive Phase 2 migration for the source-edition and knowledge-ingestion model. Establish the database role boundary and fail-closed rights-bearing source/document/chunk tables before adding embeddings, rules, editorial approvals or AI persistence.

Public availability is not permission to store, retrieve, embed, quote, commercially use or transmit source text. The current database contains only general user/chart tables and has no edition-level rights or knowledge catalog.

Output: an additive Supabase migration, a PostgreSQL integration fixture, and executable role/RLS/license assertions.
</objective>

<context>
- `.gsd/SPEC.md` §§8.1, 10, 14 and 16 (Phase 2)
- `.gsd/ROADMAP.md`, `.gsd/STATE.md`, `.gsd/phases/1/1-PHASE-SUMMARY.md`
- `supabase/schema.sql` — current core schema and anon profiles grant
- `backend/src/services/supabaseService.ts` — server service-role access model
- `PROJECT_RULES.md` — GSD and empirical verification requirements
</context>

<tasks>
<task type="auto" effort="high">
  <name>Add rights-bearing source and knowledge tables with forced RLS</name>
  <files>
    `supabase/migrations/20261205085000_ai_knowledge_catalog.sql`
    `supabase/schema.sql`
  </files>
  <action>
    Add an additive migration. Do not drop or rewrite profiles, kundli_charts, user_bookmarks, audit_logs or auth triggers.

    Create/reconcile three non-login, non-superuser, NOBYPASSRLS roles using guarded DO blocks: astroworld_table_owner, astroworld_ai_view_owner and astroworld_ai_reader. Fail closed if an existing role has incompatible LOGIN/SUPERUSER/BYPASSRLS attributes. Do not change Supabase predefined role attributes. ai_reader receives no base-table grants and is not exposed through views yet.

    Create four public tables:
    1. knowledge_sources: UUID PK, unique lowercase slug, non-empty title and tradition, optional Sanskrit title and author/sage, timestamps.
    2. source_editions: UUID PK, source FK, edition/publication/ISBN metadata, license_status closed to PUBLIC_DOMAIN_VERIFIED/LICENSED/RESTRICTED/REVOKED, license_evidence_ref, restrictions_notes, territory_scope, effective_from, expires_at, next_review_at, and eight independent rights flags: allow_storage, allow_extraction_transform, allow_local_embedding, allow_external_embedding_transmission, allow_retrieval, allow_external_llm_transmission, allow_verbatim_quote, allow_commercial_use. Every flag is BOOLEAN NOT NULL DEFAULT FALSE. Add date-order and evidence-reference checks. Never infer one right from another.
    3. knowledge_documents: UUID PK, edition FK, document key, SHA-256 checksum, ingestion_status DRAFT/PENDING/INGESTED/REJECTED, timestamps, unique document identity per edition and UNIQUE(id, edition_id) for child lineage checks.
    4. knowledge_chunks: UUID PK, document_id + edition_id, chapter, verse_ref, page_number, bounded non-empty chunk_text, positive token_count, SHA-256 content hash, approval_status DRAFT/APPROVED/ARCHIVED, created_at. Add composite FK (document_id, edition_id) -> knowledge_documents(id, edition_id).

    Do not add a vector column, seed source text, assume an edition is cleared, or create approved views in this plan.

    Assign ownership to astroworld_table_owner. Enable AND FORCE RLS on all four knowledge tables. Grant service_role required ingestion/editorial write privileges. Revoke PUBLIC/anon/authenticated/ai_reader access to base tables. Grant astroworld_ai_view_owner SELECT only; no DML, ownership or user/auth-table access.

    Add explicit SELECT policies TO astroworld_ai_view_owner on every knowledge table. source_editions requires allow_commercial_use TRUE, license status LICENSED/PUBLIC_DOMAIN_VERIFIED, non-empty license_evidence_ref and active half-open [effective_from, expires_at) dates (NULL endpoints unbounded). knowledge_sources is visible only if at least one edition satisfies that predicate. knowledge_documents additionally requires allow_retrieval TRUE on the matching edition. knowledge_chunks additionally requires approval_status APPROVED, matching document/edition lineage and allow_retrieval TRUE on that same edition. Use COALESCE(flag, FALSE) in predicates even though flags are NOT NULL.

    Add indexes for source/tradition, edition rights/license/date, document checksum/edition, chunk edition/approval, chapter/verse and GIN full-text search over chunk_text. Do not create HNSW until Plan 2.2 establishes embedding model/dimension semantics.

    Revoke anon SELECT on public.profiles in this migration and in the consolidated supabase/schema.sql baseline. Keep existing authenticated/service_role behavior. Avoid SECURITY DEFINER, catch-all authenticated policies, permissive defaults or grants to ai_reader.
  </action>
  <verify>
    Apply current supabase/schema.sql and the migration to a clean PostgreSQL 16 database with ON_ERROR_STOP enabled. Assert all four tables have ENABLE + FORCE RLS, explicit view-owner policies, eight NOT NULL DEFAULT FALSE rights flags, correct table ownership/grants, matching edition lineage, and anon has no SELECT on profiles.
  </verify>
  <done>
    Rights defaults deny; only service_role can mutate; the view owner can select only commercially valid and retrievable source/document content and approved chunks; ai_reader cannot query base tables; existing application schema remains intact.
  </done>
</task>

<task type="auto" effort="high">
  <name>Add a test-only Supabase PostgreSQL fixture and security assertions</name>
  <files>
    `backend/scripts/db/phase2-test-bootstrap.sql`
    `backend/scripts/db/verify-knowledge-catalog.sql`
  </files>
  <action>
    Create fixture-only anon, authenticated and BYPASSRLS service_role roles if absent; a minimal auth.users table with id, email and raw_user_meta_data; and auth.uid() based on the JWT subject setting. This bootstrap must never run in production.

    Verification SQL must raise on failure and cover: eight false defaults and NOT NULL constraints; independent rights; NULL rejection; restricted/revoked/expired editions invisible to view_owner; valid commercial editions visible; documents without retrieval permission invisible; DRAFT chunks invisible and APPROVED chunks visible only when document/edition lineage matches; invalid composite lineage rejected; view_owner/table_owner are NOLOGIN/NOSUPERUSER/NOBYPASSRLS; view_owner SELECT-only; ai_reader/authenticated have no knowledge base privileges; service_role retains writes; all knowledge tables have RLS + FORCE RLS; anon profile SELECT revoked; existing core tables and baseline triggers remain present.

    Use harmless synthetic fixtures only. Do not include real classical text, birth data or secrets in tests or artifacts.
  </action>
  <verify>Run bootstrap, supabase/schema.sql, the new migration and verify-knowledge-catalog.sql using PostgreSQL 16.</verify>
  <done>PostgreSQL assertions fail on privilege, RLS, owner, rights-default, NULL, expiry, approval or lineage regressions.</done>
</task>

<task type="auto" effort="medium">
  <name>Add PostgreSQL migration verification to GitHub Actions</name>
  <files>
    `.github/workflows/database-integration.yml`
  </files>
  <action>
    Add a dedicated workflow with a PostgreSQL 16 service container and health check. Trigger on pull requests and pushes to main when supabase/**, backend/scripts/db/** or this workflow changes. Use a clean ephemeral database. Install/use the matching PostgreSQL 16 client, apply the test bootstrap, existing schema.sql and timestamped migrations in lexicographic order with ON_ERROR_STOP=1, then run assertions. No production Supabase credentials, project connection, persisted test DB or source text artifacts. Emit migration names and concise assertion results; failures must make the workflow red.
  </action>
  <verify>Confirm the workflow runs for the migration PR on a fresh PostgreSQL 16 instance and passes all assertions.</verify>
  <done>Schema PRs receive reproducible database verification independent of TypeScript CI, with no production credentials required.</done>
</task>
</tasks>

<verification>
- [ ] Migration is additive and applies after the existing Supabase baseline.
- [ ] All eight rights are NOT NULL DEFAULT FALSE and enforced independently.
- [ ] View-owner is non-login, non-superuser, NOBYPASSRLS and SELECT-only.
- [ ] Every knowledge table uses ENABLE + FORCE RLS with explicit view-owner policy.
- [ ] Source/document/chunk edition lineage is constrained.
- [ ] No anon/authenticated/ai_reader access to knowledge base tables.
- [ ] anon SELECT on profiles is revoked.
- [ ] PostgreSQL 16 integration workflow passes from a clean database.
- [ ] No source text, external embedding call, Python service or AI route is added.
</verification>

<success_criteria>
- [ ] Three tasks verified with GitHub Actions database logs.
- [ ] One task per commit and pull request into protected main.
- [ ] Unknown/missing rights remain denied at the database boundary.
</success_criteria>