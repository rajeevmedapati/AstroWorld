---
phase: 1
plan: 3
wave: 3
depends_on: ["02"]
files_modified:
  - shared/engine/types.ts
  - backend/tests/profile-fingerprint-privacy.test.ts
autonomous: true
user_setup: []
must_haves:
  truths:
    - "No public/shared function derives a stable fingerprint from a user's name, date/time of birth, coordinates, or timezone."
    - "No internal frontend/backend/shared TypeScript call site depends on computeProfileFingerprint."
    - "Existing BirthProfile and demo-name behavior remain unchanged."
  artifacts:
    - "The unsafe computeProfileFingerprint implementation and misleading non-sensitive claim are removed."
    - "A regression test proves the shared package no longer exports computeProfileFingerprint."
  key_links:
    - "Future chart identity uses server-issued opaque chartRefId; future cache identity uses userId/chartId-scoped HMAC, never a client-derived birth-profile fingerprint."
---

# Plan 1.3: Remove Unsafe Birth-Profile Fingerprinting

<objective>
Remove the exported non-cryptographic fingerprint that embeds a normalized name prefix and hashes exact birth time/location inputs. Preserve the BirthProfile data contract and existing dummy-name validation while establishing a regression guard against reintroducing this identifier.

Purpose: The current helper is not anonymization, authentication, or a safe cache key. Its deterministic output contains a partial name and a guessable hash of highly identifying birth details.
Output: No fingerprint export, a regression test, and a verified shared/backend/frontend build.
</objective>

<context>
Load for context:
- `.gsd/SPEC.md` — §6.1 `chartRefId` is server-issued and opaque; §6.6 explicitly prohibits `computeProfileFingerprint()`; §13.2 defines server-only HMAC keys scoped by `(userId, chartId)`
- `.gsd/ROADMAP.md` and `.gsd/STATE.md`
- `shared/engine/types.ts` — `BirthProfile`, `computeProfileFingerprint`, `isDemoOrDummyName`
- `shared/index.ts` — public barrel exports
- `backend/tests/api.test.ts` and Vitest setup
</context>

<tasks>

<task type="auto" effort="medium">
  <name>Remove the unsafe deterministic profile fingerprint export</name>
  <files>
    `shared/engine/types.ts`
  </files>
  <action>
    Re-scan `shared/`, `backend/`, and `frontend/` TypeScript/TSX sources for `computeProfileFingerprint` and inspect every match. The baseline repository-wide scan found only the function definition in `shared/engine/types.ts`; confirm no caller was added since that scan.

    Delete the `computeProfileFingerprint` function and its documentation claiming that the identifier is non-sensitive. Do not replace it with an unsalted hash, shortened name, reversible encoding, local-storage key derived from DOB, or another deterministic birth-profile identifier.

    Keep the `BirthProfile` interface and `isDemoOrDummyName` helper unchanged. Do not change chart calculation, profile validation, chart persistence, or frontend behavior.

    AVOID: introducing `crypto.subtle`/Node crypto into the shared browser-safe engine; avoid a random substitute with hidden persistence semantics. USE: no derived profile fingerprint. Later server chart IDs and HMAC cache keys are the only approved identity/cache mechanisms.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/frontend run lint`
  </verify>
  <done>
    `computeProfileFingerprint` has no definition, import, call site, or public export in the repository's frontend/backend/shared TypeScript graph. `BirthProfile` and `isDemoOrDummyName` retain their existing types and behavior. The builds and existing tests pass.
  </done>
</task>

<task type="auto" effort="low">
  <name>Add a public-export regression test for profile fingerprint removal</name>
  <files>
    `backend/tests/profile-fingerprint-privacy.test.ts`
  </files>
  <action>
    Import the shared package namespace from `../../shared/index.ts` and assert that it does not own/export `computeProfileFingerprint`. Also assert that `isDemoOrDummyName` remains exported and recognizes the existing demo placeholders so the removal does not accidentally delete adjacent profile utilities.

    Keep this test focused on the public shared-package surface. Do not inspect implementation source with fragile text matching, and do not export a test-only API.
  </action>
  <verify>
    `npm --workspace=@astroworld/backend run test:unit`
    `npm --workspace=@astroworld/backend run build`
  </verify>
  <done>
    The new test fails if the fingerprint export is reintroduced and passes when it is absent; existing demo-name utility behavior remains verified. Standard CI passes.
  </done>
</task>

</tasks>

<verification>
After both tasks, verify:
- [ ] No code reference to `computeProfileFingerprint` remains in backend, frontend, or shared TypeScript sources.
- [ ] Shared package namespace no longer exports `computeProfileFingerprint`.
- [ ] `BirthProfile` type and `isDemoOrDummyName` remain unchanged.
- [ ] Backend typecheck, backend unit suite, and frontend lint pass.
- [ ] No deterministic astronomical calculations or cache behavior changed.
</verification>

<success_criteria>
- [ ] Both tasks verified with actual CI output.
- [ ] No derived PII fingerprint remains in the code graph.
- [ ] One task per commit, feature branch only, PR into protected `main`.
</success_criteria>