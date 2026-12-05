BEGIN;

-- ---------------------------------------------------------------------------
-- Strict role separation. The reader receives a LOGIN attribute but no
-- password is created here; deployments provision credentials out of band.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_reader_oid OID;
  v_view_owner_oid OID;
  v_table_owner_oid OID;
BEGIN
  SELECT oid INTO v_reader_oid FROM pg_catalog.pg_roles WHERE rolname='astroworld_ai_reader';
  SELECT oid INTO v_view_owner_oid FROM pg_catalog.pg_roles WHERE rolname='astroworld_ai_view_owner';
  SELECT oid INTO v_table_owner_oid FROM pg_catalog.pg_roles WHERE rolname='astroworld_table_owner';

  IF v_reader_oid IS NULL OR v_view_owner_oid IS NULL OR v_table_owner_oid IS NULL THEN
    RAISE EXCEPTION 'Phase 2.1 AI database roles must exist before the read-view migration';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members
     WHERE member IN (v_reader_oid,v_view_owner_oid)
        OR roleid IN (v_reader_oid,v_view_owner_oid)
  ) THEN
    RAISE EXCEPTION 'AI reader and view-owner roles must not inherit or grant membership in any other role';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_tables
     WHERE schemaname='public'
       AND tableowner='astroworld_ai_view_owner'
  ) THEN
    RAISE EXCEPTION 'astroworld_ai_view_owner must not own a public base table';
  END IF;
END
$$;

ALTER ROLE astroworld_table_owner
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE astroworld_ai_view_owner
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE astroworld_ai_reader
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

CREATE SCHEMA ai_readonly AUTHORIZATION astroworld_ai_view_owner;
REVOKE ALL ON SCHEMA ai_readonly FROM PUBLIC, anon, authenticated, service_role, astroworld_table_owner;
GRANT USAGE, CREATE ON SCHEMA ai_readonly TO astroworld_ai_view_owner;

-- The view owner may inspect only the minimum source/rule/vector dependencies.
-- These grants do not bypass forced RLS; explicit owner-targeted policies remain
-- active on every referenced base table.
GRANT USAGE ON SCHEMA public TO astroworld_ai_view_owner;
GRANT SELECT ON TABLE
  public.knowledge_sources,
  public.source_editions,
  public.knowledge_documents,
  public.knowledge_chunks,
  public.embedding_models,
  public.knowledge_chunk_embeddings,
  public.astrology_rules,
  public.astrology_rule_versions,
  public.rule_version_source_lineage,
  public.evidence_citations
TO astroworld_ai_view_owner;

-- Revoke all direct grants from the login reader. PUBLIC schema USAGE alone
-- does not confer any table, sequence or function privileges.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM astroworld_ai_reader;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM astroworld_ai_reader;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM astroworld_ai_reader;
REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM astroworld_ai_reader;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA auth FROM astroworld_ai_reader;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA auth FROM astroworld_ai_reader;
REVOKE ALL ON SCHEMA public, auth FROM astroworld_ai_reader;
REVOKE ALL ON FUNCTION public.get_rule_version_lineage_rights(UUID) FROM astroworld_ai_reader;

-- Supabase's existing auth/profile trigger handlers were created with
-- SECURITY DEFINER and therefore inherited EXECUTE from PUBLIC. They are
-- trigger-only entry points, not database RPCs; revoke PUBLIC execution while
-- preserving their installed triggers. The new-user function also receives
-- an empty search_path because all object references are explicitly qualified.
ALTER FUNCTION public.handle_new_user() SET search_path = '';
REVOKE EXECUTE ON FUNCTION public.handle_new_user()
  FROM PUBLIC, anon, authenticated, service_role, astroworld_table_owner,
       astroworld_ai_view_owner, astroworld_ai_reader;
REVOKE EXECUTE ON FUNCTION public.handle_profile_deleted()
  FROM PUBLIC, anon, authenticated, service_role, astroworld_table_owner,
       astroworld_ai_view_owner, astroworld_ai_reader;
REVOKE EXECUTE ON FUNCTION public.handle_auth_user_deleted()
  FROM PUBLIC, anon, authenticated, service_role, astroworld_table_owner,
       astroworld_ai_view_owner, astroworld_ai_reader;

-- ---------------------------------------------------------------------------
-- rights_epoch is a revocation/cache token, never an authorization substitute.
-- A caller cannot set it directly; the trigger increments only for changes
-- affecting source-use rights, license evidence, validity or territory.
-- ---------------------------------------------------------------------------
ALTER TABLE public.source_editions
  ADD COLUMN rights_epoch BIGINT NOT NULL DEFAULT 1
  CONSTRAINT source_editions_rights_epoch_positive CHECK (rights_epoch >= 1);

CREATE OR REPLACE FUNCTION public.enforce_source_edition_rights_epoch()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_rights_changed BOOLEAN;
BEGIN
  IF NEW.rights_epoch IS DISTINCT FROM OLD.rights_epoch THEN
    RAISE EXCEPTION 'rights_epoch is server-managed and cannot be changed directly'
      USING ERRCODE='42501';
  END IF;

  v_rights_changed :=
    ROW(
      NEW.allow_storage,
      NEW.allow_extraction_transform,
      NEW.allow_local_embedding,
      NEW.allow_external_embedding_transmission,
      NEW.allow_retrieval,
      NEW.allow_external_llm_transmission,
      NEW.allow_verbatim_quote,
      NEW.allow_commercial_use,
      NEW.license_status,
      NEW.license_evidence_ref,
      NEW.effective_from,
      NEW.expires_at,
      NEW.territory_scope
    )
    IS DISTINCT FROM
    ROW(
      OLD.allow_storage,
      OLD.allow_extraction_transform,
      OLD.allow_local_embedding,
      OLD.allow_external_embedding_transmission,
      OLD.allow_retrieval,
      OLD.allow_external_llm_transmission,
      OLD.allow_verbatim_quote,
      OLD.allow_commercial_use,
      OLD.license_status,
      OLD.license_evidence_ref,
      OLD.effective_from,
      OLD.expires_at,
      OLD.territory_scope
    );

  IF v_rights_changed THEN
    NEW.rights_epoch := OLD.rights_epoch + 1;
  ELSE
    NEW.rights_epoch := OLD.rights_epoch;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER source_editions_00_rights_epoch
BEFORE UPDATE ON public.source_editions
FOR EACH ROW EXECUTE FUNCTION public.enforce_source_edition_rights_epoch();

-- ---------------------------------------------------------------------------
-- Service-only, idempotent vector purge queue. Read views enforce revocation
-- immediately; this queue removes physical vectors asynchronously.
-- ---------------------------------------------------------------------------
CREATE TABLE public.embedding_revocation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id UUID NOT NULL REFERENCES public.source_editions(id) ON DELETE RESTRICT,
  rights_epoch BIGINT NOT NULL CHECK (rights_epoch >= 1),
  purge_all_embeddings BOOLEAN NOT NULL DEFAULT FALSE,
  purge_local BOOLEAN NOT NULL DEFAULT FALSE,
  purge_external BOOLEAN NOT NULL DEFAULT FALSE,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error_code TEXT,
  CONSTRAINT embedding_revocation_jobs_provider_flag CHECK (
    purge_all_embeddings OR purge_local OR purge_external
  ),
  CONSTRAINT embedding_revocation_jobs_epoch_unique UNIQUE (edition_id, rights_epoch)
);

ALTER TABLE public.embedding_revocation_jobs OWNER TO astroworld_table_owner;
ALTER TABLE public.embedding_revocation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.embedding_revocation_jobs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.embedding_revocation_jobs
FROM PUBLIC, anon, authenticated, astroworld_ai_view_owner, astroworld_ai_reader;
GRANT SELECT, INSERT, UPDATE ON TABLE public.embedding_revocation_jobs TO service_role;

CREATE INDEX embedding_revocation_jobs_pending_idx
  ON public.embedding_revocation_jobs (queued_at, id)
  WHERE processed_at IS NULL;

CREATE OR REPLACE FUNCTION public.enqueue_embedding_revocation_job()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_license_invalid BOOLEAN;
  v_broad_revocation BOOLEAN;
  v_local_revoked BOOLEAN;
  v_external_revoked BOOLEAN;
BEGIN
  v_license_invalid :=
    NEW.license_status NOT IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
    OR NULLIF(btrim(NEW.license_evidence_ref),'') IS NULL
    OR (NEW.effective_from IS NOT NULL AND NEW.effective_from > CURRENT_DATE)
    OR (NEW.expires_at IS NOT NULL AND NEW.expires_at <= CURRENT_DATE);

  v_broad_revocation :=
    (OLD.allow_storage AND NOT NEW.allow_storage)
    OR (OLD.allow_extraction_transform AND NOT NEW.allow_extraction_transform)
    OR (OLD.allow_retrieval AND NOT NEW.allow_retrieval)
    OR (OLD.allow_commercial_use AND NOT NEW.allow_commercial_use)
    OR (OLD.license_status IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED') AND NEW.license_status NOT IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED'))
    OR (NULLIF(btrim(OLD.license_evidence_ref),'') IS NOT NULL AND NULLIF(btrim(NEW.license_evidence_ref),'') IS NULL)
    OR ((OLD.effective_from IS NULL OR OLD.effective_from <= CURRENT_DATE) AND NEW.effective_from IS NOT NULL AND NEW.effective_from > CURRENT_DATE)
    OR ((OLD.expires_at IS NULL OR OLD.expires_at > CURRENT_DATE) AND NEW.expires_at IS NOT NULL AND NEW.expires_at <= CURRENT_DATE)
    OR v_license_invalid;

  v_local_revoked :=
    (OLD.allow_local_embedding AND NOT NEW.allow_local_embedding)
    OR v_broad_revocation;

  v_external_revoked :=
    (OLD.allow_external_embedding_transmission AND NOT NEW.allow_external_embedding_transmission)
    OR v_broad_revocation;

  IF v_local_revoked OR v_external_revoked THEN
    INSERT INTO public.embedding_revocation_jobs (
      edition_id, rights_epoch, purge_all_embeddings, purge_local, purge_external
    ) VALUES (
      NEW.id,
      NEW.rights_epoch,
      v_broad_revocation,
      v_local_revoked,
      v_external_revoked
    )
    ON CONFLICT (edition_id, rights_epoch) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER source_editions_90_embedding_revocation
AFTER UPDATE ON public.source_editions
FOR EACH ROW EXECUTE FUNCTION public.enqueue_embedding_revocation_job();

-- The rule-version and lineage SELECT policies must not call the SECURITY
-- DEFINER rights helper: PostgreSQL checks function EXECUTE as the querying
-- role even for a normal owner-rights view. The view-owner can see lineage
-- records internally; every edition is then LEFT JOINed under source_editions
-- FORCE RLS, so a hidden/missing edition produces an invalid fail-closed row.
DROP POLICY astrology_rule_versions_view_owner_select ON public.astrology_rule_versions;
DROP POLICY rule_version_lineage_view_owner_select ON public.rule_version_source_lineage;
DROP POLICY evidence_citations_view_owner_select ON public.evidence_citations;

CREATE POLICY astrology_rule_versions_view_owner_select
ON public.astrology_rule_versions
FOR SELECT TO astroworld_ai_view_owner
USING (
  status='APPROVED'
  AND EXISTS (
    SELECT 1 FROM public.rule_registry_versions f
     WHERE f.registry_name='FACT_SELECTOR'
       AND f.registry_version=astrology_rule_versions.fact_registry_version
       AND f.status='APPROVED'
  )
  AND EXISTS (
    SELECT 1 FROM public.rule_registry_versions t
     WHERE t.registry_name='TEMPLATE_VARIABLE'
       AND t.registry_version=astrology_rule_versions.template_registry_version
       AND t.status='APPROVED'
  )
  AND EXISTS (
    SELECT 1 FROM public.rule_registry_versions c
     WHERE c.registry_name='CONTRADICTION_CODE'
       AND c.registry_version=astrology_rule_versions.contradiction_registry_version
       AND c.status='APPROVED'
  )
  AND (
    (
      origin_type='SOURCE_DERIVED'
      AND EXISTS (
        SELECT 1 FROM public.rule_version_source_lineage l
         WHERE l.rule_version_id=astrology_rule_versions.id
      )
    )
    OR
    (
      origin_type='ORIGINAL_SYNTHESIS'
      AND NOT EXISTS (
        SELECT 1 FROM public.rule_version_source_lineage l
         WHERE l.rule_version_id=astrology_rule_versions.id
      )
      AND originality_attestation_content_hash_sha256=content_hash_sha256
      AND approved_by IS DISTINCT FROM created_by
    )
  )
);

CREATE POLICY rule_version_lineage_view_owner_select
ON public.rule_version_source_lineage
FOR SELECT TO astroworld_ai_view_owner
USING (TRUE);

CREATE POLICY evidence_citations_view_owner_select
ON public.evidence_citations
FOR SELECT TO astroworld_ai_view_owner
USING (
  EXISTS (
    SELECT 1 FROM public.astrology_rule_versions rv
     WHERE rv.id=evidence_citations.rule_version_id
       AND rv.status='APPROVED'
  )
);

-- ---------------------------------------------------------------------------
-- Eight explicit security-barrier views. They expose no editorial-event,
-- author-account, audit, queue, user or authentication metadata.
-- ---------------------------------------------------------------------------
CREATE VIEW ai_readonly.v_approved_knowledge_sources
WITH (security_barrier = true)
AS
SELECT
  ks.id,
  ks.slug,
  ks.title,
  ks.sanskrit_title,
  ks.author_or_sage,
  ks.tradition
FROM public.knowledge_sources ks
WHERE EXISTS (
  SELECT 1
    FROM public.source_editions se
   WHERE se.source_id=ks.id
     AND COALESCE(se.allow_commercial_use,FALSE)
     AND se.license_status IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
     AND NULLIF(btrim(se.license_evidence_ref),'') IS NOT NULL
     AND (se.effective_from IS NULL OR se.effective_from<=CURRENT_DATE)
     AND (se.expires_at IS NULL OR se.expires_at>CURRENT_DATE)
);

CREATE VIEW ai_readonly.v_approved_source_editions
WITH (security_barrier = true)
AS
SELECT
  se.id,
  se.source_id,
  se.edition_key,
  se.edition_label,
  se.publisher,
  se.publication_year,
  se.isbn,
  se.language_code,
  se.license_status,
  se.effective_from,
  se.expires_at,
  se.rights_epoch,
  se.allow_storage,
  se.allow_extraction_transform,
  se.allow_local_embedding,
  se.allow_external_embedding_transmission,
  se.allow_retrieval,
  se.allow_external_llm_transmission,
  se.allow_verbatim_quote,
  se.allow_commercial_use
FROM public.source_editions se
WHERE COALESCE(se.allow_commercial_use,FALSE)
  AND se.license_status IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
  AND NULLIF(btrim(se.license_evidence_ref),'') IS NOT NULL
  AND (se.effective_from IS NULL OR se.effective_from<=CURRENT_DATE)
  AND (se.expires_at IS NULL OR se.expires_at>CURRENT_DATE);

CREATE VIEW ai_readonly.v_approved_knowledge_chunks
WITH (security_barrier = true)
AS
SELECT
  kc.id,
  kc.document_id,
  kc.edition_id,
  kc.chapter,
  kc.verse_ref,
  kc.page_number,
  kc.section_path,
  kc.chunk_text,
  kc.token_count,
  kc.content_hash_sha256,
  se.allow_external_llm_transmission,
  se.rights_epoch
FROM public.knowledge_chunks kc
JOIN public.knowledge_documents kd
  ON kd.id=kc.document_id AND kd.edition_id=kc.edition_id
JOIN public.source_editions se ON se.id=kd.edition_id
WHERE kc.approval_status='APPROVED'
  AND COALESCE(se.allow_storage,FALSE)
  AND COALESCE(se.allow_retrieval,FALSE)
  AND COALESCE(se.allow_commercial_use,FALSE)
  AND se.license_status IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
  AND NULLIF(btrim(se.license_evidence_ref),'') IS NOT NULL
  AND (se.effective_from IS NULL OR se.effective_from<=CURRENT_DATE)
  AND (se.expires_at IS NULL OR se.expires_at>CURRENT_DATE);

CREATE VIEW ai_readonly.v_approved_embedding_models
WITH (security_barrier = true)
AS
SELECT
  em.id,
  em.provider,
  em.model_name,
  em.model_version,
  em.dimensions,
  em.distance_metric,
  em.is_external_provider
FROM public.embedding_models em
WHERE em.approval_status='APPROVED'
  AND em.is_active=TRUE;

CREATE VIEW ai_readonly.v_approved_chunk_embeddings
WITH (security_barrier = true)
AS
SELECT
  kce.chunk_id,
  kce.embedding_model_id,
  kce.embedding,
  kce.created_at,
  em.provider,
  em.model_name,
  em.model_version,
  em.dimensions,
  em.distance_metric,
  em.is_external_provider,
  se.allow_external_llm_transmission,
  se.rights_epoch
FROM public.knowledge_chunk_embeddings kce
JOIN public.embedding_models em
  ON em.id=kce.embedding_model_id
JOIN public.knowledge_chunks kc
  ON kc.id=kce.chunk_id
JOIN public.knowledge_documents kd
  ON kd.id=kc.document_id AND kd.edition_id=kc.edition_id
JOIN public.source_editions se ON se.id=kd.edition_id
WHERE em.approval_status='APPROVED'
  AND em.is_active=TRUE
  AND kc.approval_status='APPROVED'
  AND COALESCE(se.allow_storage,FALSE)
  AND COALESCE(se.allow_extraction_transform,FALSE)
  AND COALESCE(se.allow_retrieval,FALSE)
  AND COALESCE(se.allow_commercial_use,FALSE)
  AND se.license_status IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
  AND NULLIF(btrim(se.license_evidence_ref),'') IS NOT NULL
  AND (se.effective_from IS NULL OR se.effective_from<=CURRENT_DATE)
  AND (se.expires_at IS NULL OR se.expires_at>CURRENT_DATE)
  AND (
    (NOT em.is_external_provider AND COALESCE(se.allow_local_embedding,FALSE))
    OR
    (em.is_external_provider AND COALESCE(se.allow_external_embedding_transmission,FALSE))
  );

CREATE VIEW ai_readonly.v_approved_rule_versions
WITH (security_barrier = true)
AS
SELECT
  rv.id,
  rv.rule_id,
  rv.version_number,
  rv.fact_registry_version,
  rv.template_registry_version,
  rv.contradiction_registry_version,
  rv.analytical_pillar,
  rv.evidence_role,
  rv.rule_system,
  rv.origin_type,
  rv.condition_spec,
  rv.effect_template,
  rv.qualification_conditions,
  rv.contradiction_notes,
  rv.contradiction_codes,
  rv.limitation_codes,
  rv.content_hash_sha256,
  rights.has_lineage,
  rights.all_editions_valid,
  rights.allow_storage,
  rights.allow_extraction_transform,
  rights.allow_retrieval,
  CASE
    WHEN rights.has_lineage
      THEN rights.allow_external_llm_transmission
       AND rights.all_editions_valid
       AND rights.allow_commercial_use
    ELSE (
      rv.origin_type='ORIGINAL_SYNTHESIS'
      AND rv.originality_attestation_content_hash_sha256=rv.content_hash_sha256
      AND rv.approved_by IS DISTINCT FROM rv.created_by
    )
  END AS allow_external_llm_transmission,
  rights.allow_verbatim_quote,
  rights.allow_commercial_use
FROM public.astrology_rule_versions rv
JOIN public.astrology_rules r
  ON r.active_version_id=rv.id AND r.id=rv.rule_id
CROSS JOIN LATERAL (
  SELECT
    count(*) > 0 AS has_lineage,
    COALESCE(bool_and(
      se.id IS NOT NULL
      AND se.license_status IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
      AND NULLIF(btrim(se.license_evidence_ref),'') IS NOT NULL
      AND (se.effective_from IS NULL OR se.effective_from<=CURRENT_DATE)
      AND (se.expires_at IS NULL OR se.expires_at>CURRENT_DATE)
    ),FALSE) AS all_editions_valid,
    COALESCE(bool_and(COALESCE(se.allow_storage,FALSE)),FALSE) AS allow_storage,
    COALESCE(bool_and(COALESCE(se.allow_extraction_transform,FALSE)),FALSE) AS allow_extraction_transform,
    COALESCE(bool_and(COALESCE(se.allow_retrieval,FALSE)),FALSE) AS allow_retrieval,
    COALESCE(bool_and(COALESCE(se.allow_external_llm_transmission,FALSE)),FALSE) AS allow_external_llm_transmission,
    COALESCE(bool_and(COALESCE(se.allow_verbatim_quote,FALSE)),FALSE) AS allow_verbatim_quote,
    COALESCE(bool_and(COALESCE(se.allow_commercial_use,FALSE)),FALSE) AS allow_commercial_use
  FROM public.rule_version_source_lineage l
  LEFT JOIN public.source_editions se ON se.id=l.edition_id
  WHERE l.rule_version_id=rv.id
) rights
WHERE r.is_active=TRUE
  AND rv.status='APPROVED'
  AND EXISTS (
    SELECT 1 FROM public.rule_registry_versions f
     WHERE f.registry_name='FACT_SELECTOR'
       AND f.registry_version=rv.fact_registry_version
       AND f.status='APPROVED'
  )
  AND EXISTS (
    SELECT 1 FROM public.rule_registry_versions t
     WHERE t.registry_name='TEMPLATE_VARIABLE'
       AND t.registry_version=rv.template_registry_version
       AND t.status='APPROVED'
  )
  AND EXISTS (
    SELECT 1 FROM public.rule_registry_versions cr
     WHERE cr.registry_name='CONTRADICTION_CODE'
       AND cr.registry_version=rv.contradiction_registry_version
       AND cr.status='APPROVED'
  )
  AND (
    (
      rv.origin_type='SOURCE_DERIVED'
      AND rights.has_lineage
      AND rights.all_editions_valid
      AND rights.allow_storage
      AND rights.allow_extraction_transform
      AND rights.allow_retrieval
      AND rights.allow_commercial_use
    )
    OR
    (
      rv.origin_type='ORIGINAL_SYNTHESIS'
      AND NOT rights.has_lineage
      AND rv.originality_attestation_content_hash_sha256=rv.content_hash_sha256
      AND rv.approved_by IS DISTINCT FROM rv.created_by
    )
  );

CREATE VIEW ai_readonly.v_approved_rules
WITH (security_barrier = true)
AS
SELECT
  r.id,
  r.rule_code,
  r.domain,
  r.school,
  r.title,
  r.active_version_id
FROM public.astrology_rules r
JOIN ai_readonly.v_approved_rule_versions rv
  ON rv.id=r.active_version_id AND rv.rule_id=r.id
WHERE r.is_active=TRUE;

CREATE VIEW ai_readonly.v_approved_evidence_citations
WITH (security_barrier = true)
AS
SELECT
  ec.id,
  ec.rule_version_id,
  ec.edition_id,
  ec.chunk_id,
  ec.chapter,
  ec.verse_range,
  ec.page_range,
  ec.fact_path_selectors,
  CASE WHEN COALESCE(se.allow_verbatim_quote,FALSE)
       THEN ec.quote_excerpt ELSE NULL END AS quote_excerpt,
  se.allow_external_llm_transmission,
  se.allow_verbatim_quote,
  se.rights_epoch
FROM public.evidence_citations ec
JOIN ai_readonly.v_approved_rule_versions rv
  ON rv.id=ec.rule_version_id
JOIN public.rule_version_source_lineage lineage
  ON lineage.rule_version_id=ec.rule_version_id
 AND lineage.edition_id=ec.edition_id
JOIN public.source_editions se ON se.id=ec.edition_id
WHERE COALESCE(se.allow_commercial_use,FALSE)
  AND COALESCE(se.allow_retrieval,FALSE)
  AND se.license_status IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
  AND NULLIF(btrim(se.license_evidence_ref),'') IS NOT NULL
  AND (se.effective_from IS NULL OR se.effective_from<=CURRENT_DATE)
  AND (se.expires_at IS NULL OR se.expires_at>CURRENT_DATE);

-- View owner owns the views/schema but none of the dependencies. Reader may
-- query only the exact eight views, not public/auth objects or view internals.
ALTER VIEW ai_readonly.v_approved_knowledge_sources OWNER TO astroworld_ai_view_owner;
ALTER VIEW ai_readonly.v_approved_source_editions OWNER TO astroworld_ai_view_owner;
ALTER VIEW ai_readonly.v_approved_knowledge_chunks OWNER TO astroworld_ai_view_owner;
ALTER VIEW ai_readonly.v_approved_embedding_models OWNER TO astroworld_ai_view_owner;
ALTER VIEW ai_readonly.v_approved_chunk_embeddings OWNER TO astroworld_ai_view_owner;
ALTER VIEW ai_readonly.v_approved_rules OWNER TO astroworld_ai_view_owner;
ALTER VIEW ai_readonly.v_approved_rule_versions OWNER TO astroworld_ai_view_owner;
ALTER VIEW ai_readonly.v_approved_evidence_citations OWNER TO astroworld_ai_view_owner;

REVOKE ALL ON ALL TABLES IN SCHEMA ai_readonly FROM PUBLIC, anon, authenticated, service_role, astroworld_table_owner, astroworld_ai_reader;
GRANT USAGE ON SCHEMA ai_readonly TO astroworld_ai_reader;
GRANT SELECT ON TABLE
  ai_readonly.v_approved_knowledge_sources,
  ai_readonly.v_approved_source_editions,
  ai_readonly.v_approved_knowledge_chunks,
  ai_readonly.v_approved_embedding_models,
  ai_readonly.v_approved_chunk_embeddings,
  ai_readonly.v_approved_rules,
  ai_readonly.v_approved_rule_versions,
  ai_readonly.v_approved_evidence_citations
TO astroworld_ai_reader;

NOTIFY pgrst, 'reload schema';

COMMIT;
