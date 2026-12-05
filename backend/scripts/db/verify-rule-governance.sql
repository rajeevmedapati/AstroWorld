\set ON_ERROR_STOP on

-- Registry and role/RLS preflight.
DO $$
DECLARE
  registry_count INTEGER;
  table_name TEXT;
  rls_count INTEGER;
BEGIN
  SELECT count(*) INTO registry_count
    FROM public.rule_registry_versions
   WHERE status='APPROVED'
     AND content_hash_sha256=encode(digest(convert_to(definition_jsonb::text,'UTF8'),'sha256'),'hex');
  IF registry_count <> 3 THEN
    RAISE EXCEPTION 'Expected 3 approved hash-verified v1.0 registries, got %',registry_count;
  END IF;

  FOREACH table_name IN ARRAY ARRAY[
    'rule_registry_versions','astrology_rules','astrology_rule_versions',
    'rule_version_source_lineage','evidence_citations','rule_approval_events'
  ] LOOP
    IF NOT (
      SELECT relrowsecurity AND relforcerowsecurity
        FROM pg_class
       WHERE oid=('public.' || table_name)::regclass
    ) THEN
      RAISE EXCEPTION 'Table public.% must enable and force RLS',table_name;
    END IF;
  END LOOP;

  IF has_table_privilege('astroworld_ai_reader','public.astrology_rule_versions','SELECT')
     OR has_table_privilege('anon','public.astrology_rule_versions','SELECT')
     OR has_table_privilege('authenticated','public.astrology_rule_versions','SELECT') THEN
    RAISE EXCEPTION 'AI reader/anon/authenticated must not read rule-version base tables';
  END IF;
  IF NOT has_table_privilege('astroworld_ai_view_owner','public.astrology_rule_versions','SELECT') THEN
    RAISE EXCEPTION 'The non-login view owner requires SELECT to construct approved security-barrier views';
  END IF;
  IF has_table_privilege('astroworld_ai_view_owner','public.astrology_rule_versions','INSERT')
     OR has_table_privilege('astroworld_ai_view_owner','public.astrology_rule_versions','UPDATE')
     OR has_table_privilege('astroworld_ai_view_owner','public.astrology_rule_versions','DELETE') THEN
    RAISE EXCEPTION 'The non-login view owner must remain SELECT-only';
  END IF;
END
$$;

INSERT INTO auth.users (id,email,raw_user_meta_data)
VALUES
 ('60000000-0000-4000-8000-000000000001','rule-author@test.invalid','{}'::jsonb),
 ('60000000-0000-4000-8000-000000000002','rule-editor@test.invalid','{}'::jsonb),
 ('60000000-0000-4000-8000-000000000003','ordinary-user@test.invalid','{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

SET ROLE service_role;
INSERT INTO public.editorial_role_grants (user_id,role,granted_by)
VALUES
 ('60000000-0000-4000-8000-000000000001','astrology_editor',NULL),
 ('60000000-0000-4000-8000-000000000002','astrology_editor',NULL)
ON CONFLICT (user_id) DO UPDATE SET role=EXCLUDED.role;

-- Ensure the existing Plan 2.1 fixture edition and a second edition can be
-- used to test multi-source conjunction. Neither grants verbatim quoting.
UPDATE public.source_editions
   SET allow_storage=TRUE,
       allow_extraction_transform=TRUE,
       allow_retrieval=TRUE,
       allow_commercial_use=TRUE,
       allow_verbatim_quote=FALSE
 WHERE id='20000000-0000-4000-8000-000000000001';

INSERT INTO public.source_editions (
 id,source_id,edition_key,edition_label,license_status,license_evidence_ref,
 effective_from,expires_at,allow_storage,allow_extraction_transform,
 allow_retrieval,allow_commercial_use,allow_external_llm_transmission
) VALUES (
 '20000000-0000-4000-8000-000000000006',
 '10000000-0000-4000-8000-000000000001',
 'rule-lineage-second','Second synthetic lineage edition',
 'LICENSED','test-evidence://rule-lineage-2',
 CURRENT_DATE-1,CURRENT_DATE+30,
 TRUE,TRUE,TRUE,TRUE,FALSE
);

INSERT INTO public.astrology_rules (id,rule_code,domain,school,title)
VALUES
 ('70000000-0000-4000-8000-000000000001','TEST_SHANI_HOUSE','GENERAL','PARASHARI','Synthetic Saturn house rule'),
 ('70000000-0000-4000-8000-000000000002','TEST_ORIGINAL_SYNTHESIS','GENERAL','SHARED_CLASSICAL','Synthetic independent synthesis rule'),
 ('70000000-0000-4000-8000-000000000003','TEST_INVALID_AST','GENERAL','PARASHARI','Synthetic invalid AST rule'),
 ('70000000-0000-4000-8000-000000000004','TEST_UNKNOWN_VARIABLE','GENERAL','PARASHARI','Synthetic unknown template variable rule'),
 ('70000000-0000-4000-8000-000000000005','TEST_NO_LINEAGE','GENERAL','PARASHARI','Synthetic missing lineage rule'),
 ('70000000-0000-4000-8000-000000000006','TEST_UNKNOWN_REGISTRY','GENERAL','PARASHARI','Synthetic unknown registry rule'),
 ('70000000-0000-4000-8000-000000000007','TEST_SELF_APPROVAL','GENERAL','PARASHARI','Synthetic self approval rule'),
 ('70000000-0000-4000-8000-000000000008','TEST_NON_EDITOR','GENERAL','PARASHARI','Synthetic non editor rule'),
 ('70000000-0000-4000-8000-000000000009','TEST_QUOTE_RIGHT','GENERAL','PARASHARI','Synthetic quote right rule');

INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,condition_spec,effect_template,qualification_conditions,
 contradiction_notes,contradiction_codes,limitation_codes,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000001',
 '70000000-0000-4000-8000-000000000001',1,'1.0','1.0','1.0',
 'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
 '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
 'Saturn occupies house {{planet.saturn.house_number}} in the selected chart.',
 ARRAY['The current Mahadasha lord is {{dasha.current.mahadasha.lord}}.'],
 ARRAY['Primary evidence value: {{matched.primary_value}}.'],
 ARRAY['CONTRA_SHADBALA_BELOW_MINIMUM'],
 ARRAY['SOURCE_TEXT_WITHHELD_BY_LICENSE'],
 '60000000-0000-4000-8000-000000000001'
);

INSERT INTO public.rule_version_source_lineage (
 rule_version_id,edition_id,source_role,chapter,verse_ref,created_by
) VALUES
 ('71000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','PRIMARY','TEST','1.1',
  '60000000-0000-4000-8000-000000000001'),
 ('71000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000006','QUALIFYING','TEST','1.2',
  '60000000-0000-4000-8000-000000000001');

INSERT INTO public.evidence_citations (
 rule_version_id,edition_id,chunk_id,chapter,verse_range,page_range,
 fact_path_selectors,quote_excerpt,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000001',
 '20000000-0000-4000-8000-000000000001',
 '40000000-0000-4000-8000-000000000001',
 'TEST','1.1','1',
 ARRAY['planet.saturn.house_number'],
 NULL,
 '60000000-0000-4000-8000-000000000001'
);

-- Submission then independent approval, each in the same transaction as its status transition.
BEGIN;
INSERT INTO public.rule_approval_events (
 rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
) VALUES (
 '71000000-0000-4000-8000-000000000001','SUBMITTED','DRAFT','IN_REVIEW',
 '60000000-0000-4000-8000-000000000001','Synthetic source-derived rule submission'
);
UPDATE public.astrology_rule_versions SET status='IN_REVIEW'
 WHERE id='71000000-0000-4000-8000-000000000001';
COMMIT;

DO $$
BEGIN
 IF (SELECT content_hash_sha256 IS NULL OR content_hash_sha256 !~ '^[0-9a-f]{64}$'
       FROM public.astrology_rule_versions
      WHERE id='71000000-0000-4000-8000-000000000001') THEN
   RAISE EXCEPTION 'Submission must compute a content hash over rule and source/citation lineage';
 END IF;
END
$$;

BEGIN;
INSERT INTO public.rule_approval_events (
 rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
) VALUES (
 '71000000-0000-4000-8000-000000000001','APPROVED','IN_REVIEW','APPROVED',
 '60000000-0000-4000-8000-000000000002','Independent synthetic astrology_editor approval'
);
UPDATE public.astrology_rule_versions SET status='APPROVED'
 WHERE id='71000000-0000-4000-8000-000000000001';
UPDATE public.astrology_rules
   SET is_active=TRUE,active_version_id='71000000-0000-4000-8000-000000000001'
 WHERE id='70000000-0000-4000-8000-000000000001';
COMMIT;

-- A second registry-pinned ORIGINAL_SYNTHESIS rule may be lineageless only when
-- the creator provides a hash-bound attestation and an independent editor approves.
INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,originality_attestation,originality_attested_by,originality_attested_at,
 condition_spec,effect_template,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000002',
 '70000000-0000-4000-8000-000000000002',1,'1.0','1.0','1.0',
 'NATAL_D1','CONTEXTUAL','SHARED_CLASSICAL',
 'ORIGINAL_SYNTHESIS',
 'I attest this rule is original synthesis and not copied or adapted from an identifiable source edition.',
 '60000000-0000-4000-8000-000000000001',now(),
 '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"GTE","value":1}'::jsonb,
 'An original structural observation is recorded for this chart.',
 '60000000-0000-4000-8000-000000000001'
);

BEGIN;
INSERT INTO public.rule_approval_events (
 rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
) VALUES (
 '71000000-0000-4000-8000-000000000002','SUBMITTED','DRAFT','IN_REVIEW',
 '60000000-0000-4000-8000-000000000001','Submit independently attested original synthesis'
);
UPDATE public.astrology_rule_versions SET status='IN_REVIEW'
 WHERE id='71000000-0000-4000-8000-000000000002';
COMMIT;

BEGIN;
INSERT INTO public.rule_approval_events (
 rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
) VALUES (
 '71000000-0000-4000-8000-000000000002','APPROVED','IN_REVIEW','APPROVED',
 '60000000-0000-4000-8000-000000000002','Independent original synthesis provenance review'
);
UPDATE public.astrology_rule_versions SET status='APPROVED'
 WHERE id='71000000-0000-4000-8000-000000000002';
UPDATE public.astrology_rules
   SET is_active=TRUE,active_version_id='71000000-0000-4000-8000-000000000002'
 WHERE id='70000000-0000-4000-8000-000000000002';
COMMIT;

DO $$
DECLARE
  rights RECORD;
BEGIN
  SELECT * INTO rights
    FROM public.get_rule_version_lineage_rights('71000000-0000-4000-8000-000000000001');
  IF NOT rights.has_lineage OR NOT rights.all_editions_valid
     OR NOT rights.allow_storage OR NOT rights.allow_extraction_transform
     OR NOT rights.allow_retrieval OR NOT rights.allow_commercial_use THEN
    RAISE EXCEPTION 'Valid two-edition source-derived rights must aggregate true';
  END IF;
  IF rights.allow_external_llm_transmission THEN
    RAISE EXCEPTION 'External LLM transmission must remain false when any linked edition denies it';
  END IF;

  SELECT * INTO rights
    FROM public.get_rule_version_lineage_rights('71000000-0000-4000-8000-000000000002');
  IF rights.has_lineage OR rights.allow_storage OR rights.allow_retrieval
     OR NOT rights.allow_external_llm_transmission THEN
    RAISE EXCEPTION 'Approved ORIGINAL_SYNTHESIS with bound independent attestation must use its non-source path';
  END IF;
END
$$;

-- Rights aggregation is non-empty and conjunctive: a later source-right
-- revocation makes the entire multi-edition version ineligible.
UPDATE public.source_editions
   SET allow_retrieval=FALSE
 WHERE id='20000000-0000-4000-8000-000000000006';

DO $$
DECLARE
  rights RECORD;
BEGIN
  SELECT * INTO rights
    FROM public.get_rule_version_lineage_rights('71000000-0000-4000-8000-000000000001');
  IF rights.allow_retrieval OR rights.all_editions_valid IS NOT TRUE THEN
    -- all_editions_valid checks licence/evidence/dates, not every right flag.
    RAISE EXCEPTION 'Multi-edition retrieval rights must be conjunctive';
  END IF;
END
$$;

-- Unauthorized role and self-approval attempts must fail at the event trigger.
INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,condition_spec,effect_template,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000007',
 '70000000-0000-4000-8000-000000000007',1,'1.0','1.0','1.0',
 'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
 '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
 'Synthetic self approval rule.',
 '60000000-0000-4000-8000-000000000001'
);
INSERT INTO public.rule_version_source_lineage (
 rule_version_id,edition_id,source_role,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000007',
 '20000000-0000-4000-8000-000000000001','PRIMARY',
 '60000000-0000-4000-8000-000000000001'
);
INSERT INTO public.evidence_citations (
 rule_version_id,edition_id,chapter,verse_range,fact_path_selectors,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000007',
 '20000000-0000-4000-8000-000000000001',
 'TEST','SELF-APPROVAL',
 ARRAY['planet.saturn.house_number'],
 '60000000-0000-4000-8000-000000000001'
);
BEGIN;
INSERT INTO public.rule_approval_events (
 rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
) VALUES (
 '71000000-0000-4000-8000-000000000007','SUBMITTED','DRAFT','IN_REVIEW',
 '60000000-0000-4000-8000-000000000001','Submit self-approval test rule'
);
UPDATE public.astrology_rule_versions SET status='IN_REVIEW'
 WHERE id='71000000-0000-4000-8000-000000000007';
COMMIT;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.rule_approval_events (
      rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
    ) VALUES (
      '71000000-0000-4000-8000-000000000007','APPROVED','IN_REVIEW','APPROVED',
      '60000000-0000-4000-8000-000000000001','Self-approval must fail'
    );
    RAISE EXCEPTION 'Creator self-approval unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    INSERT INTO public.rule_approval_events (
      rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
    ) VALUES (
      '71000000-0000-4000-8000-000000000007','APPROVED','IN_REVIEW','APPROVED',
      '60000000-0000-4000-8000-000000000003','Ordinary user approval must fail'
    );
    RAISE EXCEPTION 'Non-editor approval unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;

-- Invalid AST, unregistered placeholders and unknown registry pins cannot be
-- submitted even when the row itself is a syntactically valid DRAFT.
INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,condition_spec,effect_template,created_by
) VALUES
 (
  '71000000-0000-4000-8000-000000000003',
  '70000000-0000-4000-8000-000000000003',1,'1.0','1.0','1.0',
  'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
  '{"op":"EXEC","code":"delete from profiles"}'::jsonb,
  'Invalid executable AST','60000000-0000-4000-8000-000000000001'
 ),
 (
  '71000000-0000-4000-8000-000000000004',
  '70000000-0000-4000-8000-000000000004',1,'1.0','1.0','1.0',
  'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
  '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
  'Unregistered variable {{system.delete_all}}','60000000-0000-4000-8000-000000000001'
 ),
 (
  '71000000-0000-4000-8000-000000000006',
  '70000000-0000-4000-8000-000000000006',1,'9.9','1.0','1.0',
  'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
  '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
  'Unknown registry pin','60000000-0000-4000-8000-000000000001'
 );

DO $$
DECLARE
  bad_id UUID;
BEGIN
  FOREACH bad_id IN ARRAY ARRAY[
    '71000000-0000-4000-8000-000000000003'::uuid,
    '71000000-0000-4000-8000-000000000004'::uuid,
    '71000000-0000-4000-8000-000000000006'::uuid
  ] LOOP
    BEGIN
      INSERT INTO public.rule_approval_events (
        rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
      ) VALUES (
        bad_id,'SUBMITTED','DRAFT','IN_REVIEW',
        '60000000-0000-4000-8000-000000000001','Invalid rule must not submit'
      );
      RAISE EXCEPTION 'Invalid rule % unexpectedly submitted',bad_id;
    EXCEPTION WHEN check_violation THEN
      NULL;
    END;
  END LOOP;
END
$$;

-- Missing source lineage and quote-right violations are rejected.
INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,condition_spec,effect_template,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000005',
 '70000000-0000-4000-8000-000000000005',1,'1.0','1.0','1.0',
 'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
 '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
 'Missing lineage','60000000-0000-4000-8000-000000000001'
);
DO $$
BEGIN
  BEGIN
    INSERT INTO public.rule_approval_events (
      rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
    ) VALUES (
      '71000000-0000-4000-8000-000000000005','SUBMITTED','DRAFT','IN_REVIEW',
      '60000000-0000-4000-8000-000000000001','Missing lineage test'
    );
    RAISE EXCEPTION 'Lineage-free SOURCE_DERIVED rule unexpectedly submitted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$$;

INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,condition_spec,effect_template,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000009',
 '70000000-0000-4000-8000-000000000009',1,'1.0','1.0','1.0',
 'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
 '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
 'Synthetic quote-right rule','60000000-0000-4000-8000-000000000001'
);
INSERT INTO public.rule_version_source_lineage (
 rule_version_id,edition_id,source_role,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000009',
 '20000000-0000-4000-8000-000000000001','PRIMARY',
 '60000000-0000-4000-8000-000000000001'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO public.evidence_citations (
      rule_version_id,edition_id,chapter,verse_range,quote_excerpt,
      fact_path_selectors,created_by
    ) VALUES (
      '71000000-0000-4000-8000-000000000009',
      '20000000-0000-4000-8000-000000000001',
      'TEST','1.1','Synthetic but unauthorized verbatim excerpt',
      ARRAY['planet.saturn.house_number'],
      '60000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'Citation excerpt without allow_verbatim_quote unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;

INSERT INTO public.astrology_rules (id,rule_code,domain,school,title)
VALUES
 ('70000000-0000-4000-8000-000000000011','TEST_BAD_TEMPLATE_EXEC','GENERAL','PARASHARI','Synthetic executable template rule'),
 ('70000000-0000-4000-8000-000000000012','TEST_ORIGINAL_NO_ATTEST','GENERAL','SHARED_CLASSICAL','Synthetic unattested originality rule');

INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,condition_spec,effect_template,created_by
) VALUES
 (
  '71000000-0000-4000-8000-000000000011',
  '70000000-0000-4000-8000-000000000011',1,'1.0','1.0','1.0',
  'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
  '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
  'Run eval() on {{planet.saturn.house_number}}','60000000-0000-4000-8000-000000000001'
 );

INSERT INTO public.rule_version_source_lineage (
 rule_version_id,edition_id,source_role,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000011',
 '20000000-0000-4000-8000-000000000001','PRIMARY',
 '60000000-0000-4000-8000-000000000001'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO public.rule_approval_events (
      rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
    ) VALUES (
      '71000000-0000-4000-8000-000000000011','SUBMITTED','DRAFT','IN_REVIEW',
      '60000000-0000-4000-8000-000000000001','Executable template rejection'
    );
    RAISE EXCEPTION 'Executable template unexpectedly submitted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.astrology_rule_versions (
      id,rule_id,version_number,fact_registry_version,template_registry_version,
      contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
      origin_type,condition_spec,effect_template,created_by
    ) VALUES (
      '71000000-0000-4000-8000-000000000012',
      '70000000-0000-4000-8000-000000000012',1,'1.0','1.0','1.0',
      'NATAL_D1','CONTEXTUAL','SHARED_CLASSICAL','ORIGINAL_SYNTHESIS',
      '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
      'Missing originality attestation','60000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'Unattested ORIGINAL_SYNTHESIS draft unexpectedly registered';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$$;

-- Content, lineage and events are immutable after submission/creation.
RESET ROLE;
DO $$
BEGIN
  BEGIN
    UPDATE public.astrology_rule_versions
       SET effect_template='Mutated after submission'
     WHERE id='71000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Rule content mutation unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
  BEGIN
    UPDATE public.rule_version_source_lineage
       SET source_location_note='mutated'
     WHERE rule_version_id='71000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Source lineage mutation unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    UPDATE public.rule_approval_events
       SET rationale='mutated'
     WHERE rule_version_id='71000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Rule approval event mutation unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    UPDATE public.evidence_citations
       SET page_range='mutated'
     WHERE rule_version_id='71000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Evidence citation mutation unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    UPDATE public.astrology_rules
       SET active_version_id='71000000-0000-4000-8000-000000000005'
     WHERE id='70000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Active pointer to unapproved/wrong-rule version unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
  BEGIN
    DELETE FROM public.astrology_rule_versions
     WHERE id='71000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'Immutable rule version deletion unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;

-- Every required registry/approval table remains isolated from anon/authenticated/ai_reader.
DO $$
BEGIN
  IF has_table_privilege('anon','public.astrology_rules','SELECT')
     OR has_table_privilege('authenticated','public.astrology_rules','SELECT')
     OR has_table_privilege('astroworld_ai_reader','public.astrology_rules','SELECT')
     OR has_table_privilege('astroworld_ai_reader','public.rule_version_source_lineage','SELECT')
     OR has_table_privilege('astroworld_ai_reader','public.evidence_citations','SELECT') THEN
    RAISE EXCEPTION 'No public/user/ai_reader direct rule base-table access is permitted';
  END IF;
END
$$;

-- Retiring a pinned registry immediately makes that pin fail closed.
UPDATE public.rule_registry_versions
   SET status='RETIRED'
 WHERE registry_name='FACT_SELECTOR' AND registry_version='1.0';

INSERT INTO public.astrology_rules (id,rule_code,domain,school,title)
VALUES (
 '70000000-0000-4000-8000-000000000010','TEST_RETIRED_REGISTRY','GENERAL','PARASHARI','Synthetic retired registry rule'
);

INSERT INTO public.astrology_rule_versions (
 id,rule_id,version_number,fact_registry_version,template_registry_version,
 contradiction_registry_version,analytical_pillar,evidence_role,rule_system,
 origin_type,condition_spec,effect_template,created_by
) VALUES (
 '71000000-0000-4000-8000-000000000010',
 '70000000-0000-4000-8000-000000000010',1,'1.0','1.0','1.0',
 'NATAL_D1','PRIMARY','PARASHARI','SOURCE_DERIVED',
 '{"op":"LEAF","selector":"planet.saturn.house_number","operator":"EQ","value":7}'::jsonb,
 'Retired registry must not be used','60000000-0000-4000-8000-000000000001'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO public.rule_approval_events (
      rule_version_id,event_type,from_status,to_status,reviewer_id,rationale
    ) VALUES (
      '71000000-0000-4000-8000-000000000010','SUBMITTED','DRAFT','IN_REVIEW',
      '60000000-0000-4000-8000-000000000001','Retired registry rejection test'
    );
    RAISE EXCEPTION 'Rule pinned to a retired fact registry unexpectedly submitted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$$;

SET ROLE astroworld_ai_view_owner;
DO $$
DECLARE
  visible_versions INTEGER;
  visible_rules INTEGER;
BEGIN
  SELECT count(*) INTO visible_versions FROM public.astrology_rule_versions;
  SELECT count(*) INTO visible_rules FROM public.astrology_rules;
  IF visible_versions <> 0 OR visible_rules <> 0 THEN
    RAISE EXCEPTION 'Retiring a pinned registry must hide existing approved rules immediately; versions %, rules %',
      visible_versions,visible_rules;
  END IF;
END
$$;
RESET ROLE;

SELECT 'Phase 2.3 rule registry, lineage, approval and citation assertions passed' AS result;
