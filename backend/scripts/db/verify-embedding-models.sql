\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    RAISE EXCEPTION 'pgvector extension is not installed';
  END IF;
  IF NOT (
    SELECT relrowsecurity AND relforcerowsecurity
      FROM pg_class
     WHERE oid = 'public.embedding_models'::regclass
  ) THEN
    RAISE EXCEPTION 'embedding_models must enable and force RLS';
  END IF;
  IF NOT (
    SELECT relrowsecurity AND relforcerowsecurity
      FROM pg_class
     WHERE oid = 'public.knowledge_chunk_embeddings'::regclass
  ) THEN
    RAISE EXCEPTION 'knowledge_chunk_embeddings must enable and force RLS';
  END IF;
  IF has_table_privilege('astroworld_ai_reader', 'public.embedding_models', 'SELECT')
     OR has_table_privilege('astroworld_ai_reader', 'public.knowledge_chunk_embeddings', 'SELECT') THEN
    RAISE EXCEPTION 'ai_reader must not query embedding base tables before Plan 2.4';
  END IF;
  IF has_table_privilege('astroworld_ai_view_owner', 'public.knowledge_chunk_embeddings', 'INSERT')
     OR has_table_privilege('astroworld_ai_view_owner', 'public.knowledge_chunk_embeddings', 'UPDATE')
     OR has_table_privilege('astroworld_ai_view_owner', 'public.knowledge_chunk_embeddings', 'DELETE') THEN
    RAISE EXCEPTION 'ai_view_owner must be SELECT-only on embedding base tables';
  END IF;
  IF has_table_privilege('service_role', 'public.embedding_model_approval_events', 'UPDATE')
     OR has_table_privilege('service_role', 'public.embedding_model_approval_events', 'DELETE') THEN
    RAISE EXCEPTION 'Approval events must be append-only for service_role';
  END IF;
END
$$;

-- Synthetic creator, independent governance reviewer, and ordinary user.
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES
  ('50000000-0000-4000-8000-000000000001', 'creator@test.invalid', '{}'::jsonb),
  ('50000000-0000-4000-8000-000000000002', 'governance@test.invalid', '{}'::jsonb),
  ('50000000-0000-4000-8000-000000000003', 'ordinary@test.invalid', '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- Grant the governance role only through the service-side role grant table.
SET ROLE service_role;
INSERT INTO public.editorial_role_grants (user_id, role, granted_by)
VALUES (
  '50000000-0000-4000-8000-000000000002',
  'ai_governance_admin',
  NULL
)
ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;
-- Make the first edition eligible for local embeddings only.
UPDATE public.source_editions
   SET allow_storage = TRUE,
       allow_extraction_transform = TRUE,
       allow_local_embedding = TRUE,
       allow_external_embedding_transmission = FALSE
 WHERE id = '20000000-0000-4000-8000-000000000001';

INSERT INTO public.embedding_models (
  id, provider, model_name, model_version, dimensions, distance_metric,
  is_external_provider, created_by
)
VALUES
  ('50000000-0000-4000-8000-000000000101', 'TEST_LOCAL', 'test-local-vector', 'v1', 3, 'COSINE', FALSE,
   '50000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000102', 'TEST_EXTERNAL', 'test-external-vector', 'v1', 3, 'L2', TRUE,
   '50000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000103', 'TEST_BAD_INDEX', 'test-bad-index-vector', 'v1', 3, 'COSINE', FALSE,
   '50000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000104', 'TEST_BAD_DIM', 'test-bad-dim-vector', 'v1', 4, 'COSINE', FALSE,
   '50000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000105', 'TEST_NO_INDEX', 'test-no-index-vector', 'v1', 3, 'COSINE', FALSE,
   '50000000-0000-4000-8000-000000000001');

-- An ordinary user without a governance grant cannot approve.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.embedding_model_approval_events (
      embedding_model_id, event_type, from_status, to_status, reviewer_id, rationale
    ) VALUES (
      '50000000-0000-4000-8000-000000000101',
      'APPROVED', 'DRAFT', 'APPROVED',
      '50000000-0000-4000-8000-000000000003',
      'Synthetic unauthorized reviewer attempt'
    );
    RAISE EXCEPTION 'Non-admin embedding approval unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;

-- A creator cannot approve their own model even if a grant is present.
SET ROLE service_role;
INSERT INTO public.editorial_role_grants (user_id, role, granted_by)
VALUES (
  '50000000-0000-4000-8000-000000000001',
  'platform_admin',
  NULL
)
ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;
RESET ROLE;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.embedding_model_approval_events (
      embedding_model_id, event_type, from_status, to_status, reviewer_id, rationale
    ) VALUES (
      '50000000-0000-4000-8000-000000000101',
      'APPROVED', 'DRAFT', 'APPROVED',
      '50000000-0000-4000-8000-000000000001',
      'Synthetic self-approval attempt'
    );
    RAISE EXCEPTION 'Creator self-approval unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;

-- A draft model cannot be inserted as already approved/active.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.embedding_models (
      provider, model_name, model_version, dimensions, distance_metric,
      is_external_provider, approval_status, is_active, created_by,
      approved_by, approved_at, hnsw_index_name
    ) VALUES (
      'TEST_BYPASS', 'test-bypass-model', 'v1', 3, 'COSINE',
      FALSE, 'APPROVED', TRUE,
      '50000000-0000-4000-8000-000000000001',
      '50000000-0000-4000-8000-000000000002',
      now(), 'invented_hnsw_index'
    );
    RAISE EXCEPTION 'Pre-approved model registration unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$$;

-- Approve local, external and negative-test models by an independent admin.
SET ROLE service_role;
BEGIN;
INSERT INTO public.embedding_model_approval_events (
  embedding_model_id, event_type, from_status, to_status, reviewer_id, rationale
) VALUES
  ('50000000-0000-4000-8000-000000000101', 'APPROVED', 'DRAFT', 'APPROVED',
   '50000000-0000-4000-8000-000000000002', 'Synthetic local model approval'),
  ('50000000-0000-4000-8000-000000000102', 'APPROVED', 'DRAFT', 'APPROVED',
   '50000000-0000-4000-8000-000000000002', 'Synthetic external model approval'),
  ('50000000-0000-4000-8000-000000000103', 'APPROVED', 'DRAFT', 'APPROVED',
   '50000000-0000-4000-8000-000000000002', 'Synthetic bad-index model approval'),
  ('50000000-0000-4000-8000-000000000104', 'APPROVED', 'DRAFT', 'APPROVED',
   '50000000-0000-4000-8000-000000000002', 'Synthetic bad-dimension model approval'),
  ('50000000-0000-4000-8000-000000000105', 'APPROVED', 'DRAFT', 'APPROVED',
   '50000000-0000-4000-8000-000000000002', 'Synthetic missing-index model approval');

UPDATE public.embedding_models
   SET approval_status = 'APPROVED'
 WHERE id IN (
   '50000000-0000-4000-8000-000000000101',
   '50000000-0000-4000-8000-000000000102',
   '50000000-0000-4000-8000-000000000103',
   '50000000-0000-4000-8000-000000000104',
   '50000000-0000-4000-8000-000000000105'
 );
COMMIT;
RESET ROLE;

-- Model-specific partial HNSW indexes. Dimensions and operator classes are
-- selected from each synthetic model's registry values, not a global constant.
CREATE INDEX embedding_hnsw_local_cosine_idx
  ON public.knowledge_chunk_embeddings
  USING hnsw ((embedding::vector(3)) vector_cosine_ops)
  WHERE embedding_model_id = '50000000-0000-4000-8000-000000000101'::uuid;

CREATE INDEX embedding_hnsw_external_l2_idx
  ON public.knowledge_chunk_embeddings
  USING hnsw ((embedding::vector(3)) vector_l2_ops)
  WHERE embedding_model_id = '50000000-0000-4000-8000-000000000102'::uuid;

CREATE INDEX embedding_hnsw_wrong_metric_idx
  ON public.knowledge_chunk_embeddings
  USING hnsw ((embedding::vector(3)) vector_l2_ops)
  WHERE embedding_model_id = '50000000-0000-4000-8000-000000000103'::uuid;

CREATE INDEX embedding_hnsw_bad_dimension_idx
  ON public.knowledge_chunk_embeddings
  USING hnsw ((embedding::vector(3)) vector_cosine_ops)
  WHERE embedding_model_id = '50000000-0000-4000-8000-000000000104'::uuid;

-- Set the expected index names before activating the models.
SET ROLE service_role;
UPDATE public.embedding_models
   SET hnsw_index_name = 'embedding_hnsw_local_cosine_idx'
 WHERE id = '50000000-0000-4000-8000-000000000101';
UPDATE public.embedding_models
   SET hnsw_index_name = 'embedding_hnsw_external_l2_idx'
 WHERE id = '50000000-0000-4000-8000-000000000102';
UPDATE public.embedding_models
   SET hnsw_index_name = 'embedding_hnsw_wrong_metric_idx'
 WHERE id = '50000000-0000-4000-8000-000000000103';
UPDATE public.embedding_models
   SET hnsw_index_name = 'embedding_hnsw_bad_dimension_idx'
 WHERE id = '50000000-0000-4000-8000-000000000104';

-- Activate correctly indexed local/external models.
BEGIN;
INSERT INTO public.embedding_model_approval_events (
  embedding_model_id, event_type, from_status, to_status, reviewer_id, rationale
) VALUES
  ('50000000-0000-4000-8000-000000000101', 'ACTIVATED', 'APPROVED', 'APPROVED',
   '50000000-0000-4000-8000-000000000002', 'Synthetic local model activation'),
  ('50000000-0000-4000-8000-000000000102', 'ACTIVATED', 'APPROVED', 'APPROVED',
   '50000000-0000-4000-8000-000000000002', 'Synthetic external model activation');
UPDATE public.embedding_models
   SET is_active = TRUE
 WHERE id IN (
   '50000000-0000-4000-8000-000000000101',
   '50000000-0000-4000-8000-000000000102'
 );
COMMIT;
RESET ROLE;

-- Activation with no registered HNSW index must fail closed.
SET ROLE service_role;
DO $$
BEGIN
  BEGIN
    INSERT INTO public.embedding_model_approval_events (
      embedding_model_id, event_type, from_status, to_status, reviewer_id, rationale
    ) VALUES (
      '50000000-0000-4000-8000-000000000105', 'ACTIVATED', 'APPROVED', 'APPROVED',
      '50000000-0000-4000-8000-000000000002', 'Missing HNSW index test'
    );
    UPDATE public.embedding_models SET is_active = TRUE
     WHERE id = '50000000-0000-4000-8000-000000000105';
    RAISE EXCEPTION 'Model without HNSW index unexpectedly activated';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$$;
RESET ROLE;

-- Activation with a wrong opclass or dimensions must fail closed.
SET ROLE service_role;
DO $$
BEGIN
  BEGIN
    INSERT INTO public.embedding_model_approval_events (
      embedding_model_id, event_type, from_status, to_status, reviewer_id, rationale
    ) VALUES (
      '50000000-0000-4000-8000-000000000103', 'ACTIVATED', 'APPROVED', 'APPROVED',
      '50000000-0000-4000-8000-000000000002', 'Wrong operator-class index test'
    );
    UPDATE public.embedding_models SET is_active = TRUE
     WHERE id = '50000000-0000-4000-8000-000000000103';
    RAISE EXCEPTION 'Wrong operator-class HNSW index unexpectedly activated';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.embedding_model_approval_events (
      embedding_model_id, event_type, from_status, to_status, reviewer_id, rationale
    ) VALUES (
      '50000000-0000-4000-8000-000000000104', 'ACTIVATED', 'APPROVED', 'APPROVED',
      '50000000-0000-4000-8000-000000000002', 'Wrong dimension index test'
    );
    UPDATE public.embedding_models SET is_active = TRUE
     WHERE id = '50000000-0000-4000-8000-000000000104';
    RAISE EXCEPTION 'Wrong dimension HNSW index unexpectedly activated';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$$;
RESET ROLE;

-- Vectors require exact dimensions and the specific source right.
SET ROLE service_role;
INSERT INTO public.knowledge_chunk_embeddings (
  chunk_id, embedding_model_id, embedding
) VALUES (
  '40000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000101',
  '[0.1,0.2,0.3]'::vector
);

DO $$
BEGIN
  BEGIN
    INSERT INTO public.knowledge_chunk_embeddings (
      chunk_id, embedding_model_id, embedding
    ) VALUES (
      '40000000-0000-4000-8000-000000000001',
      '50000000-0000-4000-8000-000000000101',
      '[0.1,0.2]'::vector
    );
    RAISE EXCEPTION 'Vector with wrong dimensions unexpectedly stored';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.knowledge_chunk_embeddings (
      chunk_id, embedding_model_id, embedding
    ) VALUES (
      '40000000-0000-4000-8000-000000000001',
      '50000000-0000-4000-8000-000000000102',
      '[0.1,0.2,0.3]'::vector
    );
    RAISE EXCEPTION 'External embedding stored without external transmission right';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;

-- Allow external transmission explicitly; now and only now can the external
-- model's synthetic vector be persisted.
UPDATE public.source_editions
   SET allow_external_embedding_transmission = TRUE
 WHERE id = '20000000-0000-4000-8000-000000000001';

INSERT INTO public.knowledge_chunk_embeddings (
  chunk_id, embedding_model_id, embedding
) VALUES (
  '40000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000102',
  '[0.3,0.2,0.1]'::vector
);
RESET ROLE;

-- View-owner sees both vectors while both distinct provider rights are active.
SET ROLE astroworld_ai_view_owner;
DO $$
DECLARE
  visible_models INTEGER;
  visible_vectors INTEGER;
BEGIN
  SELECT count(*) INTO visible_models
    FROM public.embedding_models
   WHERE approval_status = 'APPROVED' AND is_active;
  SELECT count(*) INTO visible_vectors FROM public.knowledge_chunk_embeddings;

  IF visible_models <> 2 THEN
    RAISE EXCEPTION 'Expected 2 approved active models, got %', visible_models;
  END IF;
  IF visible_vectors <> 2 THEN
    RAISE EXCEPTION 'Expected 2 licensed vectors with provider rights, got %', visible_vectors;
  END IF;

  BEGIN
    DELETE FROM public.knowledge_chunk_embeddings;
    RAISE EXCEPTION 'View-owner unexpectedly deleted a vector';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;
RESET ROLE;

-- Revocation hides vectors immediately, while immutable/purge work is deferred
-- to the dedicated Phase 2.4 revocation job.
UPDATE public.source_editions
   SET allow_local_embedding = FALSE
 WHERE id = '20000000-0000-4000-8000-000000000001';

SET ROLE astroworld_ai_view_owner;
DO $$
DECLARE
  visible_vectors INTEGER;
BEGIN
  SELECT count(*) INTO visible_vectors FROM public.knowledge_chunk_embeddings;
  IF visible_vectors <> 1 THEN
    RAISE EXCEPTION 'Revoking local embedding right must immediately hide local vector; visible=%', visible_vectors;
  END IF;
END
$$;
RESET ROLE;

UPDATE public.source_editions
   SET allow_external_embedding_transmission = FALSE
 WHERE id = '20000000-0000-4000-8000-000000000001';

SET ROLE astroworld_ai_view_owner;
DO $$
DECLARE
  visible_vectors INTEGER;
BEGIN
  SELECT count(*) INTO visible_vectors FROM public.knowledge_chunk_embeddings;
  IF visible_vectors <> 0 THEN
    RAISE EXCEPTION 'Revoking external embedding right must immediately hide external vector; visible=%', visible_vectors;
  END IF;
END
$$;
RESET ROLE;

-- Physical vectors remain stored until the future rights-revocation purge job.
DO $$
BEGIN
  IF (SELECT count(*) FROM public.knowledge_chunk_embeddings) <> 2 THEN
    RAISE EXCEPTION 'Rights revocation should hide vectors without silently deleting physical records in this plan';
  END IF;
END
$$;

SELECT 'Phase 2.2 embedding model/vector governance assertions passed' AS result;
