---
phase: 2
plan: 4
wave: 4
depends_on: ["01", "02", "03"]
autonomous: true
user_setup: []
files_modified:
  - supabase/migrations/20261205120000_ai_readonly_views.sql
  - backend/scripts/db/verify-approved-read-views.sql
  - backend/scripts/db/verify-rule-governance.sql
  - .github/workflows/database-integration.yml
must_haves:
  truths:
    - astroworld_ai_view_owner is NOLOGIN/NOSUPERUSER/NOBYPASSRLS, owns only ai_readonly schema/views, and has no base-table ownership or DML.
    - astroworld_ai_reader is LOGIN/NOSUPERUSER/NOBYPASSRLS/NOINHERIT with no role memberships and zero base-table, auth, sequence, audit, queue or privileged-function access.
    - Reader has USAGE on ai_readonly and SELECT only on exactly eight security_barrier views owned by astroworld_ai_view_owner.
    - Every view is backed by least-privilege base-table SELECT grants and explicit FORCE-RLS policies.
    - SOURCE_DERIVED rules require non-empty lineage and fail-closed BOOL_AND(COALESCE(..., FALSE)) across all linked active, valid editions.
    - ORIGINAL_SYNTHESIS without lineage is visible only with a content-hash-bound attestation and independent editor approval.
    - Citation excerpts are NULL unless allow_verbatim_quote; external-LLM permission remains a separate right.
    - rights_epoch increments on rights/license/evidence/date changes; loss of embedding permission queues a service-only physical purge while views hide vectors immediately.
  artifacts:
    - Additive migration for ai_readonly schema, eight security-barrier views, reader role and exact view-only grants.
    - Monotonic source-edition rights_epoch and service-only embedding_revocation_jobs queue.
    - PostgreSQL assertions for role separation, exact grants, security_barrier/ownership, rights filtering, quote masking, epoch, immediate revocation and physical purge.
  key_links:
    - astroworld_ai_reader -> eight ai_readonly views -> astroworld_ai_view_owner -> minimal base SELECT under forced RLS.
    - astrology_rules.active_version_id -> approved immutable rule version -> pinned registries and non-empty source lineage -> BOOL_AND rights.
    - source-edition rights changes -> rights_epoch and revocation queue -> immediate query filtering plus service-only asynchronous vector purge.
---

# Plan 2.4: Approved Read Views, AI Reader Isolation & Rights Revocation

<objective>
Complete the database read boundary in SPEC section 8.1. The future Python AI service connects as a dedicated login role that can read exactly eight approved security-barrier views and nothing else. The views execute under a non-login view-owner subject to forced RLS on every base dependency.

Add the missing rights epoch and embedding purge queue so license or embedding-right changes are visible to subsequent queries immediately and physical vectors can be removed by a separate service-role worker. Do not add Python, a database password, an external provider or a public AI endpoint.
</objective>

<context>
- .gsd/SPEC.md sections 8.1, 8.5, 10, 13.2 and 14
- .gsd/ROADMAP.md and .gsd/STATE.md
- Migrations 20261205085000_ai_knowledge_catalog.sql, 20261205100000_embedding_model_governance.sql and 20261205110000_astrology_rule_governance.sql
- Database verifiers: verify-knowledge-catalog.sql, verify-embedding-models.sql and verify-rule-governance.sql
- .github/workflows/database-integration.yml
</context>

<tasks>
<task type="auto" effort="high">
  <name>Create eight approved security-barrier views and lock down the AI reader role</name>
  <files>supabase/migrations/20261205120000_ai_readonly_views.sql</files>
  <action>
Create schema ai_readonly owned by astroworld_ai_view_owner. Revoke schema privileges from PUBLIC/anon/authenticated/service_role and grant USAGE only to astroworld_ai_reader after view creation. Grant CREATE on this schema only to the view-owner.

Verify/reconcile roles: astroworld_table_owner remains NOLOGIN/NOSUPERUSER/NOBYPASSRLS; astroworld_ai_view_owner remains NOLOGIN/NOSUPERUSER/NOBYPASSRLS and owns no base tables; astroworld_ai_reader becomes LOGIN/NOSUPERUSER/NOBYPASSRLS/NOINHERIT with no role memberships. Reject incompatible memberships. Do not create or store a password in Git; the database credential is provisioned out-of-band through the deployment secret manager.

Ensure view-owner has SELECT only on these ten base dependencies: knowledge_sources, source_editions, knowledge_documents, knowledge_chunks, embedding_models, knowledge_chunk_embeddings, astrology_rules, astrology_rule_versions, rule_version_source_lineage and evidence_citations. Preserve or add explicit forced-RLS policies on every dependency, including knowledge_documents. No auth/user/audit/approval-event tables; zero DML and no base ownership.

Create exactly eight views using CREATE VIEW ... WITH (security_barrier = true), explicit column lists and no SELECT *; set each owner to astroworld_ai_view_owner:
1. v_approved_knowledge_sources: sources with at least one active, evidenced, licensed edition and commercial-use right; safe source identity/tradition fields only.
2. v_approved_source_editions: active LICENSED/PUBLIC_DOMAIN_VERIFIED editions with non-empty evidence and commercial-use right; project only independent retrieval/embedding/external-LLM/quote rights needed downstream; omit restrictions/editorial notes and territory review internals.
3. v_approved_knowledge_chunks: exact chunk/document/edition join; require APPROVED chunk, active valid license/evidence/date, storage, retrieval and commercial rights; project allow_external_llm_transmission separately.
4. v_approved_embedding_models: APPROVED + active models only; project provider/model/version/dimension/metric/external-provider metadata, not creator/reviewer/internal approval details.
5. v_approved_chunk_embeddings: join embeddings -> approved active model -> APPROVED chunk -> exact document/edition -> active commercial/retrievable edition; enforce storage/extraction and provider-specific local or external embedding right. No nonexistent embedding approval_status column.
6. v_approved_rules: active rules whose active_version_id resolves to the same rule's APPROVED version and whose registry pins remain approved.
7. v_approved_rule_versions: join r.active_version_id = rv.id and r.id = rv.rule_id; require active rule, APPROVED version and approved registry pins. SOURCE_DERIVED requires non-empty lineage and all editions present/active/date/license/evidence valid. Use fail-closed BOOL_AND(COALESCE(...,FALSE)) for storage, extraction, retrieval and commercial rights. Project allow_external_llm_transmission as a conjunction across every linked edition. ORIGINAL_SYNTHESIS may use zero lineage only with hash-bound creator attestation and independent editor approval; unknown source origin never defaults to original.
8. v_approved_evidence_citations: exact active approved rule and lineage edition; require active commercial/retrieval rights and valid license/evidence/date; expose quote_excerpt only when allow_verbatim_quote, else NULL.

Every view must have explicit columns. Do not expose editor-event history, author account IDs, private auth/user data, revocation queue internals or editorial notes. No query RPC is created.

Reader role: revoke direct privileges from astroworld_ai_reader on public/auth tables, sequences and functions; remove role memberships; grant only USAGE on ai_readonly and SELECT on the eight named views. No CREATE, DML, view-owner membership, service_role membership, auth/user access or callable SECURITY DEFINER query RPC. Ensure get_rule_version_lineage_rights is not executable by the reader. Do not grant the Supabase service-role key to Python.
  </action>
  <verify>
PostgreSQL checks reader role attributes/memberships and exactly eight SELECT grants; view names, owners and reloptions include security_barrier=true; view-owner has SELECT-only on ten dependencies; every dependency has ENABLE + FORCE RLS and explicit policies; reader has no base/user/auth/audit/function/sequence access; views return only approved active rows meeting current license/date/rights filters.
  </verify>
  <done>
A future Python client can query exactly eight security-barrier approved views as astroworld_ai_reader. Views execute under a non-login view-owner constrained by explicit forced RLS and minimal grants.
  </done>
</task>

<task type="auto" effort="high">
  <name>Add monotonic rights epochs and a service-only physical embedding purge queue</name>
  <files>supabase/migrations/20261205120000_ai_readonly_views.sql</files>
  <action>
Add source_editions.rights_epoch BIGINT NOT NULL DEFAULT 1 CHECK (rights_epoch >= 1). A BEFORE UPDATE trigger prevents caller-controlled epoch changes and increments exactly once if any of the eight rights flags, license_status, license_evidence_ref, effective_from, expires_at or territory_scope changes. Unrelated label/notes updates do not increment it.

Create embedding_revocation_jobs with UUID, edition_id FK, rights_epoch, purge_local, purge_external, queued_at, claimed_at, processed_at, attempts and last_error_code. Enable + FORCE RLS; owner astroworld_table_owner; no grants/policies for anon/authenticated/view-owner/ai_reader. Grant service_role the minimum SELECT/INSERT/UPDATE needed for an idempotent retryable worker. Use a unique edition_id/rights_epoch key.

An AFTER UPDATE trigger enqueues a job when storage/extraction/retrieval/commercial permission is removed; local or external embedding permission is removed; evidence/license/date becomes invalid; or license_status becomes RESTRICTED/REVOKED. Set provider purge flags based on the lost right and broader invalidation.

Approved vector views hide affected rows on the next query immediately, before the worker runs. A future service-role worker can join embeddings -> chunks -> documents -> source edition, delete only vectors covered by the queued provider flags or broader invalidation, then mark the job processed. Failed work remains retryable. Do not expose the queue through ai_readonly and do not add pg_cron or an application worker in this plan.
  </action>
  <verify>
Assert rights_epoch begins at 1, increments exactly once on rights/license/evidence/date/territory changes and not on unrelated metadata. Revoke local/external rights independently; verify next-query view exclusion, correct service-only queue entry and physical deletion by a simulated service_role worker of only affected provider vectors. Reader/view-owner cannot query or mutate queue rows.
  </verify>
  <done>
Each source-edition rights transition has a monotonic rights_epoch and durable service-only purge job. Query-time revocation is immediate; physical vector cleanup is retryable and cannot be initiated by the AI reader.
  </done>
</task>

<task type="auto" effort="high">
  <name>Verify read allowlist, rights aggregation and immediate revocation in PostgreSQL</name>
  <files>
    backend/scripts/db/verify-approved-read-views.sql
    backend/scripts/db/verify-rule-governance.sql
    .github/workflows/database-integration.yml
  </files>
  <action>
Add a final verifier after the current knowledge, embedding and rule-governance fixtures. The current rule-governance verifier retires FACT_SELECTOR v1.0 at its end; move only that retirement assertion to the end of this new verifier so positive rule-view tests run first and registry retirement remains covered afterward.

Use harmless synthetic fixtures. Verify SET ROLE astroworld_ai_reader can SELECT all eight views but cannot SELECT base knowledge/rule/embedding/user/auth/audit/approval tables, sequences or privileged functions; cannot write/create objects; and has no memberships. Verify view-owner is SELECT-only and cannot access auth/user/audit/approval-event data.

Assert every view security_barrier and owner. Verify approved source/chunk/model/vector/rule/citation row sets, exact active-version pointer, multi-edition SOURCE_DERIVED rights, independently attested ORIGINAL_SYNTHESIS, citation lineage and quote masking.

Revoke a linked edition's retrieval/commercial/license/evidence right and prove the multi-source rule disappears on the immediate next query. Revoke local and external embedding rights independently and prove corresponding vectors disappear immediately. Revoke allow_verbatim_quote and prove quote_excerpt becomes NULL. Retire a pinned registry and prove its active rules/versions disappear immediately.

Exercise rights_epoch and purge queue end-to-end: edition rights mutation increments epoch once and enqueues provider-specific job; reader/view-owner cannot see the queue; service_role processes it and physically purges only affected vectors. Assert no vector has an approval_status column.

Update the workflow to run the new verifier after verify-rule-governance.sql, using a clean pgvector/pg16 database. Apply baseline -> ordered migrations -> catalog verifier -> embedding verifier -> rule verifier -> approved-view/revocation verifier with ON_ERROR_STOP. Do not upload fixture data or source text as Actions artifacts.
  </action>
  <verify>
The clean PostgreSQL 16/pgvector Actions job proves exact reader grants, view-owner/barriers, all rights filters, role isolation, rights epochs, immediate revocation and provider-scoped physical purge.
  </verify>
  <done>
CI proves the future AI database capability is exactly eight approved security-barrier views, no user/base/secret data is exposed, and rights revocation is immediate at query time with separately verified physical vector purge.
  </done>
</task>
</tasks>

<verification>
- [ ] Reader LOGIN/NOSUPERUSER/NOBYPASSRLS/NOINHERIT; no memberships; SELECT on exactly eight security-barrier views.
- [ ] View-owner NOLOGIN/NOSUPERUSER/NOBYPASSRLS, not a base-table owner, SELECT-only on ten dependencies.
- [ ] All eight views are owned by view-owner and use security_barrier=true.
- [ ] Reader has no direct base/user/auth/audit/approval/sequence/privileged-function access.
- [ ] Rule views use the exact active_version_id and non-empty fail-closed SOURCE_DERIVED rights.
- [ ] ORIGINAL_SYNTHESIS uses only independently approved hash-bound no-lineage path.
- [ ] Citation quote masking and external-LLM rights remain independent.
- [ ] rights_epoch increments on rights/license/evidence/date changes only.
- [ ] Revocation queue is service-role-only, retryable/provider-scoped; view exclusion happens before purge.
- [ ] PostgreSQL 16/pgvector, standard CI and production certification pass.
</verification>

<success_criteria>
- [ ] All tasks are implemented and empirically verified.
- [ ] No Python service, external provider, user persistence or public AI route is added.
- [ ] No production password/key is committed.
- [ ] One task per commit; merge only through protected-main PR.
</success_criteria>
