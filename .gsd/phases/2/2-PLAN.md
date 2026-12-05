---
phase: 2
plan: 2
wave: 2
depends_on: ["01"]
autonomous: true
user_setup: []
files_modified:
  - supabase/migrations/20261205100000_embedding_model_governance.sql
  - backend/scripts/db/verify-embedding-models.sql
  - backend/scripts/db/verify-knowledge-catalog.sql
  - .github/workflows/database-integration.yml
must_haves:
  truths:
    - Embedding model registrations are provider-neutral and dimension/metric explicit; no concrete external provider or model is preselected.
    - A model can be approved only by a server-managed ai_governance_admin or platform_admin other than its creator.
    - A model cannot become active until a model-specific partial HNSW index matches its declared dimensions, distance metric and model ID.
    - A stored vector matches the model dimensions and is written only for an approved active model, approved chunk and source edition with the appropriate local/external embedding right.
    - Query-time RLS immediately hides vectors when license, retrieval, commercial-use, storage/transform, or provider-specific embedding rights are revoked.
    - No reader role can access embedding base tables before the approved views are introduced in Plan 2.4.
  artifacts:
    - pgvector extension, embedding_models, editorial_role_grants, embedding_model_approval_events and knowledge_chunk_embeddings tables.
    - Database triggers enforce model approval, reviewer independence, append-only approval history, vector dimensions, source-right checks and HNSW-index activation.
    - PostgreSQL tests cover unauthorized/self approval, missing/mismatched HNSW indexes, dimensions, local/external rights, RLS filtering and revocation.
  key_links:
    - server-managed editorial_role_grants -> embedding_model_approval_events reviewer verification -> embedding_models status transition.
    - embedding_models dimensions/distance metric/model ID -> per-model expression + partial HNSW index -> active-model retrieval contract.
    - knowledge_chunk_embeddings -> approved model + approved chunk -> knowledge_documents/source_editions -> provider-specific rights and current valid license.
---

# Plan 2.2: Embedding Model Governance & Vector Storage

<objective>
Add the provider-neutral embedding model registry, two-person approval lifecycle and pgvector-backed chunk embeddings. The database must not assume a specific vendor, transmit any text to an external provider, or expose vectors to the AI reader until Phase 2.4 approved views exist.

The vector column is model-dimension agnostic, but ANN indexes cannot safely combine different dimensions or distance operator classes. Each active model therefore has a dedicated partial HNSW index with a dimension-cast expression and matching model-ID predicate; activation fails unless that exact index is registered and verified.

Output: a second additive migration plus PostgreSQL 16/pgvector integration assertions.
</objective>

<context>
- `.gsd/SPEC.md` §§8.1, 8.5, 10, 13.3 and 16
- `.gsd/ROADMAP.md`, `.gsd/STATE.md`, `.gsd/phases/1/1-PHASE-SUMMARY.md`
- `supabase/migrations/20261205085000_ai_knowledge_catalog.sql` — existing ownership/RLS/source-right foundation
- `backend/scripts/db/phase2-test-bootstrap.sql` and `verify-knowledge-catalog.sql`
- `.github/workflows/database-integration.yml` — PostgreSQL 16 integration job
- pgvector official README: variable-dimension vector columns and per-model partial expression HNSW indexes
</context>

<tasks>

<task type="auto" effort="high">
  <name>Add provider-neutral embedding model registration and independent approval governance</name>
  <files>
    `supabase/migrations/20261205100000_embedding_model_governance.sql`
  </files>
  <action>
    Add `CREATE EXTENSION IF NOT EXISTS vector` in this additive migration. The database CI image must provide pgvector for PostgreSQL 16; do not add a hosted/external vector service.

    Create `editorial_role_grants` with `user_id` FK to `auth.users`, a closed role enum (`astrology_editor`, `ai_governance_admin`, `platform_admin`), `granted_by` and `created_at`. The table is writable only by service_role/DB admin; never map roles from client payloads. This plan uses the governance roles for embedding approval; astrology rule approvals remain Plan 2.3.

    Create `embedding_models`: UUID id; provider; model_name; model_version; dimensions INT (1..2000); distance_metric (`COSINE`, `L2`, `INNER_PRODUCT`); is_external_provider BOOL; approval_status (`DRAFT`, `APPROVED`, `DEPRECATED`); is_active BOOL default false; created_by FK; approved_by FK nullable; approved_at nullable; hnsw_index_name nullable; timestamps. Enforce unique provider/model/version, non-empty identifiers, `is_active => APPROVED`, and `APPROVED => approved_by IS NOT NULL AND approved_by <> created_by AND approved_at IS NOT NULL`. DRAFT rows are inactive and have no approval metadata. Model identity/dimensions/metric/provider are immutable after registration; retirement is a status transition, not deletion.

    Create `embedding_model_approval_events` with target model, from/to status, event type (`APPROVED`, `ACTIVATED`, `DEACTIVATED`, `DEPRECATED`), reviewer_id, non-empty rationale and timestamp. A BEFORE INSERT trigger must verify the reviewer has a server-managed `ai_governance_admin` or `platform_admin` grant and is not the model creator. Approval history is append-only (reject UPDATE/DELETE).

    A model transition trigger must require a matching approval event inserted in the same transaction. Approval sets `approved_by` and `approved_at`; activation requires an approved status and a valid model-specific HNSW index; deactivation/deprecation requires its matching event. A service_role direct status/activation update without an approval event must fail.

    Assign base-table ownership to `astroworld_table_owner`; enable and FORCE RLS. Grant service_role only the controlled writes it needs. Grant `astroworld_ai_view_owner` SELECT on `embedding_models` only; its RLS policy exposes APPROVED + active models. Do not grant any embedding table or view to `astroworld_ai_reader` in this plan.
  </action>
  <verify>
    In PostgreSQL 16/pgvector, assert DRAFT defaults, model dimensions/metric constraints, role-grant scoping, approval by a non-creator with an authorized role, rejection of self-approval and non-admin approval, append-only event history, and rejection of model status transitions without an event.
  </verify>
  <done>
    Models remain DRAFT/inactive by default; only an independently authorized ai_governance_admin/platform_admin can approve or retire a model; all transitions are auditable and database-enforced; no provider is preselected and no reader has base-table access.
  </done>
</task>

<task type="auto" effort="high">
  <name>Add dimension-checked vector storage, provider-right enforcement and per-model HNSW activation</name>
  <files>
    `supabase/migrations/20261205100000_embedding_model_governance.sql`
  </files>
  <action>
    Create `knowledge_chunk_embeddings` with `(chunk_id, embedding_model_id)` primary key, `embedding vector NOT NULL`, and `created_at`; no row-level `approval_status` column. Add FKs to `knowledge_chunks` and `embedding_models`.

    Use an untyped pgvector `vector` column so different model dimensions can coexist. A BEFORE INSERT/UPDATE trigger must verify `vector_dims(NEW.embedding) = embedding_models.dimensions` and reject writes unless the model is APPROVED + active, the chunk is APPROVED, and the parent document/edition is valid, commercially usable, retrievable, evidence-backed and within its active date interval. Also require `allow_storage` and `allow_extraction_transform`; for local models require `allow_local_embedding`, and for external models require `allow_external_embedding_transmission`. Never treat either embedding right as implying the other.

    Add `hnsw_index_name` to the model activation contract. An activation trigger must look up this index on `knowledge_chunk_embeddings` and verify: access method is HNSW; its expression casts the vector to exactly the registered dimensions; its operator class matches COSINE/L2/INNER_PRODUCT; and its partial predicate restricts rows to that exact `embedding_model_id`. Fail activation when index is missing, wrong-dimension, wrong-metric or not model-specific. Index creation itself is a controlled DBA/operations step and must use `CREATE INDEX CONCURRENTLY` outside a transaction in real deployments.

    Document the exact per-model index template in the migration comments and runbook/test fixture, for example: `CREATE INDEX CONCURRENTLY model-specific-name ON public.knowledge_chunk_embeddings USING hnsw ((embedding::vector(1536)) vector_cosine_ops) WHERE embedding_model_id = '<model-uuid>'::uuid;`. The dimensions and opclass are supplied from the registered model row; never hard-code 1536 as a universal model size. The HNSW partial-index approach follows pgvector's documented variable-dimension pattern.

    Enable and FORCE RLS on `knowledge_chunk_embeddings`. Grant service_role SELECT/INSERT/UPDATE/DELETE; grant view-owner SELECT only. Add an explicit view-owner SELECT policy joining the model, approved chunk, document and edition; require APPROVED + active model, approved chunk, commercial/retrieval rights, valid license/evidence/date, and provider-specific `allow_local_embedding` or `allow_external_embedding_transmission`. No `knowledge_chunk_embeddings.approval_status` is permitted.

    Do not create an `ai_readonly` view or grant access to ai_reader here; Plan 2.4 creates the security-barrier views. The database trigger is defense-in-depth on persistence; Phase 3 must check external embedding rights before making a network call as well.
  </action>
  <verify>
    Assert vector dimension mismatch is rejected; a per-model dimension-cast/partial HNSW index is accepted; activation fails without the exact HNSW index; COSINE/L2/INNER_PRODUCT opclass mismatch is rejected; invalid provider rights block persistence; and the view-owner sees only rows whose model/chunk/edition/provider predicates pass.
  </verify>
  <done>
    Vector dimensions and provenance are tied to the registered model; only approved active models can receive vectors; model activation is impossible without a matching model-specific HNSW index; and local versus external embedding rights are checked independently at write and query time.
  </done>
</task>

<task type="auto" effort="high">
  <name>Add PostgreSQL pgvector approval, index, rights and revocation integration tests</name>
  <files>
    `backend/scripts/db/verify-embedding-models.sql`
    `backend/scripts/db/verify-knowledge-catalog.sql`
    `.github/workflows/database-integration.yml`
  </files>
  <action>
    Extend the synthetic fixture with creator, authorized reviewer and ordinary user records; assign only the authorized reviewer the ai_governance_admin role. Use harmless vectors (for example 3 dimensions) and synthetic source data only.

    Test DRAFT defaults; unauthorized role and self-approval rejection; append-only events; model state transition without same-transaction event rejection; model activation without index rejection; dimension-cast/model-ID/operator-class index acceptance; wrong model ID/dimension/metric index rejection; vector dimension mismatch; inactive or draft model insertion rejection; chunk not approved rejection; local model blocked when allow_local_embedding=false; external model blocked when allow_external_embedding_transmission=false; and successful insertion only after the corresponding right is granted.

    As astroworld_ai_view_owner, verify approved active model visibility and vector visibility require the exact provider right, current valid license, commercial/retrieval rights, approved chunk and matching edition. Revoke local/external embedding rights in a subsequent transaction and assert affected vectors immediately disappear from view-owner SELECT, while physical vector purge remains a later revocation-job task.

    Replace the database workflow's `postgres:16` image with the compatible `pgvector/pgvector:pg16` image and keep the same PostgreSQL 16 service health check. Apply baseline -> all migrations -> both SQL assertion scripts with ON_ERROR_STOP. No credentials, real text, external provider calls or uploaded vector artifacts.
  </action>
  <verify>
    Run the full database-integration workflow from a clean pgvector/PostgreSQL 16 instance and require every approval, HNSW, dimension, rights, RLS and revocation assertion to pass.
  </verify>
  <done>
    PostgreSQL integration tests prove the model lifecycle and vector rights at database level; the normal CI and production-certification workflows also pass; no external embedding provider is called.
  </done>
</task>

</tasks>

<verification>
- [ ] pgvector extension installs in the PostgreSQL 16 CI image.
- [ ] Embedding models default to DRAFT/inactive and explicit dimensions/metric/provider.
- [ ] Approval requires a server-granted ai_governance_admin/platform_admin other than the model creator.
- [ ] Model state transitions require append-only approval events.
- [ ] Active model requires a dimension/metric/model-ID matched HNSW partial expression index.
- [ ] Vector dimensions must exactly equal the model registry dimensions.
- [ ] Vector persistence requires approved active model, approved chunk and active license with all applicable rights.
- [ ] Local embedding and external embedding transmission remain independent.
- [ ] View-owner RLS filters vectors immediately after a right is revoked.
- [ ] ai_reader still has zero base-table access until Plan 2.4.
- [ ] PostgreSQL pgvector integration, standard CI and production certification pass.
</verification>

<success_criteria>
- [ ] All three tasks pass with GitHub Actions evidence.
- [ ] No concrete embedding vendor/model is selected or called.
- [ ] No source text or production secret is committed.
- [ ] One task per commit; merge only through protected-main PR.
</success_criteria>