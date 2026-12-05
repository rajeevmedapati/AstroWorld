---
milestone: AstroWorld AI Integration
version: 0.2
updated: 2026-12-05
---

# Roadmap

> **Current Phase:** 2 - Database, Licensing & Editorial Governance
> **Status:** executing

## Must-Haves (from SPEC)

- [x] Astronomical and astrological facts remain calculated only by the deterministic TypeScript engine; the AI layer cannot calculate or modify them.
- [x] Express remains the public gateway and authoritative server-side chart producer for AI requests.
- [x] AI inputs are minimized, field-allowlisted, versioned structural DTOs; raw identity data and unapproved interpretive prose are excluded from the v1 model boundary.
- [ ] Knowledge retrieval and rule interpretation fail closed on missing, expired, or unverified rights and provenance.
- [ ] Deterministic verified findings, contradiction resolution, and limitation codes remain separate from model-generated explanations.
- [x] Internal service calls use HMAC authentication, replay protection, scoped one-time capabilities, and bounded timing requests.
- [x] Production dependency/security gates and deterministic calculation suites pass before a phase is marked complete.

---

## Phases

### Phase 0.2: AI Architecture Specification
**Status:** ✅ Merged to protected `main` (PR #1)
**Objective:** Establish a reviewed, internally consistent AI integration specification and resolve v1 architecture gates.
**Requirements:** `.gsd/SPEC.md` Status FINALIZED; PostgreSQL rights/RLS, rule-governance, confidence/contradiction, provider, residency, and production-state contracts.

**Plans:**
- [x] Specification finalized and merged to protected `main` via PR #1 (CI passed)

---

### Phase 1: Engine, Privacy & Internal Tool Hardening
**Status:** ✅ Complete — repository implementation verified
**Objective:** Close the existing production dependency audit failure, harden server-authoritative chart input, remove privacy-sensitive identity handling, implement a strict AI DTO/provenance boundary, and protect internal timing capabilities without changing deterministic calculation ownership.
**Depends on:** Phase 0.2
**Requirements:** SPEC §§4-5, 8-9, 11-13

**Plans:**
- [x] Plan 1.1: Production dependency remediation and supply-chain gate (PR #4; full and production audits 0 vulnerabilities; standard CI and core certification passed)
- [x] Plan 1.2: Server-authoritative chart input and validation (PR #6; strict request validation, 37 validation-route tests, standard CI and production certification passed)
- [x] Plan 1.3: Remove unsafe birth-profile fingerprint export (PR #8; no callers; shared export removed; standard CI and production certification passed)
- [x] Plan 1.4: Typed structural facts and expanded provenance (PR #10; D1/D9/D10, complete Shadbala, Bhava Bala, Chalit, Dosha and exact Dasha records; no calculation formula changes; all CI/certification gates passed)
- [x] Plan 1.5: SanitizedCanonicalChart v1.0 and RFC 8785 SHA-256 (PR #12; explicit nested allowlists, registered evidence selectors, bounded Dasha, source privacy tests, JCS vectors and hash invariance/change checks; standard CI and production certification passed)
- [x] Plan 1.6: HMAC service authentication, atomic replay protection, one-time timing capabilities and strict 1,825-day/120-sample scans (PR #14)

---

### Phase 2: Database, Licensing & Editorial Governance
**Status:** 🔄 In Progress
**Objective:** Implement the versioned AI schema, least-privilege read-only views, fail-closed RLS and license-right aggregation, immutable source/rule lineage, and independent editorial approval lifecycle.
**Depends on:** Phase 1
**Requirements:** SPEC §§6-7, 10

**Plans:**
- [x] Plan 2.1: License-aware knowledge catalog foundation (PR #16; four tables, eight fail-closed rights, forced RLS, lineage constraints, anon profile revocation; PostgreSQL 16 assertions passed)
- [x] Plan 2.2: Embedding models, vector storage and model-approval lifecycle (PR #18; pgvector PG16 approval/HNSW/dimension/right/revocation assertions and standard CI/certification passed)
- [x] Plan 2.3: Immutable astrology rule versions, source lineage and evidence citations (PR #20; registry-pinned rules, bounded AST/templates, independent approvals, hash-bound originality, fail-closed lineage; PostgreSQL 16/pgvector and CI passed)
- [ ] Plan 2.4: Hardened view-owner/reader roles, eight security-barrier views, rights epochs and revocation purge (`.gsd/phases/2/4-PLAN.md`)
- [ ] Plan 2.5: AI conversations, preferences/consent, user memory and research/security audit records

---

### Phase 3: Private AI Service, RAG & Deterministic Rule Evaluation
**Status:** ⬜ Not Started
**Objective:** Build the private FastAPI service, governed retrieval and embedding filters, version-pinned rule evaluator, deterministic finding/contradiction/limitation output, and provider-neutral explanation adapter.
**Depends on:** Phase 2
**Requirements:** SPEC §§3-7, 9-11

**Plans:**
- [ ] Plans to be decomposed after Phase 2 verification

---

### Phase 4: Express Integration, Conversation & Frontend
**Status:** ⬜ Not Started
**Objective:** Integrate the AI service through authenticated Express routes, consent/quota/cache controls, streaming-safe chat orchestration, and a clear frontend experience that distinguishes verified findings from explanations.
**Depends on:** Phase 3
**Requirements:** SPEC §§8-13

**Plans:**
- [ ] Plans to be decomposed after Phase 3 verification

---

## Progress Summary

| Phase | Status | Plans | Complete |
|---|---|---:|---:|
| 0.2 Specification | ✅ | 1/1 | 1 |
| 1 Engine / Privacy / Internal Tools | ✅ Complete | 6/6 | 6 plans complete |
| 2 Database / Licensing / Governance | 🔄 In Progress | 3/5 | 3 plans complete |
| 3 Private AI / RAG | ⬜ | 0 | — |
| 4 Gateway / Frontend | ⬜ | 0 | — |

## Timeline

| Phase | Started | Completed | Duration |
|---|---|---|---|
| 0.2 Specification | 2026-12-05 | — | — |
| 1 Engine / Privacy / Internal Tools | 2026-12-05 | — | — |
| 2 Database / Governance | — | — | — |
| 3 Private AI / RAG | — | — | — |
| 4 Gateway / Frontend | — | — | — |

---

*Roadmap is outcome-based. A phase is not complete because files exist; it is complete only after its must-haves are empirically verified and recorded.*