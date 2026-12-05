---
phase: 2
plan: 3
wave: 3
depends_on: ["01", "02"]
autonomous: true
user_setup: []
files_modified:
  - supabase/migrations/20261205110000_astrology_rule_governance.sql
  - backend/scripts/db/verify-rule-governance.sql
  - .github/workflows/database-integration.yml
must_haves:
  truths:
    - Every immutable rule version pins approved fact-selector, template-variable and contradiction-code registry versions plus one analytical pillar, evidence role and rule system.
    - Rule condition_spec accepts only bounded ALL/ANY/NOT/LEAF AST nodes and registered selectors/operators/types; arbitrary JSONPath, SQL, Python or executable expressions are rejected.
    - Every parameterized template field uses the exact pinned non-executable {{variable_id}} grammar and immutable variable registry; an unknown/malformed placeholder blocks approval.
    - SOURCE_DERIVED rule versions require at least one source-edition lineage row and all linked editions must have active license/evidence and rights for extraction, storage, retrieval and commercial use.
    - ORIGINAL_SYNTHESIS is lineage-free only with a non-empty content-hash-bound authorship/provenance attestation and independent astrology_editor approval.
    - An astrology_editor distinct from the rule creator must approve a valid rule version; client-supplied reviewer identities/roles cannot authorize approval.
    - Rule versions, registry definitions, source lineage after submission, citations and approval events are immutable; status transitions require a matching append-only approval event.
    - astrology_rules.active_version_id may point only to an APPROVED version belonging to the same rule.
    - Evidence citations are bound to the exact rule version and one of its source-edition lineage rows; chunk citations must match the same edition; quote excerpts require allow_verbatim_quote.
  artifacts:
    - Additive SQL migration with pinned registry snapshots/entries, rules, immutable versions, source lineage, citations, approval events and database validation triggers.
    - PostgreSQL assertions for AST/template validation, registry pins, provenance, rights, reviewer independence, active-version integrity and citation lineage.
    - pgvector-enabled PostgreSQL 16 workflow runs all three Phase 2 SQL verifier files from a clean database.
  key_links:
    - rule_registry_versions -> fact_selector_registry/template_variable_registry/contradiction_code_registry -> rule version pins -> approval validator.
    - editorial_role_grants(astrology_editor) -> rule_approval_events(reviewer_id != created_by) -> immutable version status transition.
    - astrology_rule_versions -> rule_version_source_lineage -> source_editions -> BOOL_AND(COALESCE(right,FALSE)) license eligibility.
    - evidence_citations -> (rule_version_id,edition_id) lineage pair and optional (chunk_id,edition_id) pair -> quote rights.
---

# Plan 2.3: Immutable Astrology Rule Versions, Source Lineage & Evidence Citations

<objective>
Add the database foundation for governed classical astrology rules. Each rule version must be an immutable, version-pinned, auditable object. Its condition is a restricted structural AST, its prose uses non-executable registered templates, and source-derived rules require complete rights-valid lineage. Only a server-verified independent astrology editor can approve it.

AstroWorld must never turn public source access or unreviewed notes into an approved rule. Unknown registry versions, ambiguous source origin, missing lineage, unregistered selectors/placeholders or incomplete rights all fail closed.

Output: a PostgreSQL migration for immutable rule governance, source-lineage and citation tables, plus adversarial SQL tests against PostgreSQL 16/pgvector.
</objective>

<context>
- `.gsd/SPEC.md` §§6.4.1-6.4.3, 6.5.2-6.5.4, 8.1, 8.5 and 10
- `.gsd/ROADMAP.md`, `.gsd/STATE.md`
- `.gsd/phases/1/1-PHASE-SUMMARY.md`
- `supabase/migrations/20261205085000_ai_knowledge_catalog.sql`
- `supabase/migrations/20261205100000_embedding_model_governance.sql`
- `backend/scripts/db/phase2-test-bootstrap.sql`
- `backend/scripts/db/verify-knowledge-catalog.sql`
- `backend/scripts/db/verify-embedding-models.sql`
- `.github/workflows/database-integration.yml`
</context>

<tasks>
<task type="auto" effort="high">
  <name>Add immutable registry snapshots and the astrology rule/source/citation schema</name>
  <files>
    `supabase/migrations/20261205110000_astrology_rule_governance.sql`
  </files>
  <action>
    Add pgcrypto if needed for SHA-256 database verification. Do not modify Phase 1 engine facts or add a rule executor.

    Create immutable `rule_registry_versions` rows keyed by `(registry_name, version)`, with closed names `FACT_SELECTOR`, `TEMPLATE_VARIABLE`, `CONTRADICTION_CODE`, definition JSONB, 64-hex content hash, status `APPROVED`/`RETIRED`, creator and timestamps. Seed only explicit v1.0 registry manifests; do not load any authored classical rules or source text. Create child entry tables:
    - `fact_selector_registry`: pinned version, anchored selector regex, value_type (`enum`, `integer`, `number`, `boolean`, `enum_array`), allowed_operators array and optional enum/range metadata.
    - `template_variable_registry`: pinned version, anchored variable regex, value_type and mapped fact selector or fixed match-context value.
    - `contradiction_code_registry`: pinned version, closed code, severity (`INFORMATIONAL`, `QUALIFYING`, `MATERIAL`, `BLOCKING`), resolution policy (`NEVER_AUTO_RESOLVED`, `RESOLVED_ONLY_BY_REGISTERED_MITIGATOR`, `QUALIFICATION_ONLY`), bounded predicate AST, required evidence categories, optional registered mitigator and non-executable statement template.
    All registry version/entry rows are immutable. Registry retirement is a separate status-only operation by database owner; an existing rule pin never silently switches to a newer registry.

    Seed the closed `AnalyticalPillar` values exactly from SPEC §6.5.2: NATAL_D1, DIVISIONAL_VARGA, PLANETARY_STRENGTH, DASHA, TRANSIT, ASHTAKAVARGA, JAIMINI, PANCHANGA. Use rule systems PARASHARI/JAIMINI/SHARED_CLASSICAL and evidence roles PRIMARY/QUALIFYING/CONTEXTUAL. Registry v1.0 must include the four initial contradiction codes from §6.5.3, with their exact severity, resolution, required evidence and mitigation metadata.

    Create `astrology_rules` with UUID, stable unique rule_code, domain, school, title, is_active, active_version_id, timestamps and a deferred composite FK ensuring active_version_id points to a version for the same rule.

    Create `astrology_rule_versions` with UUID, rule_id, version_number, immutable registry version pins, analytical_pillar, evidence_role, rule_system, origin_type SOURCE_DERIVED/ORIGINAL_SYNTHESIS, originality_attestation, originality_attested_by, originality_attested_at, attestation_content_hash_sha256, restricted `condition_spec` JSONB, `effect_template` TEXT, `qualification_conditions` TEXT[], `contradiction_notes` TEXT[], `contradiction_codes` TEXT[], `limitation_codes` TEXT[], status DRAFT/IN_REVIEW/APPROVED/REJECTED/DEPRECATED, content_hash_sha256, created_by, approved_by/at and timestamps. Require unique (rule_id,version_number) and unique (id,rule_id). All content/classification/pins and hashes are immutable after INSERT; only status/approval metadata can transition through governed events.

    Create `rule_version_source_lineage` with composite PK (rule_version_id, edition_id), source_role PRIMARY/QUALIFYING/CONTRADICTION, chapter/verse/page/source-location metadata, created_by/at, and unique pair used by citations. A SOURCE_DERIVED version must have >=1 linked edition before it can enter IN_REVIEW or APPROVED; original-synthesis rows may have no lineage only when the attestation requirements pass.

    Create `evidence_citations` with rule_version_id, edition_id, optional chunk_id, chapter, verse_range, page_range, fact_path_selectors, optional quote_excerpt and creator/time. Add a composite FK to the matching lineage pair and a composite `(chunk_id,edition_id)` FK to knowledge_chunks (add UNIQUE(id,edition_id) to knowledge_chunks if absent). A quote excerpt is insertable only when the edition explicitly grants allow_verbatim_quote; citations remain tied to the specific source edition and rule version.

    Assign rule/registry/lineage/citation base tables to astroworld_table_owner; ENABLE + FORCE RLS on every table; grant service_role controlled writes and astroworld_ai_view_owner SELECT only. Grant zero base access to anon/authenticated/astroworld_ai_reader. Add explicit view-owner policies for registry definitions, active approved rules/versions, lineage and citations; restrict by active status, lineage rights, evidence validity and quote rights. No `ai_readonly` views are created until Plan 2.4.

    AVOID: seeding any classical verse, claiming public-domain status, storing arbitrary Python/Jinja/SQL, allowing users to submit reviewer role, adding a rule runner, or creating a rule with incomplete/unknown source provenance.
  </action>
  <verify>
    PostgreSQL 16 assertions prove the four registries/closed enums exist, registry/definition hashes are immutable, rule-version constraints and composite source/citation lineage hold, and all new tables enforce forced RLS/role separation.
  </verify>
  <done>
    The schema can store draft rule versions with exact immutable registry pins, typed classification and structured source/citation lineage; base rule content is immutable; no AI reader base-table access is granted.
  </done>
</task>

<task type="auto" effort="high">
  <name>Enforce restricted AST, non-executable templates, source rights and two-person approval in PostgreSQL</name>
  <files>
    `supabase/migrations/20261205110000_astrology_rule_governance.sql`
  </files>
  <action>
    Implement recursive SQL validation for `condition_spec` grammar only: ALL(children[]), ANY(children[]), NOT(child), LEAF(selector,op,value). Enforce object-key allowlists, max depth 8, max 64 nodes, non-empty bounded child arrays, no arbitrary JSONPath, no unknown selectors/operators, and primitive values matching the pinned FactSelectorRegistry type/range/enum. Reject SQL/Python/eval expressions and any unknown AST node.

    Validate every text template field at submission and again inside the approval transaction: `effect_template`, every `qualification_conditions[]`, and every `contradiction_notes[]`. Allow only UTF-8 static plain text and `{{variable_id}}` placeholders matching `^[a-z][a-z0-9_.]{1,95}$`. Every placeholder must resolve through the exact pinned TemplateVariableRegistry. Reject unmatched braces, Jinja/Handlebars/Mako block delimiters, pipes/filters, bracket indexing, function-call/executable syntax, HTML/script tags, control characters and unknown variables. Validate `contradiction_codes[]`/`limitation_codes[]` against their pinned contradiction/limitation catalogs. Do not interpret template text as Markdown/HTML/code.

    Compute content_hash_sha256 in PostgreSQL over a deterministic JSONB content envelope containing rule_id, version_number, all three registry pins, analytical_pillar, evidence_role, rule_system, origin_type, condition_spec, effect_template, qualification_conditions, contradiction_notes, contradiction/limitation codes and sorted lineage keys. Use one documented serialization/hash implementation and reject client-supplied mismatch. For ORIGINAL_SYNTHESIS, require non-empty attestation, `originality_attested_by = created_by`, timestamp, and `attestation_content_hash_sha256 = content_hash_sha256`; this binds the creator attestation to the immutable payload. At approval, require an independent astrology_editor distinct from the creator to review the attestation/provenance.

    Create append-only `rule_approval_events` (SUBMITTED, APPROVED, REJECTED, DEPRECATED) with rule_version_id, from/to status, reviewer_id, rationale and server timestamp. Trigger derives reviewer role only from `editorial_role_grants`; SUBMITTED/decision actions require astrology_editor; APPROVED must have reviewer_id <> created_by. A matching event must be inserted in the same transaction as each status transition. Reject event UPDATE/DELETE. `astrology_rules.active_version_id` may be set only to an APPROVED version whose rule_id equals the parent rule; inactive/unapproved versions cannot become active.

    Before transition to IN_REVIEW/APPROVED, enforce SOURCE_DERIVED non-empty lineage. Before approval, every linked edition must be active/date-valid, LICENSED/PUBLIC_DOMAIN_VERIFIED with evidence, and grant allow_storage, allow_extraction_transform, allow_retrieval and allow_commercial_use. If origin is ORIGINAL_SYNTHESIS with no lineage, require the content-hash-bound attestation and independent reviewer; unknown origin must fail closed. If an original rule does have identifiable source lineage, treat it as source-derived for the external-transmission conjunction.

    Add a reusable SQL predicate/function to compute lineage rights with non-empty lineage and `BOOL_AND(COALESCE(flag,FALSE))` for every rights flag, never aggregate empty rows into permission. The Phase 2.4 view will consume this function for commercial/retrieval and external LLM rights; Plan 2.3 must make it available without creating the final approved views.

    AVOID: treating static availability as license evidence, silently promoting ORIGINAL_SYNTHESIS when provenance is uncertain, allowing same-person approval, skipping second-stage template validation, or updating content in place after submission. USE: create a new version for each rule-content change.
  </action>
  <verify>
    SQL tests reject unknown/retired registry pins, arbitrary AST nodes/JSONPath, unknown selector/operator/value type, malformed/unregistered placeholders, executable syntax, missing SOURCE_DERIVED lineage, expired/restricted/rights-incomplete editions, missing or invalid originality attestation, self/non-editor approval, status updates without same-transaction event, content mutation after insert and active_version_id to non-approved/wrong-rule version.
  </verify>
  <done>
    Database invariants make invalid rules unapprovable; approved rule versions are immutable, independently reviewed, registry-pinned and have complete rights-valid source lineage or a separately attested originality path. All rights aggregation is fail-closed.
  </done>
</task>

<task type="auto" effort="high">
  <name>Add PostgreSQL adversarial tests for rule approval, registry validation and citation provenance</name>
  <files>
    `backend/scripts/db/verify-rule-governance.sql`
    `.github/workflows/database-integration.yml`
  </files>
  <action>
    Extend the synthetic auth fixture with rule creator, independent astrology_editor and ordinary user; grant editorial authority only through editorial_role_grants. Use synthetic rule content and no actual classical verses.

    Cover the positive path: register a draft SOURCE_DERIVED rule with one valid edition, exact v1.0 registry pins, a bounded LEAF/ALL AST, registered templates, and one evidence citation; submit; independently approve; set the same rule's active_version_id to the approved version; confirm the row appears only to astroworld_ai_view_owner under active valid lineage policy.

    Cover ORIGINAL_SYNTHESIS with zero lineage only when its attestation is bound to content_hash_sha256 and an independent editor approves it. A missing/empty attestation, hash mismatch, creator self-approval, unknown origin or uncertain source must fail.

    Negative tests: unknown rule code/system/pillar/evidence role/registry version; retired registry; malformed or too-deep AST; unregistered selector/operator; invalid primitive type; arbitrary JSONPath/SQL; malformed braces/placeholders; unregistered template variable; Jinja blocks, filters, function calls or script tags; unregistered contradiction/limitation code; empty SOURCE_DERIVED lineage; one invalid/expired/revoked edition in a multi-source lineage; missing `allow_storage`, `allow_extraction_transform`, `allow_retrieval` or `allow_commercial_use`; non-editor/self approval; absent approval event; mutation of immutable content; wrong rule active_version_id; citation edition not in lineage; chunk from a different edition; quote excerpt without allow_verbatim_quote; and UPDATE/DELETE of append-only events.

    Verify rights aggregator uses non-empty lineage and returns false when any linked edition denies, expires, loses evidence, becomes RESTRICTED/REVOKED or has a NULL/false right. Keep external transmission true only if all linked editions explicitly permit it. A lineage-free ORIGINAL_SYNTHESIS may set this right only after independent originality approval.

    Update the pgvector PostgreSQL 16 workflow to execute this third SQL verifier after the knowledge-catalog and embedding-model scripts. Keep all fixture content synthetic and never upload DB contents as artifacts.
  </action>
  <verify>
    Run all three SQL verification scripts after applying the baseline and all migrations to a clean `pgvector/pgvector:pg16` service; require every positive and negative assertion to pass.
  </verify>
  <done>
    CI proves the legitimate rule lifecycle works and every listed privilege, AST, template, registry, lineage, rights, hash, approval, immutability and citation bypass is rejected by PostgreSQL.
  </done>
</task>
</tasks>

<verification>
- [ ] Every rule version pins approved immutable fact/template/contradiction registries and closed pillar/role/system enums.
- [ ] SQL AST grammar is bounded and rejects arbitrary selectors/operators/JSONPath/code.
- [ ] All template fields use exact pinned non-executable placeholder validation twice: submission and approval.
- [ ] SOURCE_DERIVED requires >=1 source edition and all required rights; rights use non-empty fail-closed conjunction.
- [ ] ORIGINAL_SYNTHESIS needs content-hash-bound authorship attestation plus an independent editor approval.
- [ ] Rule approvals use server-managed astrology_editor and reviewer != creator.
- [ ] Rule versions/registry contents/source lineage/citations/approval events obey immutability rules.
- [ ] Active rule version points only to APPROVED version of the same rule.
- [ ] Citation edition/chunk lineage is exact; verbatim excerpts require the independent quote right.
- [ ] All new rule/governance tables enforce ENABLE + FORCE RLS and no ai_reader base-table access.
- [ ] PostgreSQL pgvector integration, standard CI and production certification pass.
</verification>

<success_criteria>
- [ ] All three tasks pass with GitHub Actions evidence.
- [ ] No rule executor, Python service, source text corpus or public AI route is added in Phase 2.
- [ ] One task per commit; merge only through protected-main PR.
</success_criteria>