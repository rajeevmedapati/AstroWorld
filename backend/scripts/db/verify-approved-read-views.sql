\set ON_ERROR_STOP on

-- Restore only synthetic fixture rights used by earlier Phase 2 verifiers.
UPDATE public.source_editions
   SET allow_storage=TRUE,
       allow_extraction_transform=TRUE,
       allow_retrieval=TRUE,
       allow_local_embedding=TRUE,
       allow_external_embedding_transmission=TRUE,
       allow_external_llm_transmission=FALSE,
       allow_verbatim_quote=TRUE,
       allow_commercial_use=TRUE,
       license_status='LICENSED',
       license_evidence_ref='test-evidence://approved-view-fixture',
       effective_from=CURRENT_DATE-1,
       expires_at=CURRENT_DATE+30
 WHERE id='20000000-0000-4000-8000-000000000001';

UPDATE public.source_editions
   SET allow_storage=TRUE,
       allow_extraction_transform=TRUE,
       allow_retrieval=TRUE,
       allow_commercial_use=TRUE,
       allow_verbatim_quote=FALSE,
       license_status='LICENSED',
       license_evidence_ref='test-evidence://approved-view-lineage',
       effective_from=CURRENT_DATE-1,
       expires_at=CURRENT_DATE+30
 WHERE id='20000000-0000-4000-8000-000000000006';

-- Exact view, role, ownership and security-barrier catalog contract.
DO $$
DECLARE
  v_reader RECORD;
  v_view_owner RECORD;
  v_view_count INTEGER;
  v_reader_select_count INTEGER;
  v_bad_reader_grants INTEGER;
  v_bad_barriers INTEGER;
  v_bad_owners INTEGER;
  v_reader_base_access INTEGER;
  v_reader_sequence_access INTEGER;
  v_reader_definer_access INTEGER;
BEGIN
  SELECT rolcanlogin,rolsuper,rolbypassrls,rolinherit,rolcreatedb,rolcreaterole
    INTO v_reader FROM pg_catalog.pg_roles WHERE rolname='astroworld_ai_reader';
  IF NOT FOUND OR NOT v_reader.rolcanlogin OR v_reader.rolsuper
     OR v_reader.rolbypassrls OR v_reader.rolinherit
     OR v_reader.rolcreatedb OR v_reader.rolcreaterole THEN
    RAISE EXCEPTION 'astroworld_ai_reader must be LOGIN/NOSUPERUSER/NOBYPASSRLS/NOINHERIT/NOCREATEDB/NOCREATEROLE';
  END IF;

  SELECT rolcanlogin,rolsuper,rolbypassrls,rolinherit
    INTO v_view_owner FROM pg_catalog.pg_roles WHERE rolname='astroworld_ai_view_owner';
  IF NOT FOUND OR v_view_owner.rolcanlogin OR v_view_owner.rolsuper
     OR v_view_owner.rolbypassrls OR v_view_owner.rolinherit THEN
    RAISE EXCEPTION 'astroworld_ai_view_owner violates its non-login/no-bypass contract';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members
     WHERE member='astroworld_ai_reader'::regrole
        OR roleid='astroworld_ai_reader'::regrole
  ) THEN
    RAISE EXCEPTION 'AI reader must not participate in any role membership';
  END IF;

  SELECT count(*) INTO v_view_count
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='ai_readonly' AND c.relkind='v';
  IF v_view_count <> 8 THEN
    RAISE EXCEPTION 'ai_readonly must contain exactly eight views; found %',v_view_count;
  END IF;

  SELECT count(*) INTO v_bad_barriers
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='ai_readonly'
     AND c.relkind='v'
     AND NOT COALESCE('security_barrier=true'=ANY(c.reloptions),FALSE);
  IF v_bad_barriers <> 0 THEN
    RAISE EXCEPTION '% ai_readonly views are missing security_barrier=true',v_bad_barriers;
  END IF;

  SELECT count(*) INTO v_bad_owners
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='ai_readonly'
     AND c.relkind='v'
     AND c.relowner <> 'astroworld_ai_view_owner'::regrole;
  IF v_bad_owners <> 0 THEN
    RAISE EXCEPTION '% ai_readonly views are not owned by astroworld_ai_view_owner',v_bad_owners;
  END IF;

  SELECT count(*) INTO v_reader_select_count
    FROM information_schema.role_table_grants
   WHERE grantee='astroworld_ai_reader'
     AND table_schema='ai_readonly'
     AND privilege_type='SELECT';
  IF v_reader_select_count <> 8 THEN
    RAISE EXCEPTION 'AI reader must have exactly eight view SELECT grants; found %',v_reader_select_count;
  END IF;

  SELECT count(*) INTO v_bad_reader_grants
    FROM information_schema.role_table_grants
   WHERE grantee='astroworld_ai_reader'
     AND NOT (
       table_schema='ai_readonly'
       AND privilege_type='SELECT'
       AND table_name IN (
         'v_approved_knowledge_sources','v_approved_source_editions',
         'v_approved_knowledge_chunks','v_approved_embedding_models',
         'v_approved_chunk_embeddings','v_approved_rules',
         'v_approved_rule_versions','v_approved_evidence_citations'
       )
     );
  IF v_bad_reader_grants <> 0 THEN
    RAISE EXCEPTION 'AI reader has % unexpected table grants',v_bad_reader_grants;
  END IF;

  SELECT count(*) INTO v_reader_base_access
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname IN ('public','auth')
     AND c.relkind IN ('r','p','v','m','f')
     AND has_table_privilege('astroworld_ai_reader',c.oid,'SELECT');
  IF v_reader_base_access <> 0 THEN
    RAISE EXCEPTION 'AI reader has SELECT on % public/auth relations',v_reader_base_access;
  END IF;

  SELECT count(*) INTO v_reader_sequence_access
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname IN ('public','auth')
     AND c.relkind='S'
     AND (
       has_sequence_privilege('astroworld_ai_reader',c.oid,'USAGE')
       OR has_sequence_privilege('astroworld_ai_reader',c.oid,'SELECT')
       OR has_sequence_privilege('astroworld_ai_reader',c.oid,'UPDATE')
     );
  IF v_reader_sequence_access <> 0 THEN
    RAISE EXCEPTION 'AI reader has privileges on % public/auth sequences',v_reader_sequence_access;
  END IF;

  SELECT count(*) INTO v_reader_definer_access
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname IN ('public','auth')
     AND p.prosecdef
     AND has_function_privilege('astroworld_ai_reader',p.oid,'EXECUTE');
  IF v_reader_definer_access <> 0 THEN
    RAISE EXCEPTION 'AI reader can execute % SECURITY DEFINER functions',v_reader_definer_access;
  END IF;

  IF has_function_privilege(
       'astroworld_ai_reader',
       'public.get_rule_version_lineage_rights(uuid)'::regprocedure,
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'AI reader must not execute the lineage-rights SECURITY DEFINER helper';
  END IF;

  IF has_schema_privilege('astroworld_ai_reader','ai_readonly','CREATE')
     OR has_schema_privilege('astroworld_ai_reader','ai_readonly','CREATE') IS NULL THEN
    RAISE EXCEPTION 'AI reader must not create objects in ai_readonly';
  END IF;

  IF has_table_privilege('astroworld_ai_view_owner','public.embedding_revocation_jobs','SELECT')
     OR has_table_privilege('astroworld_ai_reader','public.embedding_revocation_jobs','SELECT') THEN
    RAISE EXCEPTION 'View-owner and reader must not access the revocation queue';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public'
     AND c.relkind IN ('r','p')
     AND c.relowner='astroworld_ai_view_owner'::regrole
  ) THEN
    RAISE EXCEPTION 'View-owner must not own public base tables';
  END IF;
END
$$;

-- View owner sees approved/licensed rows under its RLS identity.
SET ROLE astroworld_ai_view_owner;
DO $$
DECLARE
  v_sources INTEGER;
  v_editions INTEGER;
  v_chunks INTEGER;
  v_models INTEGER;
  v_vectors INTEGER;
  v_rules INTEGER;
  v_rule_versions INTEGER;
  v_citations INTEGER;
  v_local_right BOOLEAN;
  v_external_right BOOLEAN;
BEGIN
  SELECT count(*) INTO v_sources FROM ai_readonly.v_approved_knowledge_sources;
  SELECT count(*) INTO v_editions FROM ai_readonly.v_approved_source_editions;
  SELECT count(*) INTO v_chunks FROM ai_readonly.v_approved_knowledge_chunks;
  SELECT count(*) INTO v_models FROM ai_readonly.v_approved_embedding_models;
  SELECT count(*) INTO v_vectors FROM ai_readonly.v_approved_chunk_embeddings;
  SELECT count(*) INTO v_rules FROM ai_readonly.v_approved_rules;
  SELECT count(*) INTO v_rule_versions FROM ai_readonly.v_approved_rule_versions;
  SELECT count(*) INTO v_citations FROM ai_readonly.v_approved_evidence_citations;

  IF v_sources < 1 OR v_editions < 1 OR v_chunks < 1 OR v_models <> 2
     OR v_vectors <> 2 OR v_rules <> 2 OR v_rule_versions <> 2 OR v_citations < 1 THEN
    RAISE EXCEPTION 'Approved views returned unexpected row counts: sources %, editions %, chunks %, models %, vectors %, rules %, versions %, citations %',
      v_sources,v_editions,v_chunks,v_models,v_vectors,v_rules,v_rule_versions,v_citations;
  END IF;

  SELECT allow_local_embedding INTO v_local_right
    FROM ai_readonly.v_approved_source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';
  SELECT allow_external_embedding_transmission INTO v_external_right
    FROM ai_readonly.v_approved_source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';
  IF v_local_right IS NOT TRUE OR v_external_right IS NOT TRUE THEN
    RAISE EXCEPTION 'Local and external embedding rights must remain independently projected';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM ai_readonly.v_approved_rule_versions
     WHERE rule_id='70000000-0000-4000-8000-000000000001'
       AND allow_external_llm_transmission IS TRUE
  ) THEN
    RAISE EXCEPTION 'Source-derived rule must project false external LLM right if any linked edition denies it';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM ai_readonly.v_approved_rule_versions
     WHERE rule_id='70000000-0000-4000-8000-000000000002'
       AND origin_type='ORIGINAL_SYNTHESIS'
       AND allow_external_llm_transmission IS TRUE
  ) THEN
    RAISE EXCEPTION 'Independently attested lineageless ORIGINAL_SYNTHESIS should use the explicit original pathway';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM ai_readonly.v_approved_evidence_citations
     WHERE quote_excerpt IS NOT NULL
       AND allow_verbatim_quote IS FALSE
  ) THEN
    RAISE EXCEPTION 'Citation view exposed a quote excerpt without allow_verbatim_quote';
  END IF;

  BEGIN
    INSERT INTO public.embedding_revocation_jobs (edition_id,rights_epoch,purge_local)
    VALUES ('20000000-0000-4000-8000-000000000001',999,FALSE);
    RAISE EXCEPTION 'View-owner unexpectedly inserted into revocation queue';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    SELECT count(*) INTO v_sources FROM public.profiles;
    RAISE EXCEPTION 'View-owner unexpectedly read profiles';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;
RESET ROLE;

-- The login reader can query the exact eight views, not any base relation.
SET ROLE astroworld_ai_reader;
DO $$
DECLARE
  v_count INTEGER;
BEGIN
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_knowledge_sources;
  IF v_count < 1 THEN RAISE EXCEPTION 'AI reader cannot query approved source view'; END IF;
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_source_editions;
  IF v_count < 1 THEN RAISE EXCEPTION 'AI reader cannot query approved edition view'; END IF;
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_knowledge_chunks;
  IF v_count < 1 THEN RAISE EXCEPTION 'AI reader cannot query approved chunk view'; END IF;
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_embedding_models;
  IF v_count <> 2 THEN RAISE EXCEPTION 'AI reader cannot query approved model view'; END IF;
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_chunk_embeddings;
  IF v_count <> 2 THEN RAISE EXCEPTION 'AI reader cannot query approved embedding view'; END IF;
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_rules;
  IF v_count <> 2 THEN RAISE EXCEPTION 'AI reader cannot query approved rule view'; END IF;
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_rule_versions;
  IF v_count <> 2 THEN RAISE EXCEPTION 'AI reader cannot query approved rule-version view'; END IF;
  SELECT count(*) INTO v_count FROM ai_readonly.v_approved_evidence_citations;
  IF v_count < 1 THEN RAISE EXCEPTION 'AI reader cannot query approved citation view'; END IF;

  BEGIN
    SELECT count(*) INTO v_count FROM public.knowledge_chunks;
    RAISE EXCEPTION 'AI reader unexpectedly read a public base table';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    SELECT count(*) INTO v_count FROM auth.users;
    RAISE EXCEPTION 'AI reader unexpectedly read auth.users';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    SELECT count(*) INTO v_count FROM public.embedding_revocation_jobs;
    RAISE EXCEPTION 'AI reader unexpectedly read revocation jobs';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO ai_readonly.v_approved_knowledge_sources (slug,title,tradition)
    VALUES ('reader-write','Forbidden','TEST');
    RAISE EXCEPTION 'AI reader unexpectedly wrote to an approved view';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;
RESET ROLE;

-- Quote excerpts are masked immediately when the separate quote right is revoked.
UPDATE public.source_editions
   SET allow_verbatim_quote=FALSE
 WHERE id='20000000-0000-4000-8000-000000000001';

SET ROLE astroworld_ai_reader;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM ai_readonly.v_approved_evidence_citations
     WHERE edition_id='20000000-0000-4000-8000-000000000001'
       AND quote_excerpt IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Revoking allow_verbatim_quote must null citation excerpt immediately';
  END IF;
END
$$;
RESET ROLE;

-- A retrieval-right loss on one of two linked editions immediately hides the
-- SOURCE_DERIVED rule and its citation while retaining the ORIGINAL_SYNTHESIS.
UPDATE public.source_editions
   SET allow_retrieval=FALSE
 WHERE id='20000000-0000-4000-8000-000000000006';

SET ROLE astroworld_ai_reader;
DO $$
DECLARE
  v_rules INTEGER;
  v_versions INTEGER;
  v_citations INTEGER;
BEGIN
  SELECT count(*) INTO v_rules FROM ai_readonly.v_approved_rules;
  SELECT count(*) INTO v_versions FROM ai_readonly.v_approved_rule_versions;
  SELECT count(*) INTO v_citations FROM ai_readonly.v_approved_evidence_citations;
  IF v_rules <> 1 OR v_versions <> 1 OR v_citations <> 0 THEN
    RAISE EXCEPTION 'One denied lineage edition must hide only affected SOURCE_DERIVED rule/citation; rules %, versions %, citations %',
      v_rules,v_versions,v_citations;
  END IF;
END
$$;
RESET ROLE;

-- Restore rule rights after the live-revocation assertion.
UPDATE public.source_editions
   SET allow_retrieval=TRUE
 WHERE id='20000000-0000-4000-8000-000000000006';
UPDATE public.source_editions
   SET allow_verbatim_quote=TRUE
 WHERE id='20000000-0000-4000-8000-000000000001';

-- rights_epoch does not change for editorial-only metadata.
DO $$
DECLARE
  before_epoch BIGINT;
  after_epoch BIGINT;
BEGIN
  SELECT rights_epoch INTO before_epoch
    FROM public.source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';

  UPDATE public.source_editions
     SET edition_label=edition_label || ' metadata-only'
   WHERE id='20000000-0000-4000-8000-000000000001';

  SELECT rights_epoch INTO after_epoch
    FROM public.source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';

  IF after_epoch <> before_epoch THEN
    RAISE EXCEPTION 'Editorial metadata-only update must not increment rights_epoch';
  END IF;
END
$$;

-- Revoke local embedding right: local vector disappears immediately, external
-- vector remains. The service-only queue captures the exact rights epoch.
DO $$
DECLARE
  before_epoch BIGINT;
  after_epoch BIGINT;
  job_id UUID;
  v_local BOOLEAN;
  v_external BOOLEAN;
  v_visible INTEGER;
BEGIN
  SELECT rights_epoch INTO before_epoch FROM public.source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';

  UPDATE public.source_editions
     SET allow_local_embedding=FALSE
   WHERE id='20000000-0000-4000-8000-000000000001';

  SELECT rights_epoch INTO after_epoch FROM public.source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';

  IF after_epoch <> before_epoch+1 THEN
    RAISE EXCEPTION 'Local right revocation must increment rights_epoch exactly once';
  END IF;

  SELECT id,purge_local,purge_external INTO job_id,v_local,v_external
    FROM public.embedding_revocation_jobs
   WHERE edition_id='20000000-0000-4000-8000-000000000001'
     AND rights_epoch=after_epoch;

  IF job_id IS NULL OR v_local IS NOT TRUE OR v_external IS NOT FALSE THEN
    RAISE EXCEPTION 'Local right revocation queue flags are incorrect';
  END IF;

  SELECT count(*) INTO v_visible FROM ai_readonly.v_approved_chunk_embeddings
   WHERE chunk_id='40000000-0000-4000-8000-000000000001';

  IF v_visible <> 1 THEN
    RAISE EXCEPTION 'Revoking local embedding right must immediately hide local vector and keep external vector; visible %',v_visible;
  END IF;
END
$$;

-- Service-role purge worker handles the local vector only, then marks job done.
SET ROLE service_role;
WITH pending AS (
  SELECT * FROM public.embedding_revocation_jobs
   WHERE edition_id='20000000-0000-4000-8000-000000000001'
     AND purge_local=TRUE
     AND processed_at IS NULL
),
deleted AS (
  DELETE FROM public.knowledge_chunk_embeddings kce
   USING pending j, public.knowledge_chunks kc, public.knowledge_documents kd, public.embedding_models em
   WHERE kce.chunk_id=kc.id
     AND kc.document_id=kd.id AND kc.edition_id=kd.edition_id
     AND kd.edition_id=j.edition_id
     AND em.id=kce.embedding_model_id
     AND (j.purge_all_embeddings OR (j.purge_local AND NOT em.is_external_provider))
   RETURNING j.id
)
UPDATE public.embedding_revocation_jobs j
   SET claimed_at=COALESCE(j.claimed_at,now()),
       processed_at=now(),
       attempts=j.attempts+1
 WHERE j.id IN (SELECT id FROM pending);
RESET ROLE;

DO $$
DECLARE
  v_local_count INTEGER;
  v_external_count INTEGER;
  v_processed INTEGER;
BEGIN
  SELECT count(*) INTO v_local_count
    FROM public.knowledge_chunk_embeddings kce
    JOIN public.embedding_models em ON em.id=kce.embedding_model_id
   WHERE em.is_external_provider=FALSE
     AND kce.chunk_id='40000000-0000-4000-8000-000000000001';
  SELECT count(*) INTO v_external_count
    FROM public.knowledge_chunk_embeddings kce
    JOIN public.embedding_models em ON em.id=kce.embedding_model_id
   WHERE em.is_external_provider=TRUE
     AND kce.chunk_id='40000000-0000-4000-8000-000000000001';
  SELECT count(*) INTO v_processed
    FROM public.embedding_revocation_jobs
   WHERE edition_id='20000000-0000-4000-8000-000000000001'
     AND rights_epoch=(
       SELECT rights_epoch FROM public.source_editions
        WHERE id='20000000-0000-4000-8000-000000000001'
     )
     AND purge_local=TRUE
     AND processed_at IS NOT NULL;

  IF v_local_count <> 0 OR v_external_count <> 1 OR v_processed <> 1 THEN
    RAISE EXCEPTION 'Service purge must remove only local vector and mark local job complete; local %, external %, processed %',
      v_local_count,v_external_count,v_processed;
  END IF;
END
$$;

-- Restore local permission and reinsert a synthetic local vector so the
-- independent external-right revocation is exercised separately.
UPDATE public.source_editions
   SET allow_local_embedding=TRUE
 WHERE id='20000000-0000-4000-8000-000000000001';

SET ROLE service_role;
INSERT INTO public.knowledge_chunk_embeddings (chunk_id,embedding_model_id,embedding)
VALUES (
  '40000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000101',
  '[0.4,0.5,0.6]'::vector
);
RESET ROLE;

DO $$
DECLARE
  before_epoch BIGINT;
  after_epoch BIGINT;
  job_id UUID;
  v_local BOOLEAN;
  v_external BOOLEAN;
  v_visible INTEGER;
BEGIN
  SELECT rights_epoch INTO before_epoch FROM public.source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';

  UPDATE public.source_editions
     SET allow_external_embedding_transmission=FALSE
   WHERE id='20000000-0000-4000-8000-000000000001';

  SELECT rights_epoch INTO after_epoch FROM public.source_editions
   WHERE id='20000000-0000-4000-8000-000000000001';

  IF after_epoch <> before_epoch+1 THEN
    RAISE EXCEPTION 'External embedding right revocation must increment rights_epoch exactly once';
  END IF;

  SELECT id,purge_local,purge_external INTO job_id,v_local,v_external
    FROM public.embedding_revocation_jobs
   WHERE edition_id='20000000-0000-4000-8000-000000000001'
     AND rights_epoch=after_epoch;

  IF job_id IS NULL OR v_local IS NOT FALSE OR v_external IS NOT TRUE THEN
    RAISE EXCEPTION 'External right revocation queue flags are incorrect';
  END IF;

  SELECT count(*) INTO v_visible FROM ai_readonly.v_approved_chunk_embeddings
   WHERE chunk_id='40000000-0000-4000-8000-000000000001';

  IF v_visible <> 1 THEN
    RAISE EXCEPTION 'Revoking external embedding right must immediately hide external vector and keep local vector; visible %',v_visible;
  END IF;
END
$$;

SET ROLE service_role;
WITH pending AS (
  SELECT * FROM public.embedding_revocation_jobs
   WHERE edition_id='20000000-0000-4000-8000-000000000001'
     AND purge_external=TRUE
     AND processed_at IS NULL
),
deleted AS (
  DELETE FROM public.knowledge_chunk_embeddings kce
   USING pending j, public.knowledge_chunks kc, public.knowledge_documents kd, public.embedding_models em
   WHERE kce.chunk_id=kc.id
     AND kc.document_id=kd.id AND kc.edition_id=kd.edition_id
     AND kd.edition_id=j.edition_id
     AND em.id=kce.embedding_model_id
     AND (j.purge_all_embeddings OR (j.purge_external AND em.is_external_provider))
   RETURNING j.id
)
UPDATE public.embedding_revocation_jobs j
   SET claimed_at=COALESCE(j.claimed_at,now()),
       processed_at=now(),
       attempts=j.attempts+1
 WHERE j.id IN (SELECT id FROM pending);
RESET ROLE;

DO $$
DECLARE
  v_local_count INTEGER;
  v_external_count INTEGER;
BEGIN
  SELECT count(*) INTO v_local_count
    FROM public.knowledge_chunk_embeddings kce
    JOIN public.embedding_models em ON em.id=kce.embedding_model_id
   WHERE em.is_external_provider=FALSE
     AND kce.chunk_id='40000000-0000-4000-8000-000000000001';
  SELECT count(*) INTO v_external_count
    FROM public.knowledge_chunk_embeddings kce
    JOIN public.embedding_models em ON em.id=kce.embedding_model_id
   WHERE em.is_external_provider=TRUE
     AND kce.chunk_id='40000000-0000-4000-8000-000000000001';
  IF v_local_count <> 1 OR v_external_count <> 0 THEN
    RAISE EXCEPTION 'Service purge must remove only external vector; local %, external %',v_local_count,v_external_count;
  END IF;
END
$$;

-- Reader and view-owner cannot query the internal revocation queue.
DO $$
BEGIN
  IF has_table_privilege('astroworld_ai_reader','public.embedding_revocation_jobs','SELECT')
     OR has_table_privilege('astroworld_ai_view_owner','public.embedding_revocation_jobs','SELECT') THEN
    RAISE EXCEPTION 'Revocation queue must remain service-only';
  END IF;
END
$$;

-- Registry retirement remains fail-closed after positive view tests.
UPDATE public.rule_registry_versions
   SET status='RETIRED'
 WHERE registry_name='FACT_SELECTOR' AND registry_version='1.0';

SET ROLE astroworld_ai_reader;
DO $$
DECLARE
  visible_rules INTEGER;
  visible_versions INTEGER;
BEGIN
  SELECT count(*) INTO visible_rules FROM ai_readonly.v_approved_rules;
  SELECT count(*) INTO visible_versions FROM ai_readonly.v_approved_rule_versions;
  IF visible_rules <> 0 OR visible_versions <> 0 THEN
    RAISE EXCEPTION 'Retiring a pinned registry must immediately hide existing approved rules; rules %, versions %',
      visible_rules,visible_versions;
  END IF;
END
$$;
RESET ROLE;

SELECT 'Phase 2.4 approved read views, roles and revocation assertions passed' AS result;
