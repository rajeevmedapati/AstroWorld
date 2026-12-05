# Phase 1 Completion Summary — Engine, Privacy & Internal Tool Hardening

**Status:** Complete for repository implementation scope  
**Date:** 2026-12-05  
**Spec:** `.gsd/SPEC.md` FINALIZED

Phase 1 established the TypeScript/Express boundary required before an AI service can be introduced. Astronomical calculations remain exclusively in `@astroworld/shared`; Express remains the server-authoritative chart producer. The phase added strict chart input validation, removed the unsafe derived birth-profile identifier, exposed typed structural evidence, implemented the AI-only allowlisted chart DTO and canonical integrity hash, and protected internal timing scans with raw-byte HMAC and one-time capabilities.

No Python AI service, public AI interpretation endpoint, LLM SDK/provider, AI database table, or astronomical formula change was introduced in Phase 1.

## Plan evidence

| Plan | PR | Verified result |
|---|---:|---|
| 1.1 Dependency and supply-chain hardening | #4 | Full and production dependency audits reported zero vulnerabilities; Node 22/npm 10 clean install, typecheck, frontend build, Vitest, precision/security and production certification passed |
| 1.2 Server-authoritative chart validation | #6 | POST requires validated BirthProfile and timestamp; no demo fallback; invalid requests rejected before calculation; explicit benchmark route preserved; CI/certification passed |
| 1.3 Fingerprint removal | #8 | Unsafe deterministic name/birth-data fingerprint removed; no internal callers existed; export regression test and CI/certification passed |
| 1.4 Typed facts and provenance | #10 | Typed Dasha/day-night/dignity/transit/Dosha fields; D1/D9/D10, full Shadbala availability, Bhava Bala, Chalit, Dosha and exact MD/AD/PD boundaries; CI/certification passed |
| 1.5 Sanitized chart v1.0 | #12 | Nested allowlists, PII/prose exclusions, bounded Dasha, registered evidence selectors, RFC 8785 canonical JSON and SHA-256; privacy/JCS/hash tests and CI/certification passed |
| 1.6 Internal HMAC and timing capabilities | #14 | Raw-byte HMAC, independent rotating key rings, atomic nonce replay store, one-time jti, request/operation/window/ownership validation and strict 1,825-day/120-sample bounds; CI/certification passed |

## Final CI evidence

- PR #10: standard CI `47495997554` and production certification `47495997550` — both success.
- PR #12: standard CI `47496863962` and production certification `47496863830` — both success.
- PR #14: standard CI `47498335493` and production certification `47498335505` — both success.
- PRs #4, #6 and #8 also merged after their required standard CI and production certification passed.
- GitHub reports `main.protected = true`; implementation changes landed through PRs.

## Encoded invariants

1. Invalid public chart input is rejected before the deterministic engine is called.
2. No name/DOB/coordinates fingerprint is exported by the shared engine.
3. AI chart serialization uses explicit field-level pickers; `AIInterpretationContext` is never serialized wholesale.
4. Direct profile identifiers, coordinates, timezone, exact civil birth data, narrative prose and `specialPoints` are excluded from the AI chart v1 boundary.
5. Chart hashing uses RFC 8785 canonical JSON and SHA-256 with documented volatile/envelope exclusions.
6. Internal service authentication signs exact request bytes, enforces 60-second clock skew, uses 120-second atomic nonce TTL, and separates service keys from capability-signing keys.
7. Timing capabilities bind user, chart, request, operation and interval; jti is consumed once; horizons above 1,825 days and scans above 120 samples fail without clamping/truncation.
8. Production/staging refuses in-memory replay state; a shared Redis-compatible atomic `SET NX EX` adapter must be injected.

## Operational gate before enabling internal calls in a real deployment

Repository code and CI contracts are complete, but production activation is not certified by GitHub CI alone. Deployment must provision both independent key rings (`INTERNAL_AUTH_KEYS_JSON` / `INTERNAL_AUTH_ACTIVE_KEY_ID` and `CAPABILITY_SIGNING_KEYS_JSON` / `CAPABILITY_SIGNING_ACTIVE_KEY_ID`) through a secret manager and inject a shared Redis-compatible `AtomicReplayStore`. Missing production configuration intentionally fails closed. No secrets belong in Git.

Swiss Ephemeris remains disabled for AI production until independent precision/convergence evidence and licensing approval. Astronomy Engine + Lahiri remains the approved baseline.

Phase 1 is complete for repository implementation scope; this does not claim a deployed AI product or production key/Redis provisioning.
