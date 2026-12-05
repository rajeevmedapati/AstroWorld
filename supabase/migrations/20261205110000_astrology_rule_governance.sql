BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Immutable registry snapshots. Definitions are JSONB documents whose hash
-- is pinned by every rule version. v1.0 is seeded below; future changes create
-- a new version instead of editing an existing snapshot.
-- ---------------------------------------------------------------------------
CREATE TABLE public.rule_registry_versions (
  registry_name TEXT NOT NULL,
  registry_version TEXT NOT NULL,
  definition_jsonb JSONB NOT NULL,
  content_hash_sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'APPROVED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  PRIMARY KEY (registry_name, registry_version),
  CONSTRAINT rule_registry_name_check CHECK (
    registry_name IN ('FACT_SELECTOR', 'TEMPLATE_VARIABLE', 'CONTRADICTION_CODE')
  ),
  CONSTRAINT rule_registry_version_format CHECK (registry_version ~ '^[0-9]+\.[0-9]+$'),
  CONSTRAINT rule_registry_hash_format CHECK (content_hash_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT rule_registry_status_check CHECK (status IN ('APPROVED', 'RETIRED'))
);

CREATE OR REPLACE FUNCTION public.enforce_rule_registry_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Registry snapshots are immutable; retire a version instead'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.registry_name IS DISTINCT FROM OLD.registry_name
     OR NEW.registry_version IS DISTINCT FROM OLD.registry_version
     OR NEW.definition_jsonb IS DISTINCT FROM OLD.definition_jsonb
     OR NEW.content_hash_sha256 IS DISTINCT FROM OLD.content_hash_sha256
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Registry definition and identity are immutable'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'RETIRED' AND NEW.status <> 'RETIRED' THEN
    RAISE EXCEPTION 'Retired registry versions cannot be reactivated'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rule_registry_versions_immutable
BEFORE UPDATE OR DELETE ON public.rule_registry_versions
FOR EACH ROW EXECUTE FUNCTION public.enforce_rule_registry_immutability();

-- Seed the first closed registry snapshots. Selector/variable patterns are
-- anchored, bounded patterns; user-authored JSON cannot introduce new ones.
INSERT INTO public.rule_registry_versions (
  registry_name, registry_version, definition_jsonb, content_hash_sha256, status
) VALUES
(
  'FACT_SELECTOR',
  '1.0',
  $json$
  {
    "version":"1.0",
    "selectors":[
      {"pattern":"^ascendant\\.(sign|nakshatra)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(house_number|nakshatra_number|pada)$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE","IN","NOT_IN"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(sign|dignity|nakshatra)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(retrograde|combust|meets_classical_minimum)$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn)\\.(degree_in_sign|strength_ratio|total_virupas)$","valueType":"number","operators":["GT","GTE","LT","LTE"]},
      {"pattern":"^house\\.(1[0-2]|[1-9])\\.(lord)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^house\\.(1[0-2]|[1-9])\\.(occupants|aspecting_planets)$","valueType":"enum_array","operators":["CONTAINS","NOT_CONTAINS","CONTAINS_ANY","IS_EMPTY","LEN_EQ","LEN_GTE"]},
      {"pattern":"^varga\\.(D1|D2|D3|D4|D7|D9|D10|D12|D16|D20|D24|D27|D30|D40|D45|D60)\\.planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(sign|dignity)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^varga\\.(D1|D2|D3|D4|D7|D9|D10|D12|D16|D20|D24|D27|D30|D40|D45|D60)\\.planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.house_number$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE","IN","NOT_IN"]},
      {"pattern":"^shadbala\\.(sun|moon|mars|mercury|jupiter|venus|saturn)\\.strength_ratio$","valueType":"number","operators":["GT","GTE","LT","LTE"]},
      {"pattern":"^shadbala\\.(sun|moon|mars|mercury|jupiter|venus|saturn)\\.meets_classical_minimum$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^bhava_bala\\.(1[0-2]|[1-9])\\.total_virupas$","valueType":"number","operators":["GT","GTE","LT","LTE"]},
      {"pattern":"^dasha\\.current\\.(mahadasha\\.lord|antardasha\\.sub_lord|pratyantardasha\\.pratyantar_lord)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^ashtakavarga\\.(sav|bav\\.(sun|moon|mars|mercury|jupiter|venus|saturn))\\.sign_[a-z]+$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE","IN","NOT_IN"]},
      {"pattern":"^transit\\.(jupiter|saturn|rahu|ketu|sun|moon|mars|mercury|venus)\\.(natal_lagna_house|chandra_lagna_house|ashtakavarga_bindus)$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE","IN","NOT_IN"]},
      {"pattern":"^transit\\.sade_sati\\.(active)$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^transit\\.sade_sati\\.(phase)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^yoga\\.[a-z0-9_]+\\.present$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^dosha\\.[a-z0-9_]+\\.present$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^jaimini\\.(atmakaraka|amatyakaraka|karakamsa_navamsha_sign)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]}
    ]
  }
  $json$::jsonb,
  repeat('0',64),
  'APPROVED'
),
(
  'TEMPLATE_VARIABLE',
  '1.0',
  $json$
  {
    "version":"1.0",
    "variables":[
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.house_number$","valueType":"integer","factSelectorPattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.house_number$"},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(sign|dignity)$","valueType":"enum","factSelectorPattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(sign|dignity)$"},
      {"pattern":"^dasha\\.current\\.mahadasha\\.lord$","valueType":"enum","factSelectorPattern":"^dasha\\.current\\.mahadasha\\.lord$"},
      {"pattern":"^dasha\\.current\\.antardasha\\.sub_lord$","valueType":"enum","factSelectorPattern":"^dasha\\.current\\.antardasha\\.sub_lord$"},
      {"pattern":"^matched\\.(primary_value|primary_evidence_id)$","valueType":"string","matchContext":true}
    ]
  }
  $json$::jsonb,
  repeat('0',64),
  'APPROVED'
),
(
  'CONTRADICTION_CODE',
  '1.0',
  $json$
  {
    "version":"1.0",
    "codes":[
      {"code":"CONTRA_SHADBALA_BELOW_MINIMUM","severity":"QUALIFYING","resolutionPolicy":"QUALIFICATION_ONLY","requiredEvidenceCategories":["STRENGTH"],"allowedMitigationCode":null,"predicateSpec":{"op":"LEAF","selector":"shadbala.sun.meets_classical_minimum","operator":"EQ","value":false},"statementTemplate":"A classical strength requirement is not met and qualifies this interpretation."},
      {"code":"CONTRA_PLANET_COMBUST_OR_RETROGRADE","severity":"MATERIAL","resolutionPolicy":"NEVER_AUTO_RESOLVED","requiredEvidenceCategories":["DIGNITY"],"allowedMitigationCode":null,"predicateSpec":{"op":"LEAF","selector":"planet.sun.combust","operator":"EQ","value":true},"statementTemplate":"A dignity or motion condition materially qualifies the indicated planetary factor."},
      {"code":"CONTRA_ADVERSE_GOCHARA_TRANSIT","severity":"MATERIAL","resolutionPolicy":"RESOLVED_ONLY_BY_REGISTERED_MITIGATOR","requiredEvidenceCategories":["TRANSIT"],"allowedMitigationCode":"REGISTERED_GOCHARA_MITIGATOR_REQUIRED","predicateSpec":{"op":"LEAF","selector":"transit.sade_sati.active","operator":"EQ","value":true},"statementTemplate":"A concurrent transit condition materially qualifies the timing interpretation."},
      {"code":"CONTRA_DASHA_NATAL_DIVERGENCE","severity":"QUALIFYING","resolutionPolicy":"QUALIFICATION_ONLY","requiredEvidenceCategories":["DASHA","NATAL"],"allowedMitigationCode":null,"predicateSpec":{"op":"LEAF","selector":"dasha.current.mahadasha.lord","operator":"EQ","value":"Saturn"},"statementTemplate":"The timing indication must be qualified against natal structural evidence."}
    ],
    "limitations":[
      {"code":"RULE_SKIPPED_REGISTRY_INCOMPATIBLE","message":"A rule uses an unknown or incompatible registry version and was skipped."},
      {"code":"TEMPLATE_VARIABLE_UNAVAILABLE","message":"A registered template value is unavailable; the affected rule was suppressed."},
      {"code":"SOURCE_TEXT_WITHHELD_BY_LICENSE","message":"Source-derived text was withheld because current usage rights do not permit transmission."},
      {"code":"SHADBALA_PROVISIONAL_LIMITED","message":"Complete classical Shadbala evidence is unavailable; strength conclusions are limited."},
      {"code":"TRANSIT_WINDOW_CLAMPED","message":"The requested transit horizon was reduced to the supported scan boundary."},
      {"code":"TIMING_SCAN_DISABLED_EXACT_ONLY_BY_EPHEMERIS","message":"The configured ephemeris provider does not support the requested timing scan."}
    ]
  }
  $json$::jsonb,
  repeat('0',64),
  'APPROVED'
);

-- Replace placeholder registry hashes with hashes of the immutable definition payload.
UPDATE public.rule_registry_versions
   SET content_hash_sha256 = encode(
     digest(convert_to(definition_jsonb::text, 'UTF8'), 'sha256'),
     'hex'
   );

-- ---------------------------------------------------------------------------
-- Stable rule identity and immutable versions.
-- ---------------------------------------------------------------------------
CREATE TABLE public.astrology_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_code TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL,
  school TEXT NOT NULL,
  title TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  active_version_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT astrology_rules_code_format CHECK (rule_code ~ '^[A-Z][A-Z0-9_]{2,95}$'),
  CONSTRAINT astrology_rules_domain_nonempty CHECK (btrim(domain) <> ''),
  CONSTRAINT astrology_rules_school_check CHECK (school IN ('PARASHARI','JAIMINI','SHARED_CLASSICAL')),
  CONSTRAINT astrology_rules_title_nonempty CHECK (btrim(title) <> ''),
  CONSTRAINT astrology_rules_active_pointer_check CHECK (
    (is_active = FALSE) OR active_version_id IS NOT NULL
  )
);

CREATE TABLE public.astrology_rule_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id UUID NOT NULL REFERENCES public.astrology_rules(id) ON DELETE RESTRICT,
  version_number INTEGER NOT NULL,
  fact_registry_version TEXT NOT NULL,
  template_registry_version TEXT NOT NULL,
  contradiction_registry_version TEXT NOT NULL,
  analytical_pillar TEXT NOT NULL,
  evidence_role TEXT NOT NULL,
  rule_system TEXT NOT NULL,
  origin_type TEXT NOT NULL,
  originality_attestation TEXT,
  originality_attested_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  originality_attested_at TIMESTAMPTZ,
  originality_attestation_content_hash_sha256 TEXT,
  condition_spec JSONB NOT NULL,
  effect_template TEXT NOT NULL,
  qualification_conditions TEXT[] NOT NULL DEFAULT '{}',
  contradiction_notes TEXT[] NOT NULL DEFAULT '{}',
  contradiction_codes TEXT[] NOT NULL DEFAULT '{}',
  limitation_codes TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  content_hash_sha256 TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT astrology_rule_version_number_positive CHECK (version_number > 0),
  CONSTRAINT astrology_rule_fact_registry_format CHECK (fact_registry_version ~ '^[0-9]+\.[0-9]+$'),
  CONSTRAINT astrology_rule_template_registry_format CHECK (template_registry_version ~ '^[0-9]+\.[0-9]+$'),
  CONSTRAINT astrology_rule_contradiction_registry_format CHECK (contradiction_registry_version ~ '^[0-9]+\.[0-9]+$'),
  CONSTRAINT astrology_rule_pillar_check CHECK (
    analytical_pillar IN ('NATAL_D1','DIVISIONAL_VARGA','PLANETARY_STRENGTH','DASHA','TRANSIT','ASHTAKAVARGA','JAIMINI','PANCHANGA')
  ),
  CONSTRAINT astrology_rule_evidence_role_check CHECK (evidence_role IN ('PRIMARY','QUALIFYING','CONTEXTUAL')),
  CONSTRAINT astrology_rule_system_check CHECK (rule_system IN ('PARASHARI','JAIMINI','SHARED_CLASSICAL')),
  CONSTRAINT astrology_rule_origin_check CHECK (origin_type IN ('SOURCE_DERIVED','ORIGINAL_SYNTHESIS')),
  CONSTRAINT astrology_rule_status_check CHECK (status IN ('DRAFT','IN_REVIEW','APPROVED','REJECTED','DEPRECATED')),
  CONSTRAINT astrology_rule_effect_nonempty CHECK (btrim(effect_template) <> ''),
  CONSTRAINT astrology_rule_hash_format CHECK (
    content_hash_sha256 IS NULL OR content_hash_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT astrology_rule_attestation_hash_format CHECK (
    originality_attestation_content_hash_sha256 IS NULL
    OR originality_attestation_content_hash_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT astrology_rule_approved_metadata_check CHECK (
    (status <> 'APPROVED' AND status <> 'DEPRECATED')
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND content_hash_sha256 IS NOT NULL)
  ),
  CONSTRAINT astrology_rule_unique_version UNIQUE (rule_id, version_number),
  CONSTRAINT astrology_rule_id_rule_unique UNIQUE (id, rule_id)
);

ALTER TABLE public.astrology_rules
  ADD CONSTRAINT astrology_rules_active_version_same_rule_fk
  FOREIGN KEY (active_version_id, id)
  REFERENCES public.astrology_rule_versions(id, rule_id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE public.rule_version_source_lineage (
  rule_version_id UUID NOT NULL REFERENCES public.astrology_rule_versions(id) ON DELETE RESTRICT,
  edition_id UUID NOT NULL REFERENCES public.source_editions(id) ON DELETE RESTRICT,
  source_role TEXT NOT NULL DEFAULT 'PRIMARY',
  chapter TEXT,
  verse_ref TEXT,
  page_range TEXT,
  source_location_note TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (rule_version_id, edition_id),
  CONSTRAINT rule_lineage_source_role_check CHECK (
    source_role IN ('PRIMARY','QUALIFYING','CONTRADICTION')
  )
);

ALTER TABLE public.knowledge_chunks
  ADD CONSTRAINT knowledge_chunks_id_edition_unique UNIQUE (id, edition_id);

CREATE TABLE public.evidence_citations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_version_id UUID NOT NULL,
  edition_id UUID NOT NULL,
  chunk_id UUID,
  chapter TEXT,
  verse_range TEXT,
  page_range TEXT,
  fact_path_selectors TEXT[] NOT NULL DEFAULT '{}',
  quote_excerpt TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT evidence_citation_rule_lineage_fk
    FOREIGN KEY (rule_version_id, edition_id)
    REFERENCES public.rule_version_source_lineage(rule_version_id, edition_id)
    ON DELETE RESTRICT,
  CONSTRAINT evidence_citation_chunk_edition_fk
    FOREIGN KEY (chunk_id, edition_id)
    REFERENCES public.knowledge_chunks(id, edition_id)
    ON DELETE RESTRICT,
  CONSTRAINT evidence_citation_selectors_nonempty CHECK (
    array_position(fact_path_selectors, NULL) IS NULL
  )
);

CREATE TABLE public.rule_approval_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_version_id UUID NOT NULL REFERENCES public.astrology_rule_versions(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  rationale TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT rule_approval_event_type_check CHECK (
    event_type IN ('SUBMITTED','APPROVED','REJECTED','DEPRECATED')
  ),
  CONSTRAINT rule_approval_event_from_check CHECK (
    from_status IN ('DRAFT','IN_REVIEW','APPROVED','REJECTED','DEPRECATED')
  ),
  CONSTRAINT rule_approval_event_to_check CHECK (
    to_status IN ('DRAFT','IN_REVIEW','APPROVED','REJECTED','DEPRECATED')
  ),
  CONSTRAINT rule_approval_event_rationale_nonempty CHECK (btrim(rationale) <> '')
);

-- ---------------------------------------------------------------------------
-- Seed helper registry entries are held entirely in immutable JSON snapshots.
-- ---------------------------------------------------------------------------
INSERT INTO public.rule_registry_versions (
  registry_name, registry_version, definition_jsonb, content_hash_sha256, status
)
VALUES
(
  'FACT_SELECTOR',
  '1.0',
  $json$
  {
    "version":"1.0",
    "selectors":[
      {"pattern":"^ascendant\\.(sign|nakshatra)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(house_number|nakshatra_number|pada)$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE","IN","NOT_IN"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(sign|dignity|nakshatra)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(retrograde|combust|meets_classical_minimum)$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn)\\.(degree_in_sign|strength_ratio|total_virupas)$","valueType":"number","operators":["GT","GTE","LT","LTE"]},
      {"pattern":"^house\\.(1[0-2]|[1-9])\\.lord$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^house\\.(1[0-2]|[1-9])\\.(occupants|aspecting_planets)$","valueType":"enum_array","operators":["CONTAINS","NOT_CONTAINS","CONTAINS_ANY","IS_EMPTY","LEN_EQ","LEN_GTE"]},
      {"pattern":"^varga\\.(D1|D2|D3|D4|D7|D9|D10|D12|D16|D20|D24|D27|D30|D40|D45|D60)\\.planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(sign|dignity)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^varga\\.(D1|D2|D3|D4|D7|D9|D10|D12|D16|D20|D24|D27|D30|D40|D45|D60)\\.planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.house_number$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE"]},
      {"pattern":"^shadbala\\.(sun|moon|mars|mercury|jupiter|venus|saturn)\\.strength_ratio$","valueType":"number","operators":["GT","GTE","LT","LTE"]},
      {"pattern":"^shadbala\\.(sun|moon|mars|mercury|jupiter|venus|saturn)\\.meets_classical_minimum$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^bhava_bala\\.(1[0-2]|[1-9])\\.total_virupas$","valueType":"number","operators":["GT","GTE","LT","LTE"]},
      {"pattern":"^dasha\\.current\\.mahadasha\\.lord$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^dasha\\.current\\.antardasha\\.sub_lord$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^dasha\\.current\\.pratyantardasha\\.pratyantar_lord$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^ashtakavarga\\.(sav|bav\\.(sun|moon|mars|mercury|jupiter|venus|saturn))\\.sign_[a-z]+$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE"]},
      {"pattern":"^transit\\.(jupiter|saturn|rahu|ketu|sun|moon|mars|mercury|venus)\\.(natal_lagna_house|chandra_lagna_house|ashtakavarga_bindus)$","valueType":"integer","operators":["EQ","NEQ","GT","GTE","LT","LTE"]},
      {"pattern":"^transit\\.sade_sati\\.active$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^transit\\.sade_sati\\.phase$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]},
      {"pattern":"^yoga\\.[a-z0-9_]+\\.present$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^dosha\\.[a-z0-9_]+\\.present$","valueType":"boolean","operators":["EQ"]},
      {"pattern":"^jaimini\\.(atmakaraka|amatyakaraka|karakamsa_navamsha_sign)$","valueType":"enum","operators":["EQ","NEQ","IN","NOT_IN"]}
    ]
  }
  $json$::jsonb,
  repeat('0',64),
  'APPROVED'
),
(
  'TEMPLATE_VARIABLE',
  '1.0',
  $json$
  {
    "version":"1.0",
    "variables":[
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.house_number$","valueType":"integer"},
      {"pattern":"^planet\\.(sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\\.(sign|dignity)$","valueType":"enum"},
      {"pattern":"^dasha\\.current\\.mahadasha\\.lord$","valueType":"enum"},
      {"pattern":"^dasha\\.current\\.antardasha\\.sub_lord$","valueType":"enum"},
      {"pattern":"^matched\\.(primary_value|primary_evidence_id)$","valueType":"string"}
    ]
  }
  $json$::jsonb,
  repeat('0',64),
  'APPROVED'
),
(
  'CONTRADICTION_CODE',
  '1.0',
  $json$
  {
    "version":"1.0",
    "codes":[
      {"code":"CONTRA_SHADBALA_BELOW_MINIMUM","severity":"QUALIFYING","resolutionPolicy":"QUALIFICATION_ONLY","requiredEvidenceCategories":["STRENGTH"],"allowedMitigationCode":null,"predicateSpec":{"op":"LEAF","selector":"shadbala.sun.meets_classical_minimum","operator":"EQ","value":false},"statementTemplate":"A classical strength requirement is not met and qualifies this interpretation."},
      {"code":"CONTRA_PLANET_COMBUST_OR_RETROGRADE","severity":"MATERIAL","resolutionPolicy":"NEVER_AUTO_RESOLVED","requiredEvidenceCategories":["DIGNITY"],"allowedMitigationCode":null,"predicateSpec":{"op":"LEAF","selector":"planet.sun.combust","operator":"EQ","value":true},"statementTemplate":"A dignity or motion condition materially qualifies the indicated planetary factor."},
      {"code":"CONTRA_ADVERSE_GOCHARA_TRANSIT","severity":"MATERIAL","resolutionPolicy":"RESOLVED_ONLY_BY_REGISTERED_MITIGATOR","requiredEvidenceCategories":["TRANSIT"],"allowedMitigationCode":"REGISTERED_GOCHARA_MITIGATOR_REQUIRED","predicateSpec":{"op":"LEAF","selector":"transit.sade_sati.active","operator":"EQ","value":true},"statementTemplate":"A concurrent transit condition materially qualifies the timing interpretation."},
      {"code":"CONTRA_DASHA_NATAL_DIVERGENCE","severity":"QUALIFYING","resolutionPolicy":"QUALIFICATION_ONLY","requiredEvidenceCategories":["DASHA","NATAL"],"allowedMitigationCode":null,"predicateSpec":{"op":"LEAF","selector":"dasha.current.mahadasha.lord","operator":"EQ","value":"Saturn"},"statementTemplate":"The timing indication must be qualified against natal structural evidence."}
    ],
    "limitations":[
      {"code":"RULE_SKIPPED_REGISTRY_INCOMPATIBLE","message":"A rule uses an unknown or incompatible registry version and was skipped."},
      {"code":"TEMPLATE_VARIABLE_UNAVAILABLE","message":"A registered template value is unavailable; the affected rule was suppressed."},
      {"code":"SOURCE_TEXT_WITHHELD_BY_LICENSE","message":"Source-derived text was withheld because current usage rights do not permit transmission."},
      {"code":"SHADBALA_PROVISIONAL_LIMITED","message":"Complete classical Shadbala evidence is unavailable; strength conclusions are limited."},
      {"code":"TRANSIT_WINDOW_CLAMPED","message":"The requested transit horizon was reduced to the supported scan boundary."},
      {"code":"TIMING_SCAN_DISABLED_EXACT_ONLY_BY_EPHEMERIS","message":"The configured ephemeris provider does not support the requested timing scan."}
    ]
  }
  $json$::jsonb,
  repeat('0',64),
  'APPROVED'
);

UPDATE public.rule_registry_versions
   SET content_hash_sha256 = encode(digest(convert_to(definition_jsonb::text, 'UTF8'), 'sha256'), 'hex');

-- ---------------------------------------------------------------------------
-- Rule identity/version tables.
-- ---------------------------------------------------------------------------
CREATE TABLE public.astrology_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_code TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL,
  school TEXT NOT NULL,
  title TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  active_version_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT astrology_rules_code_format CHECK (rule_code ~ '^[A-Z][A-Z0-9_]{2,95}$'),
  CONSTRAINT astrology_rules_domain_nonempty CHECK (btrim(domain) <> ''),
  CONSTRAINT astrology_rules_school_check CHECK (school IN ('PARASHARI','JAIMINI','SHARED_CLASSICAL')),
  CONSTRAINT astrology_rules_title_nonempty CHECK (btrim(title) <> ''),
  CONSTRAINT astrology_rules_active_pointer_check CHECK (NOT is_active OR active_version_id IS NOT NULL)
);

CREATE TABLE public.astrology_rule_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id UUID NOT NULL REFERENCES public.astrology_rules(id) ON DELETE RESTRICT,
  version_number INTEGER NOT NULL,
  fact_registry_version TEXT NOT NULL,
  template_registry_version TEXT NOT NULL,
  contradiction_registry_version TEXT NOT NULL,
  analytical_pillar TEXT NOT NULL,
  evidence_role TEXT NOT NULL,
  rule_system TEXT NOT NULL,
  origin_type TEXT NOT NULL,
  originality_attestation TEXT,
  originality_attested_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  originality_attested_at TIMESTAMPTZ,
  originality_attestation_content_hash_sha256 TEXT,
  condition_spec JSONB NOT NULL,
  effect_template TEXT NOT NULL,
  qualification_conditions TEXT[] NOT NULL DEFAULT '{}',
  contradiction_notes TEXT[] NOT NULL DEFAULT '{}',
  contradiction_codes TEXT[] NOT NULL DEFAULT '{}',
  limitation_codes TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  content_hash_sha256 TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT astrology_rule_version_number_positive CHECK (version_number > 0),
  CONSTRAINT astrology_rule_fact_registry_format CHECK (fact_registry_version ~ '^[0-9]+\.[0-9]+$'),
  CONSTRAINT astrology_rule_template_registry_format CHECK (template_registry_version ~ '^[0-9]+\.[0-9]+$'),
  CONSTRAINT astrology_rule_contradiction_registry_format CHECK (contradiction_registry_version ~ '^[0-9]+\.[0-9]+$'),
  CONSTRAINT astrology_rule_pillar_check CHECK (
    analytical_pillar IN ('NATAL_D1','DIVISIONAL_VARGA','PLANETARY_STRENGTH','DASHA','TRANSIT','ASHTAKAVARGA','JAIMINI','PANCHANGA')
  ),
  CONSTRAINT astrology_rule_evidence_role_check CHECK (evidence_role IN ('PRIMARY','QUALIFYING','CONTEXTUAL')),
  CONSTRAINT astrology_rule_system_check CHECK (rule_system IN ('PARASHARI','JAIMINI','SHARED_CLASSICAL')),
  CONSTRAINT astrology_rule_origin_check CHECK (origin_type IN ('SOURCE_DERIVED','ORIGINAL_SYNTHESIS')),
  CONSTRAINT astrology_rule_status_check CHECK (status IN ('DRAFT','IN_REVIEW','APPROVED','REJECTED','DEPRECATED')),
  CONSTRAINT astrology_rule_effect_nonempty CHECK (btrim(effect_template) <> ''),
  CONSTRAINT astrology_rule_hash_format CHECK (content_hash_sha256 IS NULL OR content_hash_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT astrology_rule_attestation_hash_format CHECK (
    originality_attestation_content_hash_sha256 IS NULL
    OR originality_attestation_content_hash_sha256 ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT astrology_rule_approved_metadata_check CHECK (
    (status NOT IN ('APPROVED','DEPRECATED'))
    OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND content_hash_sha256 IS NOT NULL)
  ),
  CONSTRAINT astrology_rule_unique_version UNIQUE (rule_id, version_number),
  CONSTRAINT astrology_rule_id_rule_unique UNIQUE (id, rule_id)
);

ALTER TABLE public.astrology_rules
  ADD CONSTRAINT astrology_rules_active_version_same_rule_fk
  FOREIGN KEY (active_version_id, id)
  REFERENCES public.astrology_rule_versions(id, rule_id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE public.rule_version_source_lineage (
  rule_version_id UUID NOT NULL REFERENCES public.astrology_rule_versions(id) ON DELETE RESTRICT,
  edition_id UUID NOT NULL REFERENCES public.source_editions(id) ON DELETE RESTRICT,
  source_role TEXT NOT NULL DEFAULT 'PRIMARY',
  chapter TEXT,
  verse_ref TEXT,
  page_range TEXT,
  source_location_note TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (rule_version_id, edition_id),
  CONSTRAINT rule_lineage_source_role_check CHECK (source_role IN ('PRIMARY','QUALIFYING','CONTRADICTION'))
);

ALTER TABLE public.knowledge_chunks
  ADD CONSTRAINT knowledge_chunks_id_edition_unique UNIQUE (id, edition_id);

CREATE TABLE public.evidence_citations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_version_id UUID NOT NULL,
  edition_id UUID NOT NULL,
  chunk_id UUID,
  chapter TEXT,
  verse_range TEXT,
  page_range TEXT,
  fact_path_selectors TEXT[] NOT NULL DEFAULT '{}',
  quote_excerpt TEXT,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT evidence_citation_rule_lineage_fk
    FOREIGN KEY (rule_version_id, edition_id)
    REFERENCES public.rule_version_source_lineage(rule_version_id, edition_id)
    ON DELETE RESTRICT,
  CONSTRAINT evidence_citation_chunk_edition_fk
    FOREIGN KEY (chunk_id, edition_id)
    REFERENCES public.knowledge_chunks(id, edition_id)
    ON DELETE RESTRICT,
  CONSTRAINT evidence_citation_selectors_nonempty CHECK (
    array_position(fact_path_selectors, NULL) IS NULL
  )
);

CREATE TABLE public.rule_approval_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_version_id UUID NOT NULL REFERENCES public.astrology_rule_versions(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  rationale TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT rule_approval_event_type_check CHECK (event_type IN ('SUBMITTED','APPROVED','REJECTED','DEPRECATED')),
  CONSTRAINT rule_approval_event_from_check CHECK (from_status IN ('DRAFT','IN_REVIEW','APPROVED','REJECTED','DEPRECATED')),
  CONSTRAINT rule_approval_event_to_check CHECK (to_status IN ('DRAFT','IN_REVIEW','APPROVED','REJECTED','DEPRECATED')),
  CONSTRAINT rule_approval_event_rationale_nonempty CHECK (btrim(rationale) <> '')
);

-- ---------------------------------------------------------------------------
-- Registry lookup and validation helpers.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rule_registry_definition(
  p_registry_name TEXT,
  p_registry_version TEXT
)
RETURNS JSONB
LANGUAGE SQL
STABLE
AS $$
  SELECT definition_jsonb
    FROM public.rule_registry_versions
   WHERE registry_name = p_registry_name
     AND registry_version = p_registry_version
     AND status = 'APPROVED';
$$;

CREATE OR REPLACE FUNCTION public.validate_rule_condition_ast(
  p_ast JSONB,
  p_registry_version TEXT,
  p_depth INTEGER DEFAULT 0
)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_op TEXT;
  v_child JSONB;
  v_children JSONB;
  v_selector TEXT;
  v_operator TEXT;
  v_value JSONB;
  v_definition JSONB;
  v_selector_def JSONB;
  v_selector_count INTEGER;
  v_total INTEGER := 1;
  v_type TEXT;
BEGIN
  IF p_depth > 8 THEN
    RAISE EXCEPTION 'Rule AST exceeds maximum depth' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(p_ast) <> 'object' THEN
    RAISE EXCEPTION 'Rule AST node must be an object' USING ERRCODE = '23514';
  END IF;

  v_op := p_ast->>'op';
  IF v_op IN ('ALL','ANY') THEN
    IF (SELECT count(*) FROM jsonb_object_keys(p_ast)) <> 2
       OR jsonb_typeof(p_ast->'children') <> 'array'
       OR jsonb_array_length(p_ast->'children') NOT BETWEEN 1 AND 16 THEN
      RAISE EXCEPTION 'ALL/ANY AST nodes require only op and 1..16 children' USING ERRCODE = '23514';
    END IF;
    v_children := p_ast->'children';
    FOR v_child IN SELECT value FROM jsonb_array_elements(v_children) LOOP
      v_total := v_total + public.validate_rule_condition_ast(v_child,p_registry_version,p_depth+1);
    END LOOP;
  ELSIF v_op = 'NOT' THEN
    IF (SELECT count(*) FROM jsonb_object_keys(p_ast)) <> 2
       OR NOT (p_ast ? 'child') THEN
      RAISE EXCEPTION 'NOT AST nodes require only op and child' USING ERRCODE = '23514';
    END IF;
    v_total := v_total + public.validate_rule_condition_ast(p_ast->'child',p_registry_version,p_depth+1);
  ELSIF v_op = 'LEAF' THEN
    IF (SELECT count(*) FROM jsonb_object_keys(p_ast)) <> 4
       OR NOT (p_ast ? 'selector')
       OR NOT (p_ast ? 'operator')
       OR NOT (p_ast ? 'value') THEN
      RAISE EXCEPTION 'LEAF AST nodes require only op, selector, operator and value' USING ERRCODE = '23514';
    END IF;
    v_selector := p_ast->>'selector';
    v_operator := p_ast->>'operator';
    v_value := p_ast->'value';

    SELECT definition_jsonb INTO v_definition
      FROM public.rule_registry_versions
     WHERE registry_name = 'FACT_SELECTOR'
       AND registry_version = p_registry_version
       AND status = 'APPROVED';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unknown or retired fact registry version %', p_registry_version
        USING ERRCODE = '23514';
    END IF;

    SELECT count(*), min(item::text)::jsonb
      INTO v_selector_count, v_selector_def
      FROM jsonb_array_elements(v_definition->'selectors') AS item
     WHERE v_selector ~ (item->>'pattern');
    IF v_selector_count <> 1 THEN
      RAISE EXCEPTION 'Selector % is unknown or ambiguously registered', v_selector
        USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements_text(v_selector_def->'operators') allowed(op)
       WHERE allowed.op = v_operator
    ) THEN
      RAISE EXCEPTION 'Operator % is not allowed for selector %',v_operator,v_selector
        USING ERRCODE = '23514';
    END IF;

    v_type := v_selector_def->>'valueType';
    IF v_type = 'boolean' AND jsonb_typeof(v_value) <> 'boolean' THEN
      RAISE EXCEPTION 'Boolean selector % requires a boolean value',v_selector USING ERRCODE = '23514';
    ELSIF v_type IN ('integer','number') AND jsonb_typeof(v_value) <> 'number' THEN
      RAISE EXCEPTION 'Numeric selector % requires a number',v_selector USING ERRCODE = '23514';
    ELSIF v_type IN ('enum','string') AND jsonb_typeof(v_value) <> 'string'
          AND NOT (v_operator IN ('IN','NOT_IN') AND jsonb_typeof(v_value) = 'array') THEN
      RAISE EXCEPTION 'Enum/string selector % requires a string or registered IN array',v_selector USING ERRCODE = '23514';
    ELSIF v_type = 'enum_array' AND jsonb_typeof(v_value) NOT IN ('string','array') THEN
      RAISE EXCEPTION 'Enum-array selector % requires string/array value',v_selector USING ERRCODE = '23514';
    END IF;

    IF v_type = 'integer' AND jsonb_typeof(v_value)='number'
       AND (v_value::text !~ '^-?[0-9]+$') THEN
      RAISE EXCEPTION 'Integer selector % requires an integer value',v_selector USING ERRCODE = '23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown rule AST operator %',coalesce(v_op,'NULL') USING ERRCODE = '23514';
  END IF;

  IF v_total > 64 THEN
    RAISE EXCEPTION 'Rule AST exceeds maximum 64 nodes' USING ERRCODE = '23514';
  END IF;
  RETURN v_total;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_rule_template(
  p_template TEXT,
  p_registry_version TEXT
)
RETURNS VOID
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_definition JSONB;
  v_match TEXT[];
  v_variable TEXT;
  v_count INTEGER;
  v_clean TEXT;
BEGIN
  IF p_template IS NULL OR btrim(p_template) = '' OR length(p_template) > 5000 THEN
    RAISE EXCEPTION 'Rule template must be non-empty and <= 5000 characters' USING ERRCODE = '23514';
  END IF;
  IF p_template ~ '[[:cntrl:]]'
     OR p_template LIKE '%{% %'
     OR position('{%' IN p_template) > 0
     OR position('{#' IN p_template) > 0
     OR position('<script' IN lower(p_template)) > 0
     OR position('| ' IN p_template) > 0
     OR position('[' IN p_template) > 0
     OR position(']' IN p_template) > 0
     OR p_template ~* '\b(eval|exec|format)\s*\(' THEN
    RAISE EXCEPTION 'Rule template contains forbidden executable syntax' USING ERRCODE = '23514';
  END IF;

  v_clean := regexp_replace(p_template, '\{\{[a-z][a-z0-9_.]{1,95}\}\}', '', 'g');
  IF position('{{' IN v_clean) > 0 OR position('}}' IN v_clean) > 0 THEN
    RAISE EXCEPTION 'Rule template contains a malformed placeholder' USING ERRCODE = '23514';
  END IF;

  SELECT definition_jsonb INTO v_definition
    FROM public.rule_registry_versions
   WHERE registry_name = 'TEMPLATE_VARIABLE'
     AND registry_version = p_registry_version
     AND status = 'APPROVED';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown or retired template registry version %',p_registry_version
      USING ERRCODE = '23514';
  END IF;

  FOR v_match IN
    SELECT regexp_matches(p_template,'\{\{([a-z][a-z0-9_.]{1,95})\}\}','g')
  LOOP
    v_variable := v_match[1];
    SELECT count(*) INTO v_count
      FROM jsonb_array_elements(v_definition->'variables') item
     WHERE v_variable ~ (item->>'pattern');
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'Template variable {{%}} is not registered exactly once',v_variable
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_rule_version_for_submission(p_rule_version_id UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  rv RECORD;
  v_lineage_count INTEGER;
  v_citation_count INTEGER;
  v_bad_edition_count INTEGER;
  v_conflict_count INTEGER;
  v_note TEXT;
  v_code TEXT;
BEGIN
  SELECT * INTO rv FROM public.astrology_rule_versions WHERE id = p_rule_version_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rule version does not exist' USING ERRCODE = '23503';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.rule_registry_versions
                  WHERE registry_name='FACT_SELECTOR' AND registry_version=rv.fact_registry_version AND status='APPROVED')
     OR NOT EXISTS (SELECT 1 FROM public.rule_registry_versions
                  WHERE registry_name='TEMPLATE_VARIABLE' AND registry_version=rv.template_registry_version AND status='APPROVED')
     OR NOT EXISTS (SELECT 1 FROM public.rule_registry_versions
                  WHERE registry_name='CONTRADICTION_CODE' AND registry_version=rv.contradiction_registry_version AND status='APPROVED') THEN
    RAISE EXCEPTION 'Rule references an unknown or retired registry pin' USING ERRCODE = '23514';
  END IF;

  PERFORM public.validate_rule_condition_ast(rv.condition_spec,rv.fact_registry_version,0);
  PERFORM public.validate_rule_template(rv.effect_template,rv.template_registry_version);

  FOREACH v_note IN ARRAY rv.qualification_conditions LOOP
    PERFORM public.validate_rule_template(v_note,rv.template_registry_version);
  END LOOP;
  FOREACH v_note IN ARRAY rv.contradiction_notes LOOP
    PERFORM public.validate_rule_template(v_note,rv.template_registry_version);
  END LOOP;

  SELECT definition_jsonb INTO rv
    FROM public.rule_registry_versions
   WHERE registry_name='CONTRADICTION_CODE'
     AND registry_version=rv.contradiction_registry_version
     AND status='APPROVED';

  FOREACH v_code IN ARRAY rv.contradiction_codes LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(rv.definition_jsonb->'codes') item
       WHERE item->>'code'=v_code
    ) THEN
      RAISE EXCEPTION 'Contradiction code % is not in pinned registry',v_code USING ERRCODE = '23514';
    END IF;
  END LOOP;
  FOREACH v_code IN ARRAY rv.limitation_codes LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(rv.definition_jsonb->'limitations') item
       WHERE item->>'code'=v_code
    ) THEN
      RAISE EXCEPTION 'Limitation code % is not in pinned registry',v_code USING ERRCODE = '23514';
    END IF;
  END LOOP;

  SELECT count(*) INTO v_lineage_count
    FROM public.rule_version_source_lineage
   WHERE rule_version_id=p_rule_version_id;

  IF rv.origin_type='SOURCE_DERIVED' AND v_lineage_count=0 THEN
    RAISE EXCEPTION 'SOURCE_DERIVED rules require at least one source edition lineage row' USING ERRCODE = '23514';
  END IF;
  IF rv.origin_type='ORIGINAL_SYNTHESIS' AND v_lineage_count>0 THEN
    RAISE EXCEPTION 'A rule with identifiable source lineage must be classified SOURCE_DERIVED' USING ERRCODE = '23514';
  END IF;

  IF rv.origin_type='ORIGINAL_SYNTHESIS' THEN
    IF NULLIF(btrim(rv.originality_attestation),'') IS NULL
       OR rv.originality_attested_by IS DISTINCT FROM rv.created_by
       OR rv.originality_attested_at IS NULL THEN
      RAISE EXCEPTION 'ORIGINAL_SYNTHESIS requires creator originality attestation' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT count(*) INTO v_bad_edition_count
      FROM public.rule_version_source_lineage l
      JOIN public.source_editions se ON se.id=l.edition_id
     WHERE l.rule_version_id=p_rule_version_id
       AND (
         NOT COALESCE(se.allow_storage,FALSE)
         OR NOT COALESCE(se.allow_extraction_transform,FALSE)
         OR NOT COALESCE(se.allow_retrieval,FALSE)
         OR NOT COALESCE(se.allow_commercial_use,FALSE)
         OR se.license_status NOT IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
         OR NULLIF(btrim(se.license_evidence_ref),'') IS NULL
         OR (se.effective_from IS NOT NULL AND se.effective_from>CURRENT_DATE)
         OR (se.expires_at IS NOT NULL AND se.expires_at<=CURRENT_DATE)
       );
    IF v_bad_edition_count>0 THEN
      RAISE EXCEPTION 'Every SOURCE_DERIVED lineage edition must have active storage/extraction/retrieval/commercial rights and valid license evidence' USING ERRCODE = '23514';
    END IF;

    SELECT count(*) INTO v_citation_count
      FROM public.evidence_citations
     WHERE rule_version_id=p_rule_version_id;
    IF v_citation_count=0 THEN
      RAISE EXCEPTION 'SOURCE_DERIVED rule versions require at least one evidence citation' USING ERRCODE = '23514';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_rule_version_content_hash(p_rule_version_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  rv RECORD;
  v_lineage JSONB;
  v_payload JSONB;
BEGIN
  SELECT * INTO rv FROM public.astrology_rule_versions WHERE id=p_rule_version_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'edition_id',edition_id,
      'source_role',source_role,
      'chapter',chapter,
      'verse_ref',verse_ref,
      'page_range',page_range,
      'source_location_note',source_location_note
    ) ORDER BY edition_id),
    '[]'::jsonb
  ) INTO v_lineage
  FROM public.rule_version_source_lineage
  WHERE rule_version_id=p_rule_version_id;

  v_payload := jsonb_build_object(
    'rule_id',rv.rule_id,
    'version_number',rv.version_number,
    'fact_registry_version',rv.fact_registry_version,
    'template_registry_version',rv.template_registry_version,
    'contradiction_registry_version',rv.contradiction_registry_version,
    'analytical_pillar',rv.analytical_pillar,
    'evidence_role',rv.evidence_role,
    'rule_system',rv.rule_system,
    'origin_type',rv.origin_type,
    'originality_attestation',rv.originality_attestation,
    'originality_attested_by',rv.originality_attested_by,
    'originality_attested_at',rv.originality_attested_at,
    'condition_spec',rv.condition_spec,
    'effect_template',rv.effect_template,
    'qualification_conditions',to_jsonb(rv.qualification_conditions),
    'contradiction_notes',to_jsonb(rv.contradiction_notes),
    'contradiction_codes',to_jsonb(rv.contradiction_codes),
    'limitation_codes',to_jsonb(rv.limitation_codes),
    'source_lineage',v_lineage
  );
  RETURN encode(digest(convert_to(v_payload::text,'UTF8'),'sha256'),'hex');
END;
$$;

-- ---------------------------------------------------------------------------
-- Source lineage and citation rows are writable only while the parent version
-- is a draft and are immutable after insert.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_rule_lineage_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
  edition RECORD;
BEGIN
  SELECT status INTO parent_status
    FROM public.astrology_rule_versions
   WHERE id=NEW.rule_version_id
   FOR SHARE;
  IF NOT FOUND OR parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Source lineage can be added only to an existing DRAFT rule version' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO edition FROM public.source_editions WHERE id=NEW.edition_id;
  IF NOT FOUND
     OR NOT COALESCE(edition.allow_storage,FALSE)
     OR NOT COALESCE(edition.allow_extraction_transform,FALSE)
     OR edition.license_status NOT IN ('LICENSED','PUBLIC_DOMAIN_VERIFIED')
     OR NULLIF(btrim(edition.license_evidence_ref),'') IS NULL
     OR (edition.effective_from IS NOT NULL AND edition.effective_from>CURRENT_DATE)
     OR (edition.expires_at IS NOT NULL AND edition.expires_at<=CURRENT_DATE) THEN
    RAISE EXCEPTION 'Source edition is not eligible for rule-extraction lineage' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_rule_child_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Submitted rule lineage, evidence citations and governance events are append-only'
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_evidence_citation_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  rv RECORD;
  edition RECORD;
  selector TEXT;
BEGIN
  SELECT * INTO rv FROM public.astrology_rule_versions WHERE id=NEW.rule_version_id;
  IF NOT FOUND OR rv.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Evidence citations can be added only to a DRAFT rule version' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.rule_version_source_lineage
     WHERE rule_version_id=NEW.rule_version_id AND edition_id=NEW.edition_id
  ) THEN
    RAISE EXCEPTION 'Citation edition must be present in this rule version source lineage' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO edition FROM public.source_editions WHERE id=NEW.edition_id;
  IF NEW.quote_excerpt IS NOT NULL AND NOT COALESCE(edition.allow_verbatim_quote,FALSE) THEN
    RAISE EXCEPTION 'Verbatim quote excerpt requires allow_verbatim_quote' USING ERRCODE = '42501';
  END IF;

  FOREACH selector IN ARRAY NEW.fact_path_selectors LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM jsonb_array_elements(
          (SELECT definition_jsonb->'selectors'
             FROM public.rule_registry_versions
            WHERE registry_name='FACT_SELECTOR'
              AND registry_version=rv.fact_registry_version
              AND status='APPROVED')
        ) item
       WHERE selector ~ (item->>'pattern')
    ) THEN
      RAISE EXCEPTION 'Citation fact selector % is not registered',selector USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rule_lineage_validate_insert
BEFORE INSERT ON public.rule_version_source_lineage
FOR EACH ROW EXECUTE FUNCTION public.validate_rule_lineage_insert();

CREATE TRIGGER rule_lineage_immutable
BEFORE UPDATE OR DELETE ON public.rule_version_source_lineage
FOR EACH ROW EXECUTE FUNCTION public.reject_rule_child_mutation();

CREATE TRIGGER evidence_citation_validate_insert
BEFORE INSERT ON public.evidence_citations
FOR EACH ROW EXECUTE FUNCTION public.validate_evidence_citation_insert();

CREATE TRIGGER evidence_citation_immutable
BEFORE UPDATE OR DELETE ON public.evidence_citations
FOR EACH ROW EXECUTE FUNCTION public.reject_rule_child_mutation();

-- ---------------------------------------------------------------------------
-- Submission/approval event and immutable version transition enforcement.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_rule_approval_event()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  creator UUID;
  current_status TEXT;
  reviewer_role TEXT;
BEGIN
  SELECT created_by,status INTO creator,current_status
    FROM public.astrology_rule_versions
   WHERE id=NEW.rule_version_id
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rule version does not exist' USING ERRCODE = '23503';
  END IF;

  SELECT role INTO reviewer_role
    FROM public.editorial_role_grants
   WHERE user_id=NEW.reviewer_id;
  IF reviewer_role IS NULL OR reviewer_role <> 'astrology_editor' THEN
    RAISE EXCEPTION 'Reviewer lacks server-managed astrology_editor authority' USING ERRCODE = '42501';
  END IF;

  IF NEW.created_at IS DISTINCT FROM transaction_timestamp() THEN
    RAISE EXCEPTION 'Rule approval event timestamp must be server-generated' USING ERRCODE = '22023';
  END IF;

  IF NEW.from_status <> current_status THEN
    RAISE EXCEPTION 'Rule approval event from_status does not match current rule status' USING ERRCODE = '23514';
  END IF;

  IF NEW.event_type='SUBMITTED' THEN
    IF current_status <> 'DRAFT' OR NEW.to_status <> 'IN_REVIEW' THEN
      RAISE EXCEPTION 'Invalid rule submission transition' USING ERRCODE = '23514';
    END IF;
    PERFORM public.validate_rule_version_for_submission(NEW.rule_version_id);
  ELSIF NEW.event_type='APPROVED' THEN
    IF current_status <> 'IN_REVIEW' OR NEW.to_status <> 'APPROVED' OR NEW.reviewer_id=creator THEN
      RAISE EXCEPTION 'Approval requires an independent astrology_editor' USING ERRCODE = '42501';
    END IF;
    PERFORM public.validate_rule_version_for_submission(NEW.rule_version_id);
  ELSIF NEW.event_type='REJECTED' THEN
    IF current_status <> 'IN_REVIEW' OR NEW.to_status <> 'REJECTED' OR NEW.reviewer_id=creator THEN
      RAISE EXCEPTION 'Rule rejection requires independent editor review' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.event_type='DEPRECATED' THEN
    IF current_status <> 'APPROVED' OR NEW.to_status <> 'DEPRECATED' THEN
      RAISE EXCEPTION 'Only approved rules can be deprecated' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_rule_version_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  event_row RECORD;
  expected_event TEXT;
  calculated_hash TEXT;
BEGIN
  IF NEW.rule_id IS DISTINCT FROM OLD.rule_id
     OR NEW.version_number IS DISTINCT FROM OLD.version_number
     OR NEW.fact_registry_version IS DISTINCT FROM OLD.fact_registry_version
     OR NEW.template_registry_version IS DISTINCT FROM OLD.template_registry_version
     OR NEW.contradiction_registry_version IS DISTINCT FROM OLD.contradiction_registry_version
     OR NEW.analytical_pillar IS DISTINCT FROM OLD.analytical_pillar
     OR NEW.evidence_role IS DISTINCT FROM OLD.evidence_role
     OR NEW.rule_system IS DISTINCT FROM OLD.rule_system
     OR NEW.origin_type IS DISTINCT FROM OLD.origin_type
     OR NEW.originality_attestation IS DISTINCT FROM OLD.originality_attestation
     OR NEW.originality_attested_by IS DISTINCT FROM OLD.originality_attested_by
     OR NEW.originality_attested_at IS DISTINCT FROM OLD.originality_attested_at
     OR NEW.condition_spec IS DISTINCT FROM OLD.condition_spec
     OR NEW.effect_template IS DISTINCT FROM OLD.effect_template
     OR NEW.qualification_conditions IS DISTINCT FROM OLD.qualification_conditions
     OR NEW.contradiction_notes IS DISTINCT FROM OLD.contradiction_notes
     OR NEW.contradiction_codes IS DISTINCT FROM OLD.contradiction_codes
     OR NEW.limitation_codes IS DISTINCT FROM OLD.limitation_codes
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Rule version content is immutable; create a new version for every content change'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    expected_event := CASE
      WHEN OLD.status='DRAFT' AND NEW.status='IN_REVIEW' THEN 'SUBMITTED'
      WHEN OLD.status='IN_REVIEW' AND NEW.status='APPROVED' THEN 'APPROVED'
      WHEN OLD.status='IN_REVIEW' AND NEW.status='REJECTED' THEN 'REJECTED'
      WHEN OLD.status='APPROVED' AND NEW.status='DEPRECATED' THEN 'DEPRECATED'
      ELSE NULL
    END;
    IF expected_event IS NULL THEN
      RAISE EXCEPTION 'Unsupported rule-version status transition' USING ERRCODE = '23514';
    END IF;

    SELECT * INTO event_row
      FROM public.rule_approval_events
     WHERE rule_version_id=OLD.id
       AND event_type=expected_event
       AND from_status=OLD.status
       AND to_status=NEW.status
       AND created_at=transaction_timestamp()
     ORDER BY created_at DESC
     LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Matching rule_approval_event is required in the same transaction' USING ERRCODE = '42501';
    END IF;

    IF expected_event='SUBMITTED' THEN
      calculated_hash := public.compute_rule_version_content_hash(OLD.id);
      NEW.content_hash_sha256 := calculated_hash;
      IF NEW.origin_type='ORIGINAL_SYNTHESIS' THEN
        NEW.originality_attestation_content_hash_sha256 := calculated_hash;
      END IF;
    ELSIF expected_event='APPROVED' THEN
      calculated_hash := public.compute_rule_version_content_hash(OLD.id);
      IF calculated_hash IS DISTINCT FROM OLD.content_hash_sha256 THEN
        RAISE EXCEPTION 'Rule content hash changed after submission' USING ERRCODE = '23514';
      END IF;
      NEW.approved_by := event_row.reviewer_id;
      NEW.approved_at := event_row.created_at;
    ELSE
      NEW.approved_by := OLD.approved_by;
      NEW.approved_at := OLD.approved_at;
    END IF;
  ELSE
    IF NEW.content_hash_sha256 IS DISTINCT FROM OLD.content_hash_sha256
       OR NEW.originality_attestation_content_hash_sha256 IS DISTINCT FROM OLD.originality_attestation_content_hash_sha256
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'Rule approval metadata can change only through a governed status transition'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_astrology_rule_active_version()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  version_rule UUID;
  version_status TEXT;
BEGIN
  IF NEW.active_version_id IS NOT NULL THEN
    SELECT rule_id,status INTO version_rule,version_status
      FROM public.astrology_rule_versions
     WHERE id=NEW.active_version_id;
    IF NOT FOUND OR version_rule <> NEW.id OR version_status <> 'APPROVED' THEN
      RAISE EXCEPTION 'active_version_id must point to an APPROVED version belonging to this rule'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.is_active AND NEW.active_version_id IS NULL THEN
    RAISE EXCEPTION 'An active astrology rule requires an active approved version'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_rule_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Rule approval events are append-only' USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER rule_approval_event_validate
BEFORE INSERT ON public.rule_approval_events
FOR EACH ROW EXECUTE FUNCTION public.validate_rule_approval_event();

CREATE TRIGGER rule_approval_event_append_only
BEFORE UPDATE OR DELETE ON public.rule_approval_events
FOR EACH ROW EXECUTE FUNCTION public.reject_rule_event_mutation();

CREATE TRIGGER rule_version_transition_validate
BEFORE UPDATE ON public.astrology_rule_versions
FOR EACH ROW EXECUTE FUNCTION public.enforce_rule_version_transition();

CREATE TRIGGER astrology_rule_active_pointer_validate
BEFORE INSERT OR UPDATE ON public.astrology_rules
FOR EACH ROW EXECUTE FUNCTION public.enforce_astrology_rule_active_version();

-- ---------------------------------------------------------------------------
-- Ownership, privileges and RLS. Approved retrieval views are introduced by
-- Plan 2.4; ai_reader remains denied all base-table privileges.
-- ---------------------------------------------------------------------------
ALTER TABLE public.rule_registry_versions OWNER TO astroworld_table_owner;
ALTER TABLE public.astrology_rules OWNER TO astroworld_table_owner;
ALTER TABLE public.astrology_rule_versions OWNER TO astroworld_table_owner;
ALTER TABLE public.rule_version_source_lineage OWNER TO astroworld_table_owner;
ALTER TABLE public.evidence_citations OWNER TO astroworld_table_owner;
ALTER TABLE public.rule_approval_events OWNER TO astroworld_table_owner;

REVOKE ALL ON TABLE
  public.rule_registry_versions,
  public.astrology_rules,
  public.astrology_rule_versions,
  public.rule_version_source_lineage,
  public.evidence_citations,
  public.rule_approval_events
FROM PUBLIC, anon, authenticated, astroworld_ai_reader, astroworld_ai_view_owner;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.astrology_rules,
  public.astrology_rule_versions
TO service_role;
GRANT SELECT, INSERT ON TABLE
  public.rule_version_source_lineage,
  public.evidence_citations,
  public.rule_approval_events
TO service_role;
GRANT SELECT ON TABLE public.rule_registry_versions TO service_role;

ALTER TABLE public.rule_registry_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rule_registry_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.astrology_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.astrology_rules FORCE ROW LEVEL SECURITY;
ALTER TABLE public.astrology_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.astrology_rule_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.rule_version_source_lineage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rule_version_source_lineage FORCE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_citations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_citations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.rule_approval_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rule_approval_events FORCE ROW LEVEL SECURITY;

-- The approved views and reader grants are deliberately deferred to Plan 2.4.
CREATE POLICY rule_registry_view_owner_select
ON public.rule_registry_versions
FOR SELECT TO astroworld_ai_view_owner
USING (status='APPROVED');

CREATE INDEX astrology_rules_active_code_idx
  ON public.astrology_rules (rule_code)
  WHERE is_active=TRUE;
CREATE INDEX astrology_rule_versions_approved_idx
  ON public.astrology_rule_versions (rule_id, version_number DESC)
  WHERE status='APPROVED';
CREATE INDEX rule_lineage_edition_idx
  ON public.rule_version_source_lineage (edition_id, rule_version_id);
CREATE INDEX evidence_citations_rule_idx
  ON public.evidence_citations (rule_version_id, edition_id);
CREATE INDEX rule_approval_events_version_created_idx
  ON public.rule_approval_events (rule_version_id, created_at DESC);

GRANT USAGE ON SCHEMA public TO astroworld_ai_view_owner;
GRANT SELECT ON TABLE public.rule_registry_versions TO astroworld_ai_view_owner;

NOTIFY pgrst, 'reload schema';

COMMIT;
