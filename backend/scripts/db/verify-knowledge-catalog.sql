\set ON_ERROR_STOP on

-- Assert baseline compatibility, role boundary, grants and forced RLS.
DO $$
DECLARE
  role_row RECORD;
  object_name TEXT;
  row_count INTEGER;
  rights_count INTEGER;
  policy_count INTEGER;
  trigger_count INTEGER;
BEGIN
  FOREACH object_name IN ARRAY ARRAY[
    'profiles', 'kundli_charts', 'user_bookmarks', 'audit_logs',
    'knowledge_sources', 'source_editions', 'knowledge_documents', 'knowledge_chunks'
  ] LOOP
    IF to_regclass('public.' || object_name) IS NULL THEN
      RAISE EXCEPTION 'Required table public.% is missing', object_name;
    END IF;
  END LOOP;

  FOREACH object_name IN ARRAY ARRAY[
    'astroworld_table_owner', 'astroworld_ai_view_owner', 'astroworld_ai_reader'
  ] LOOP
    SELECT rolcanlogin, rolsuper, rolbypassrls
      INTO role_row
      FROM pg_catalog.pg_roles
     WHERE rolname = object_name;
    IF NOT FOUND
       OR role_row.rolsuper
       OR role_row.rolbypassrls
       OR (object_name <> 'astroworld_ai_reader' AND role_row.rolcanlogin)
       OR (object_name = 'astroworld_ai_reader' AND NOT role_row.rolcanlogin) THEN
      RAISE EXCEPTION 'Role % violates the Phase 2.4 LOGIN/NOLOGIN and NOSUPERUSER/NOBYPASSRLS contract', object_name;
    END IF;
  END LOOP;

  SELECT rolbypassrls INTO role_row
    FROM pg_catalog.pg_roles WHERE rolname = 'service_role';
  IF NOT FOUND OR NOT role_row.rolbypassrls THEN
    RAISE EXCEPTION 'Fixture service_role must model Supabase BYPASSRLS service access';
  END IF;

  SELECT count(*) INTO row_count
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname IN ('knowledge_sources', 'source_editions', 'knowledge_documents', 'knowledge_chunks')
     AND c.relrowsecurity
     AND c.relforcerowsecurity;
  IF row_count <> 4 THEN
    RAISE EXCEPTION 'Expected ENABLE + FORCE RLS on all 4 knowledge tables; found %', row_count;
  END IF;

  SELECT count(*) INTO rights_count
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'source_editions'
     AND column_name IN (
       'allow_storage', 'allow_extraction_transform', 'allow_local_embedding',
       'allow_external_embedding_transmission', 'allow_retrieval',
       'allow_external_llm_transmission', 'allow_verbatim_quote',
       'allow_commercial_use'
     )
     AND is_nullable = 'NO'
     AND column_default = 'false';
  IF rights_count <> 8 THEN
    RAISE EXCEPTION 'Expected all 8 rights as NOT NULL DEFAULT FALSE; found %', rights_count;
  END IF;

  SELECT count(*) INTO policy_count
    FROM pg_catalog.pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('knowledge_sources', 'source_editions', 'knowledge_documents', 'knowledge_chunks')
     AND policyname LIKE '%view_owner_select'
     AND 'astroworld_ai_view_owner' = ANY(roles);
  IF policy_count <> 4 THEN
    RAISE EXCEPTION 'Expected explicit view-owner SELECT policy on all 4 tables; found %', policy_count;
  END IF;

  IF has_table_privilege('anon', 'public.profiles', 'SELECT') THEN
    RAISE EXCEPTION 'anon must not SELECT public.profiles';
  END IF;
  IF has_table_privilege('anon', 'public.knowledge_chunks', 'SELECT')
     OR has_table_privilege('authenticated', 'public.knowledge_chunks', 'SELECT')
     OR has_table_privilege('astroworld_ai_reader', 'public.knowledge_chunks', 'SELECT') THEN
    RAISE EXCEPTION 'anon/authenticated/ai_reader must not SELECT base source text';
  END IF;
  IF NOT has_table_privilege('astroworld_ai_view_owner', 'public.knowledge_chunks', 'SELECT') THEN
    RAISE EXCEPTION 'ai_view_owner requires base SELECT for future approved views';
  END IF;
  IF has_table_privilege('astroworld_ai_view_owner', 'public.knowledge_chunks', 'INSERT')
     OR has_table_privilege('astroworld_ai_view_owner', 'public.knowledge_chunks', 'UPDATE')
     OR has_table_privilege('astroworld_ai_view_owner', 'public.knowledge_chunks', 'DELETE') THEN
    RAISE EXCEPTION 'ai_view_owner must not receive DML';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.knowledge_chunks', 'INSERT')
     OR NOT has_table_privilege('service_role', 'public.knowledge_chunks', 'UPDATE') THEN
    RAISE EXCEPTION 'service_role must retain ingestion/editorial write privileges';
  END IF;

  FOREACH object_name IN ARRAY ARRAY[
    'knowledge_sources', 'source_editions', 'knowledge_documents', 'knowledge_chunks'
  ] LOOP
    SELECT tableowner INTO role_row
      FROM pg_catalog.pg_tables
     WHERE schemaname = 'public' AND tablename = object_name;
    IF NOT FOUND OR role_row.tableowner <> 'astroworld_table_owner' THEN
      RAISE EXCEPTION 'Table public.% must be owned by astroworld_table_owner', object_name;
    END IF;
  END LOOP;

  SELECT count(*) INTO trigger_count
    FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND NOT t.tgisinternal
     AND (c.relname, t.tgname) IN (
       ('profiles', 'update_profiles_modtime'),
       ('kundli_charts', 'update_kundli_charts_modtime')
     );
  IF trigger_count <> 2 THEN
    RAISE EXCEPTION 'Expected existing profile/chart timestamp triggers to remain; found %', trigger_count;
  END IF;
END
$$;

-- Seed harmless synthetic fixture rows through the controlled writer role.
SET ROLE service_role;

INSERT INTO public.knowledge_sources (id, slug, title, tradition)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'test-valid-source', 'Synthetic valid source', 'PARASHARI'),
  ('10000000-0000-4000-8000-000000000002', 'test-restricted-source', 'Synthetic restricted source', 'JAIMINI');

INSERT INTO public.source_editions (
  id, source_id, edition_key, edition_label, license_status, license_evidence_ref,
  effective_from, expires_at, allow_commercial_use, allow_retrieval
)
VALUES
  (
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'valid-retrievable', 'Valid retrievable synthetic edition',
    'LICENSED', 'test-evidence://license-1',
    CURRENT_DATE - 1, CURRENT_DATE + 30, TRUE, TRUE
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000001',
    'valid-no-retrieval', 'Commercial but no retrieval right',
    'LICENSED', 'test-evidence://license-2',
    CURRENT_DATE - 1, CURRENT_DATE + 30, TRUE, FALSE
  ),
  (
    '20000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000001',
    'expired', 'Expired synthetic edition',
    'LICENSED', 'test-evidence://license-3',
    CURRENT_DATE - 30, CURRENT_DATE - 1, TRUE, TRUE
  ),
  (
    '20000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000002',
    'restricted', 'Restricted synthetic edition',
    'RESTRICTED', 'test-evidence://license-4',
    CURRENT_DATE - 1, CURRENT_DATE + 30, TRUE, TRUE
  );

-- A new restricted row proves rights independently default to false.
INSERT INTO public.source_editions (
  id, source_id, edition_key, edition_label, license_status
)
VALUES (
  '20000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000002',
  'defaults-deny', 'Default-deny synthetic edition', 'RESTRICTED'
);

INSERT INTO public.knowledge_documents (
  id, edition_id, document_key, checksum_sha256, ingestion_status
)
VALUES
  ('30000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000001', 'visible-doc',
   repeat('a', 64), 'INGESTED'),
  ('30000000-0000-4000-8000-000000000002',
   '20000000-0000-4000-8000-000000000002', 'no-retrieval-doc',
   repeat('b', 64), 'INGESTED'),
  ('30000000-0000-4000-8000-000000000003',
   '20000000-0000-4000-8000-000000000003', 'expired-doc',
   repeat('c', 64), 'INGESTED');

INSERT INTO public.knowledge_chunks (
  id, document_id, edition_id, chapter, verse_ref, chunk_text, token_count,
  content_hash_sha256, approval_status
)
VALUES
  ('40000000-0000-4000-8000-000000000001',
   '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
   'TEST', '1.1', 'Synthetic approved fixture text only.', 7, repeat('d', 64), 'APPROVED'),
  ('40000000-0000-4000-8000-000000000002',
   '30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
   'TEST', '1.2', 'Synthetic draft fixture text only.', 6, repeat('e', 64), 'DRAFT'),
  ('40000000-0000-4000-8000-000000000003',
   '30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002',
   'TEST', '2.1', 'Synthetic no-retrieval fixture text only.', 6, repeat('f', 64), 'APPROVED');

RESET ROLE;

-- Confirm false defaults and NOT NULL enforcement.
DO $$
DECLARE
  default_row RECORD;
BEGIN
  SELECT * INTO default_row
    FROM public.source_editions
   WHERE id = '20000000-0000-4000-8000-000000000005';

  IF default_row.allow_storage
     OR default_row.allow_extraction_transform
     OR default_row.allow_local_embedding
     OR default_row.allow_external_embedding_transmission
     OR default_row.allow_retrieval
     OR default_row.allow_external_llm_transmission
     OR default_row.allow_verbatim_quote
     OR default_row.allow_commercial_use THEN
    RAISE EXCEPTION 'Every source right must default to false independently';
  END IF;

  BEGIN
    UPDATE public.source_editions
       SET allow_storage = NULL
     WHERE id = '20000000-0000-4000-8000-000000000005';
    RAISE EXCEPTION 'A NULL rights value unexpectedly succeeded';
  EXCEPTION WHEN not_null_violation THEN
    NULL;
  END;
END
$$;

-- Verify forced-RLS visibility as the dedicated view owner, not postgres.
SET ROLE astroworld_ai_view_owner;
DO $$
DECLARE
  visible_sources INTEGER;
  visible_editions INTEGER;
  visible_documents INTEGER;
  visible_chunks INTEGER;
BEGIN
  SELECT count(*) INTO visible_sources FROM public.knowledge_sources;
  SELECT count(*) INTO visible_editions FROM public.source_editions;
  SELECT count(*) INTO visible_documents FROM public.knowledge_documents;
  SELECT count(*) INTO visible_chunks FROM public.knowledge_chunks;

  IF visible_sources <> 1 THEN
    RAISE EXCEPTION 'Expected 1 commercially valid source, got %', visible_sources;
  END IF;
  IF visible_editions <> 2 THEN
    RAISE EXCEPTION 'Expected 2 active commercial editions, got %', visible_editions;
  END IF;
  IF visible_documents <> 1 THEN
    RAISE EXCEPTION 'Expected 1 retrievable document, got %', visible_documents;
  END IF;
  IF visible_chunks <> 1 THEN
    RAISE EXCEPTION 'Expected 1 approved chunk with valid retrieval lineage, got %', visible_chunks;
  END IF;

  BEGIN
    INSERT INTO public.knowledge_sources (slug, title, tradition)
    VALUES ('forbidden-write', 'Forbidden', 'TEST');
    RAISE EXCEPTION 'View-owner unexpectedly inserted into a base table';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;
RESET ROLE;

-- A composite FK must reject a chunk that claims a different edition than its document.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.knowledge_chunks (
      document_id, edition_id, chunk_text, token_count, content_hash_sha256
    ) VALUES (
      '30000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000002',
      'mismatched lineage', 2, repeat('1', 64)
    );
    RAISE EXCEPTION 'Mismatched document/edition lineage unexpectedly succeeded';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END
$$;

-- Reader is deliberately denied base-table SELECT until Phase 2.4 approved views exist.
DO $$
BEGIN
  IF has_table_privilege('astroworld_ai_reader', 'public.knowledge_sources', 'SELECT')
     OR has_table_privilege('astroworld_ai_reader', 'public.knowledge_documents', 'SELECT')
     OR has_table_privilege('astroworld_ai_reader', 'public.knowledge_chunks', 'SELECT') THEN
    RAISE EXCEPTION 'astroworld_ai_reader must have zero base-table privileges';
  END IF;
END
$$;

SELECT 'Phase 2.1 knowledge catalog assertions passed' AS result;
