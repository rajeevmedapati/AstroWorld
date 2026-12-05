BEGIN;

-- ---------------------------------------------------------------------------
-- Role boundary: separate table ownership, view execution and future AI login.
-- Supabase-provided anon/authenticated/service_role roles must already exist.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  role_name TEXT;
  role_row RECORD;
BEGIN
  FOREACH role_name IN ARRAY ARRAY[
    'astroworld_table_owner',
    'astroworld_ai_view_owner',
    'astroworld_ai_reader'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
        role_name
      );
    END IF;

    SELECT rolcanlogin, rolsuper, rolbypassrls
      INTO role_row
      FROM pg_catalog.pg_roles
     WHERE rolname = role_name;

    IF role_row.rolcanlogin OR role_row.rolsuper OR role_row.rolbypassrls THEN
      RAISE EXCEPTION 'Role % violates the AstroWorld non-login/NOSUPERUSER/NOBYPASSRLS contract', role_name;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION 'Supabase anon, authenticated and service_role roles must exist before this migration';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO astroworld_ai_view_owner;
GRANT USAGE, CREATE ON SCHEMA public TO astroworld_table_owner;

-- ---------------------------------------------------------------------------
-- Knowledge source registry.
-- ---------------------------------------------------------------------------
CREATE TABLE public.knowledge_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  sanskrit_title TEXT,
  author_or_sage TEXT,
  tradition TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_sources_slug_format
    CHECK (slug ~ '^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$'),
  CONSTRAINT knowledge_sources_title_nonempty
    CHECK (btrim(title) <> ''),
  CONSTRAINT knowledge_sources_tradition_nonempty
    CHECK (btrim(tradition) <> '')
);

-- Edition metadata carries eight independent rights. No right implies another.
CREATE TABLE public.source_editions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES public.knowledge_sources(id) ON DELETE RESTRICT,
  edition_key TEXT NOT NULL,
  edition_label TEXT NOT NULL,
  publisher TEXT,
  publication_year SMALLINT,
  isbn TEXT,
  language_code TEXT NOT NULL DEFAULT 'sa',
  license_status TEXT NOT NULL DEFAULT 'RESTRICTED',
  license_evidence_ref TEXT,
  restrictions_notes TEXT,
  territory_scope TEXT,
  effective_from DATE,
  expires_at DATE,
  next_review_at DATE,
  allow_storage BOOLEAN NOT NULL DEFAULT FALSE,
  allow_extraction_transform BOOLEAN NOT NULL DEFAULT FALSE,
  allow_local_embedding BOOLEAN NOT NULL DEFAULT FALSE,
  allow_external_embedding_transmission BOOLEAN NOT NULL DEFAULT FALSE,
  allow_retrieval BOOLEAN NOT NULL DEFAULT FALSE,
  allow_external_llm_transmission BOOLEAN NOT NULL DEFAULT FALSE,
  allow_verbatim_quote BOOLEAN NOT NULL DEFAULT FALSE,
  allow_commercial_use BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT source_editions_status_check CHECK (
    license_status IN ('PUBLIC_DOMAIN_VERIFIED', 'LICENSED', 'RESTRICTED', 'REVOKED')
  ),
  CONSTRAINT source_editions_key_nonempty CHECK (btrim(edition_key) <> ''),
  CONSTRAINT source_editions_label_nonempty CHECK (btrim(edition_label) <> ''),
  CONSTRAINT source_editions_evidence_nonempty CHECK (
    license_evidence_ref IS NULL OR btrim(license_evidence_ref) <> ''
  ),
  CONSTRAINT source_editions_date_order CHECK (
    effective_from IS NULL OR expires_at IS NULL OR expires_at > effective_from
  ),
  CONSTRAINT source_editions_unique_key UNIQUE (source_id, edition_key),
  CONSTRAINT source_editions_id_source_unique UNIQUE (id, source_id)
);

-- A document is an immutable ingested representation of one source edition.
CREATE TABLE public.knowledge_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id UUID NOT NULL REFERENCES public.source_editions(id) ON DELETE RESTRICT,
  document_key TEXT NOT NULL,
  document_title TEXT,
  source_uri TEXT,
  checksum_sha256 TEXT NOT NULL,
  ingestion_status TEXT NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_documents_key_nonempty CHECK (btrim(document_key) <> ''),
  CONSTRAINT knowledge_documents_checksum CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT knowledge_documents_status_check CHECK (
    ingestion_status IN ('DRAFT', 'PENDING', 'INGESTED', 'REJECTED')
  ),
  CONSTRAINT knowledge_documents_unique_key UNIQUE (edition_id, document_key),
  CONSTRAINT knowledge_documents_id_edition_unique UNIQUE (id, edition_id)
);

-- Chunks are edition-bound and approval-gated. Embeddings are a later plan.
CREATE TABLE public.knowledge_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL,
  edition_id UUID NOT NULL,
  chapter TEXT,
  verse_ref TEXT,
  page_number INTEGER,
  section_path TEXT,
  chunk_text TEXT NOT NULL,
  token_count INTEGER NOT NULL,
  content_hash_sha256 TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'DRAFT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_chunks_document_edition_fk
    FOREIGN KEY (document_id, edition_id)
    REFERENCES public.knowledge_documents(id, edition_id)
    ON DELETE CASCADE,
  CONSTRAINT knowledge_chunks_text_nonempty CHECK (
    btrim(chunk_text) <> '' AND length(chunk_text) <= 50000
  ),
  CONSTRAINT knowledge_chunks_token_count CHECK (token_count BETWEEN 1 AND 65536),
  CONSTRAINT knowledge_chunks_content_hash CHECK (
    content_hash_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT knowledge_chunks_page_positive CHECK (
    page_number IS NULL OR page_number > 0
  ),
  CONSTRAINT knowledge_chunks_status_check CHECK (
    approval_status IN ('DRAFT', 'APPROVED', 'ARCHIVED')
  )
);

-- ---------------------------------------------------------------------------
-- Ownership and minimum grants.
-- ---------------------------------------------------------------------------
ALTER TABLE public.knowledge_sources OWNER TO astroworld_table_owner;
ALTER TABLE public.source_editions OWNER TO astroworld_table_owner;
ALTER TABLE public.knowledge_documents OWNER TO astroworld_table_owner;
ALTER TABLE public.knowledge_chunks OWNER TO astroworld_table_owner;

REVOKE ALL ON TABLE
  public.knowledge_sources,
  public.source_editions,
  public.knowledge_documents,
  public.knowledge_chunks
FROM PUBLIC, anon, authenticated, astroworld_ai_reader;

GRANT SELECT ON TABLE
  public.knowledge_sources,
  public.source_editions,
  public.knowledge_documents,
  public.knowledge_chunks
TO astroworld_ai_view_owner;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.knowledge_sources,
  public.source_editions,
  public.knowledge_documents,
  public.knowledge_chunks
TO service_role;

-- Enable and force row-level security on every base knowledge table.
ALTER TABLE public.knowledge_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_sources FORCE ROW LEVEL SECURITY;
ALTER TABLE public.source_editions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_editions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks FORCE ROW LEVEL SECURITY;

-- The view owner can only inspect a commercially usable, evidenced, active edition.
CREATE POLICY knowledge_sources_view_owner_select
ON public.knowledge_sources
FOR SELECT TO astroworld_ai_view_owner
USING (
  EXISTS (
    SELECT 1
      FROM public.source_editions se
     WHERE se.source_id = knowledge_sources.id
       AND COALESCE(se.allow_commercial_use, FALSE)
       AND se.license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')
       AND NULLIF(btrim(se.license_evidence_ref), '') IS NOT NULL
       AND (se.effective_from IS NULL OR se.effective_from <= CURRENT_DATE)
       AND (se.expires_at IS NULL OR se.expires_at > CURRENT_DATE)
  )
);

CREATE POLICY source_editions_view_owner_select
ON public.source_editions
FOR SELECT TO astroworld_ai_view_owner
USING (
  COALESCE(allow_commercial_use, FALSE)
  AND license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')
  AND NULLIF(btrim(license_evidence_ref), '') IS NOT NULL
  AND (effective_from IS NULL OR effective_from <= CURRENT_DATE)
  AND (expires_at IS NULL OR expires_at > CURRENT_DATE)
);

-- Documents additionally require the independent retrieval right.
CREATE POLICY knowledge_documents_view_owner_select
ON public.knowledge_documents
FOR SELECT TO astroworld_ai_view_owner
USING (
  EXISTS (
    SELECT 1
      FROM public.source_editions se
     WHERE se.id = knowledge_documents.edition_id
       AND COALESCE(se.allow_commercial_use, FALSE)
       AND COALESCE(se.allow_retrieval, FALSE)
       AND se.license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')
       AND NULLIF(btrim(se.license_evidence_ref), '') IS NOT NULL
       AND (se.effective_from IS NULL OR se.effective_from <= CURRENT_DATE)
       AND (se.expires_at IS NULL OR se.expires_at > CURRENT_DATE)
  )
);

-- Chunks additionally require approval and exact document/edition lineage.
CREATE POLICY knowledge_chunks_view_owner_select
ON public.knowledge_chunks
FOR SELECT TO astroworld_ai_view_owner
USING (
  approval_status = 'APPROVED'
  AND EXISTS (
    SELECT 1
      FROM public.knowledge_documents kd
      JOIN public.source_editions se ON se.id = kd.edition_id
     WHERE kd.id = knowledge_chunks.document_id
       AND kd.edition_id = knowledge_chunks.edition_id
       AND COALESCE(se.allow_commercial_use, FALSE)
       AND COALESCE(se.allow_retrieval, FALSE)
       AND se.license_status IN ('LICENSED', 'PUBLIC_DOMAIN_VERIFIED')
       AND NULLIF(btrim(se.license_evidence_ref), '') IS NOT NULL
       AND (se.effective_from IS NULL OR se.effective_from <= CURRENT_DATE)
       AND (se.expires_at IS NULL OR se.expires_at > CURRENT_DATE)
  )
);

-- Query indexes for catalog lookup and retrieval preparation.
CREATE INDEX knowledge_sources_tradition_slug_idx
  ON public.knowledge_sources (tradition, slug);
CREATE INDEX source_editions_rights_dates_idx
  ON public.source_editions (source_id, license_status, effective_from, expires_at);
CREATE INDEX knowledge_documents_edition_checksum_idx
  ON public.knowledge_documents (edition_id, checksum_sha256);
CREATE INDEX knowledge_chunks_edition_approval_idx
  ON public.knowledge_chunks (edition_id, approval_status, document_id);
CREATE INDEX knowledge_chunks_edition_chapter_verse_idx
  ON public.knowledge_chunks (edition_id, chapter, verse_ref);
CREATE INDEX knowledge_chunks_text_fts_idx
  ON public.knowledge_chunks USING GIN (to_tsvector('simple', chunk_text));

-- Revoke the baseline anon profile read grant. RLS alone is not this privilege gate.
REVOKE SELECT ON TABLE public.profiles FROM anon;

-- Keep source metadata timestamps consistent with the existing baseline trigger function.
CREATE TRIGGER update_knowledge_sources_modtime
BEFORE UPDATE ON public.knowledge_sources
FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

CREATE TRIGGER update_source_editions_modtime
BEFORE UPDATE ON public.source_editions
FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

CREATE TRIGGER update_knowledge_documents_modtime
BEFORE UPDATE ON public.knowledge_documents
FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

NOTIFY pgrst, 'reload schema';

COMMIT;
