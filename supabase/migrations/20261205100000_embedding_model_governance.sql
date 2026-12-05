BEGIN;

-- pgvector is installed in the PostgreSQL 16/pgvector CI service and in the
-- production Supabase project before this migration is enabled.
CREATE EXTENSION IF NOT EXISTS vector;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'astroworld_table_owner')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'astroworld_ai_view_owner')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'astroworld_ai_reader') THEN
    RAISE EXCEPTION 'Phase 2.1 database roles must exist before embedding governance migration';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- Server-managed editorial authority. A user has at most one current role;
-- grants are never read from client-supplied reviewer_role values.
-- ---------------------------------------------------------------------------
CREATE TABLE public.editorial_role_grants (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  granted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT editorial_role_grants_role_check CHECK (
    role IN ('astrology_editor', 'ai_governance_admin', 'platform_admin')
  )
);

-- ---------------------------------------------------------------------------
-- Provider-neutral embedding model registry.
-- Vector dimensions are explicit and limited to the pgvector vector type's
-- supported HNSW dimension range. No concrete provider/model is preselected.
-- ---------------------------------------------------------------------------
CREATE TABLE public.embedding_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  model_name TEXT NOT NULL,
  model_version TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  distance_metric TEXT NOT NULL,
  is_external_provider BOOLEAN NOT NULL DEFAULT FALSE,
  approval_status TEXT NOT NULL DEFAULT 'DRAFT',
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  hnsw_index_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT embedding_models_provider_nonempty CHECK (btrim(provider) <> ''),
  CONSTRAINT embedding_models_name_nonempty CHECK (btrim(model_name) <> ''),
  CONSTRAINT embedding_models_version_nonempty CHECK (btrim(model_version) <> ''),
  CONSTRAINT embedding_models_dimensions_check CHECK (dimensions BETWEEN 1 AND 2000),
  CONSTRAINT embedding_models_distance_metric_check CHECK (
    distance_metric IN ('COSINE', 'L2', 'INNER_PRODUCT')
  ),
  CONSTRAINT embedding_models_approval_status_check CHECK (
    approval_status IN ('DRAFT', 'APPROVED', 'DEPRECATED')
  ),
  CONSTRAINT embedding_models_hnsw_index_name_check CHECK (
    hnsw_index_name IS NULL OR hnsw_index_name ~ '^[a-z][a-z0-9_]{0,62}$'
  ),
  CONSTRAINT embedding_models_active_approved_check CHECK (
    NOT is_active OR (approval_status = 'APPROVED' AND hnsw_index_name IS NOT NULL)
  ),
  CONSTRAINT embedding_models_approval_metadata_check CHECK (
    (
      approval_status = 'DRAFT'
      AND approved_by IS NULL
      AND approved_at IS NULL
      AND is_active = FALSE
    )
    OR
    (
      approval_status IN ('APPROVED', 'DEPRECATED')
      AND approved_by IS NOT NULL
      AND approved_at IS NOT NULL
      AND approved_by <> created_by
      AND (approval_status <> 'DEPRECATED' OR is_active = FALSE)
    )
  ),
  CONSTRAINT embedding_models_provider_version_unique
    UNIQUE (provider, model_name, model_version)
);

CREATE TABLE public.embedding_model_approval_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  embedding_model_id UUID NOT NULL REFERENCES public.embedding_models(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  rationale TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT embedding_model_events_type_check CHECK (
    event_type IN ('APPROVED', 'ACTIVATED', 'DEACTIVATED', 'DEPRECATED')
  ),
  CONSTRAINT embedding_model_events_from_status_check CHECK (
    from_status IN ('DRAFT', 'APPROVED', 'DEPRECATED')
  ),
  CONSTRAINT embedding_model_events_to_status_check CHECK (
    to_status IN ('DRAFT', 'APPROVED', 'DEPRECATED')
  ),
  CONSTRAINT embedding_model_events_rationale_nonempty CHECK (btrim(rationale) <> '')
);

-- A model's embeddings live in one vector space per registered model.
-- The untyped vector column supports multiple model dimensions in one table.
CREATE TABLE public.knowledge_chunk_embeddings (
  chunk_id UUID NOT NULL REFERENCES public.knowledge_chunks(id) ON DELETE CASCADE,
  embedding_model_id UUID NOT NULL REFERENCES public.embedding_models(id) ON DELETE RESTRICT,
  embedding vector NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chunk_id, embedding_model_id)
);

-- ---------------------------------------------------------------------------
-- Ownership, grants and forced RLS.
-- ---------------------------------------------------------------------------
ALTER TABLE public.editorial_role_grants OWNER TO astroworld_table_owner;
ALTER TABLE public.embedding_models OWNER TO astroworld_table_owner;
ALTER TABLE public.embedding_model_approval_events OWNER TO astroworld_table_owner;
ALTER TABLE public.knowledge_chunk_embeddings OWNER TO astroworld_table_owner;

REVOKE ALL ON TABLE
  public.editorial_role_grants,
  public.embedding_models,
  public.embedding_model_approval_events,
  public.knowledge_chunk_embeddings
FROM PUBLIC, anon, authenticated, astroworld_ai_reader;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.editorial_role_grants TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.embedding_models TO service_role;
GRANT SELECT, INSERT ON TABLE public.embedding_model_approval_events TO service_role;
GRANT SELECT, INSERT, DELETE ON TABLE public.knowledge_chunk_embeddings TO service_role;

GRANT SELECT ON TABLE public.embedding_models TO astroworld_ai_view_owner;
GRANT SELECT ON TABLE public.knowledge_chunk_embeddings TO astroworld_ai_view_owner;

ALTER TABLE public.editorial_role_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.editorial_role_grants FORCE ROW LEVEL SECURITY;
ALTER TABLE public.embedding_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.embedding_models FORCE ROW LEVEL SECURITY;
ALTER TABLE public.embedding_model_approval_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.embedding_model_approval_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunk_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunk_embeddings FORCE ROW LEVEL SECURITY;

CREATE POLICY embedding_models_view_owner_select
ON public.embedding_models
FOR SELECT TO astroworld_ai_view_owner
USING (approval_status = 'APPROVED' AND is_active = TRUE);

CREATE POLICY knowledge_chunk_embeddings_view_owner_select
ON public.knowledge_chunk_embeddings
FOR SELECT TO astroworld_ai_view_owner
USING (
  EXISTS (
    SELECT 1
      FROM public.embedding_models em
      JOIN public.knowledge_chunks kc ON kc.id = knowledge_chunk_embeddings.chunk_id
      JOIN public.knowledge_documents kd
        ON kd.id = kc.document_id AND kd.edition_id = kc.edition_id
      JOIN public.source_editions se ON se.id = kd.edition_id
     WHERE em.id = knowledge_chunk_embeddings.embedding_model_id
       AND em.approval_status = 'APPROVED'
       AND em.is_active = TRUE
       AND kc.approval_status = 'APPROVED'
       AND COALESCE(se.allow_commercial_use, FALSE)
       AND COALESCE(se.allow_retrieval, FALSE)
       AND NULLIF(btrim(se.license_evidence_ref), '') IS NOT NULL
       AND se.license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')
       AND (se.effective_from IS NULL OR se.effective_from <= CURRENT_DATE)
       AND (se.expires_at IS NULL OR se.expires_at > CURRENT_DATE)
       AND (
         (em.is_external_provider = FALSE AND COALESCE(se.allow_local_embedding, FALSE))
         OR
         (em.is_external_provider = TRUE AND COALESCE(se.allow_external_embedding_transmission, FALSE))
       )
  )
);

-- ---------------------------------------------------------------------------
-- Event governance. Reviewers are resolved only through server-managed grants.
-- The event must be written before the model transition in the same transaction.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.require_embedding_model_draft_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.approval_status <> 'DRAFT'
     OR NEW.is_active IS TRUE
     OR NEW.approved_by IS NOT NULL
     OR NEW.approved_at IS NOT NULL
     OR NEW.hnsw_index_name IS NOT NULL THEN
    RAISE EXCEPTION 'Embedding models must be registered as inactive DRAFT rows with no approval metadata'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_embedding_model_approval_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  creator UUID;
  reviewer_role TEXT;
  current_status TEXT;
  currently_active BOOLEAN;
BEGIN
  SELECT created_by, approval_status, is_active
    INTO creator, current_status, currently_active
    FROM public.embedding_models
   WHERE id = NEW.embedding_model_id
   FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embedding model does not exist' USING ERRCODE = '23503';
  END IF;

  IF NEW.reviewer_id = creator THEN
    RAISE EXCEPTION 'Embedding model creator cannot approve or activate their own model'
      USING ERRCODE = '42501';
  END IF;

  SELECT role INTO reviewer_role
    FROM public.editorial_role_grants
   WHERE user_id = NEW.reviewer_id;

  IF reviewer_role IS NULL OR reviewer_role NOT IN ('ai_governance_admin', 'platform_admin') THEN
    RAISE EXCEPTION 'Reviewer lacks embedding model governance authority'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.created_at IS DISTINCT FROM transaction_timestamp() THEN
    RAISE EXCEPTION 'Approval event timestamp must be server generated'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.event_type = 'APPROVED'
     AND NOT (
       current_status = 'DRAFT'
       AND currently_active = FALSE
       AND NEW.from_status = 'DRAFT'
       AND NEW.to_status = 'APPROVED'
     ) THEN
    RAISE EXCEPTION 'Invalid model approval transition' USING ERRCODE = '23514';
  ELSIF NEW.event_type = 'ACTIVATED'
     AND NOT (
       current_status = 'APPROVED'
       AND currently_active = FALSE
       AND NEW.from_status = 'APPROVED'
       AND NEW.to_status = 'APPROVED'
     ) THEN
    RAISE EXCEPTION 'Invalid model activation transition' USING ERRCODE = '23514';
  ELSIF NEW.event_type = 'DEACTIVATED'
     AND NOT (
       current_status = 'APPROVED'
       AND currently_active = TRUE
       AND NEW.from_status = 'APPROVED'
       AND NEW.to_status = 'APPROVED'
     ) THEN
    RAISE EXCEPTION 'Invalid model deactivation transition' USING ERRCODE = '23514';
  ELSIF NEW.event_type = 'DEPRECATED'
     AND NOT (
       current_status = 'APPROVED'
       AND NEW.from_status = 'APPROVED'
       AND NEW.to_status = 'DEPRECATED'
     ) THEN
    RAISE EXCEPTION 'Invalid model deprecation transition' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_embedding_model_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  expected_event_type TEXT;
  event_row RECORD;
  index_row RECORD;
  expected_opclass TEXT;
  expected_dimension TEXT;
BEGIN
  IF NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.model_name IS DISTINCT FROM OLD.model_name
     OR NEW.model_version IS DISTINCT FROM OLD.model_version
     OR NEW.dimensions IS DISTINCT FROM OLD.dimensions
     OR NEW.distance_metric IS DISTINCT FROM OLD.distance_metric
     OR NEW.is_external_provider IS DISTINCT FROM OLD.is_external_provider
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Registered embedding model identity is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    IF NEW.approval_status = 'APPROVED'
       AND OLD.approval_status = 'DRAFT' THEN
      expected_event_type := 'APPROVED';
    ELSIF NEW.approval_status = 'APPROVED'
       AND OLD.approval_status = 'APPROVED'
       AND NEW.is_active = TRUE
       AND OLD.is_active = FALSE THEN
      expected_event_type := 'ACTIVATED';
    ELSIF NEW.approval_status = 'APPROVED'
       AND OLD.approval_status = 'APPROVED'
       AND NEW.is_active = FALSE
       AND OLD.is_active = TRUE THEN
      expected_event_type := 'DEACTIVATED';
    ELSIF NEW.approval_status = 'DEPRECATED'
       AND OLD.approval_status = 'APPROVED'
       AND NEW.is_active = FALSE THEN
      expected_event_type := 'DEPRECATED';
    ELSE
      RAISE EXCEPTION 'Unsupported embedding model status transition'
        USING ERRCODE = '23514';
    END IF;

    SELECT *
      INTO event_row
      FROM public.embedding_model_approval_events
     WHERE embedding_model_id = OLD.id
       AND event_type = expected_event_type
       AND from_status = OLD.approval_status
       AND to_status = NEW.approval_status
       AND created_at = transaction_timestamp()
     ORDER BY created_at DESC
     LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'A matching approval event is required in the same transaction'
        USING ERRCODE = '42501';
    END IF;

    IF expected_event_type = 'APPROVED' THEN
      NEW.approved_by := event_row.reviewer_id;
      NEW.approved_at := event_row.created_at;
    END IF;

    IF expected_event_type = 'ACTIVATED' THEN
      IF NEW.hnsw_index_name IS NULL THEN
        RAISE EXCEPTION 'An active embedding model requires a model-specific HNSW index'
          USING ERRCODE = '23514';
      END IF;

      SELECT
        am.amname,
        pg_catalog.pg_get_indexdef(i.indexrelid) AS index_definition,
        pg_catalog.pg_get_expr(i.indpred, i.indrelid) AS index_predicate,
        i.indisvalid,
        i.indisready
      INTO index_row
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class idx ON idx.oid = i.indexrelid
      JOIN pg_catalog.pg_namespace ns ON ns.oid = idx.relnamespace
      JOIN pg_catalog.pg_am am ON am.oid = idx.relam
      WHERE i.indrelid = 'public.knowledge_chunk_embeddings'::regclass
        AND ns.nspname = 'public'
        AND idx.relname = NEW.hnsw_index_name;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'The registered model HNSW index is missing'
          USING ERRCODE = '23514';
      END IF;
      IF index_row.amname <> 'hnsw'
         OR NOT index_row.indisvalid OR NOT index_row.indisready THEN
        RAISE EXCEPTION 'The registered model HNSW index is invalid or not ready'
          USING ERRCODE = '23514';
      END IF;

      expected_dimension := 'vector(' || NEW.dimensions::TEXT || ')';
      expected_opclass := CASE NEW.distance_metric
        WHEN 'COSINE' THEN 'vector_cosine_ops'
        WHEN 'L2' THEN 'vector_l2_ops'
        WHEN 'INNER_PRODUCT' THEN 'vector_ip_ops'
      END;

      IF position(expected_dimension IN lower(index_row.index_definition)) = 0
         OR position(expected_opclass IN lower(index_row.index_definition)) = 0
         OR index_row.index_predicate IS NULL
         OR position('embedding_model_id' IN lower(index_row.index_predicate)) = 0
         OR position(lower(NEW.id::TEXT) IN lower(index_row.index_predicate)) = 0 THEN
        RAISE EXCEPTION 'HNSW index must match the model dimensions, distance metric and model-ID predicate'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    IF expected_event_type <> 'APPROVED' THEN
      NEW.approved_by := OLD.approved_by;
      NEW.approved_at := OLD.approved_at;
    END IF;
  ELSE
    IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'Approval metadata can change only through a governed status transition'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF OLD.is_active AND NEW.hnsw_index_name IS DISTINCT FROM OLD.hnsw_index_name THEN
    RAISE EXCEPTION 'Deactivate a model before changing its HNSW index'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_embedding_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Embedding model approval events are append-only'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_embedding_vector_write()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  model_row RECORD;
  source_row RECORD;
BEGIN
  SELECT id, dimensions, is_external_provider, approval_status, is_active
    INTO model_row
    FROM public.embedding_models
   WHERE id = NEW.embedding_model_id
   FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embedding model does not exist'
      USING ERRCODE = '42501';
  END IF;
  IF model_row.approval_status <> 'APPROVED'
     OR model_row.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'Vectors can be stored only for an approved active model'
      USING ERRCODE = '42501';
  END IF;

  IF vector_dims(NEW.embedding) <> model_row.dimensions THEN
    RAISE EXCEPTION 'Embedding dimension does not match the registered model'
      USING ERRCODE = '23514';
  END IF;

  SELECT
    kc.approval_status,
    se.allow_storage,
    se.allow_extraction_transform,
    se.allow_commercial_use,
    se.allow_retrieval,
    se.allow_local_embedding,
    se.allow_external_embedding_transmission,
    se.license_status,
    se.license_evidence_ref,
    se.effective_from,
    se.expires_at
  INTO source_row
  FROM public.knowledge_chunks kc
  JOIN public.knowledge_documents kd
    ON kd.id = kc.document_id AND kd.edition_id = kc.edition_id
  JOIN public.source_editions se ON se.id = kd.edition_id
  WHERE kc.id = NEW.chunk_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Knowledge chunk or source lineage does not exist'
      USING ERRCODE = '42501';
  END IF;
  IF source_row.approval_status <> 'APPROVED' THEN
    RAISE EXCEPTION 'Embeddings require an approved knowledge chunk'
      USING ERRCODE = '42501';
  END IF;

  IF NOT COALESCE(source_row.allow_storage, FALSE)
     OR NOT COALESCE(source_row.allow_extraction_transform, FALSE)
     OR NOT COALESCE(source_row.allow_commercial_use, FALSE)
     OR NOT COALESCE(source_row.allow_retrieval, FALSE)
     OR source_row.license_status NOT IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')
     OR NULLIF(btrim(source_row.license_evidence_ref), '') IS NULL
     OR (source_row.effective_from IS NOT NULL AND source_row.effective_from > CURRENT_DATE)
     OR (source_row.expires_at IS NOT NULL AND source_row.expires_at <= CURRENT_DATE) THEN
    RAISE EXCEPTION 'Source edition rights or license do not permit embedding storage'
      USING ERRCODE = '42501';
  END IF;

  IF model_row.is_external_provider
     AND NOT COALESCE(source_row.allow_external_embedding_transmission, FALSE) THEN
    RAISE EXCEPTION 'External embedding transmission is not permitted for this source edition'
      USING ERRCODE = '42501';
  ELSIF NOT model_row.is_external_provider
     AND NOT COALESCE(source_row.allow_local_embedding, FALSE) THEN
    RAISE EXCEPTION 'Local embedding is not permitted for this source edition'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER editorial_role_grants_updated_at
BEFORE UPDATE ON public.editorial_role_grants
FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

CREATE TRIGGER embedding_models_updated_at
BEFORE UPDATE ON public.embedding_models
FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

CREATE TRIGGER embedding_model_initial_state
BEFORE INSERT ON public.embedding_models
FOR EACH ROW EXECUTE FUNCTION public.require_embedding_model_draft_registration();

CREATE TRIGGER embedding_model_event_validate
BEFORE INSERT ON public.embedding_model_approval_events
FOR EACH ROW EXECUTE FUNCTION public.validate_embedding_model_approval_event();

CREATE TRIGGER embedding_model_event_append_only
BEFORE UPDATE OR DELETE ON public.embedding_model_approval_events
FOR EACH ROW EXECUTE FUNCTION public.reject_embedding_event_mutation();

CREATE TRIGGER embedding_model_transition_validate
BEFORE UPDATE ON public.embedding_models
FOR EACH ROW EXECUTE FUNCTION public.enforce_embedding_model_transition();

CREATE TRIGGER knowledge_chunk_embedding_validate
BEFORE INSERT OR UPDATE ON public.knowledge_chunk_embeddings
FOR EACH ROW EXECUTE FUNCTION public.enforce_embedding_vector_write();

CREATE INDEX editorial_role_grants_role_user_idx
  ON public.editorial_role_grants (role, user_id);
CREATE INDEX embedding_models_approval_active_idx
  ON public.embedding_models (approval_status, is_active);
CREATE INDEX embedding_model_events_model_created_idx
  ON public.embedding_model_approval_events (embedding_model_id, created_at DESC);
CREATE INDEX knowledge_chunk_embeddings_model_chunk_idx
  ON public.knowledge_chunk_embeddings (embedding_model_id, chunk_id);

NOTIFY pgrst, 'reload schema';

COMMIT;
