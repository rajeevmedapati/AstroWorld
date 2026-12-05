---
phase: 1
plan: 1
wave: 1
depends_on: []
files_modified:
  - .gsd/phases/1/1-DEPENDENCY-AUDIT.md
  - package.json
  - backend/package.json
  - frontend/package.json
  - package-lock.json
autonomous: true
user_setup: []
must_haves:
  truths:
    - "A clean checkout installs reproducibly with npm ci on Node.js 22."
    - "The production dependency audit exits successfully at the high-severity threshold."
    - "No vulnerability is hidden by an audit exception, forced major upgrade, or incorrect production/dev classification."
  artifacts:
    - "package-lock.json resolves to the corrected workspace dependency graph."
    - "Workspace manifests classify runtime and build-only dependencies accurately."
    - "The full dependency advisory and remediation matrix is retained as a reviewable artifact."
  key_links:
    - "The lockfile and all workspace package manifests remain consistent under npm ci."
    - "The production certification workflow executes the same audit gate against the committed lockfile."
---

# Plan 1.1: Production Dependency Remediation & Supply-Chain Gate

<objective>
Remove the known high/critical production dependency audit findings with the smallest compatible dependency and lockfile changes, then prove the repository can install, build, and pass its existing deterministic calculation/security suites.

Purpose: The baseline production-certification workflow currently fails before build/test execution. This is a release blocker and must be fixed before adding AI functionality.
Output: A reproducible workspace lockfile with no high/critical production audit findings and green existing CI suites.
</objective>

<context>
Load for context:
- `.gsd/SPEC.md` — final dependency security gate and Phase 1 scope
- `.gsd/ROADMAP.md` — Phase 1 objective
- `.gsd/STATE.md` — current blockers and baseline CI facts
- `package.json`
- `backend/package.json`
- `frontend/package.json`
- `package-lock.json`
- `.github/workflows/production-certification.yml`
</context>

<tasks>

<task type="auto" effort="high">
  <name>Trace the production advisories to exact dependency paths and safe fixes</name>
  <files>
    `package.json`
    `backend/package.json`
    `frontend/package.json`
    `package-lock.json`
    `.github/workflows/production-certification.yml`
    `.gsd/phases/1/1-DEPENDENCY-AUDIT.md`
  </files>
  <action>
    Reproduce the baseline audit under Node.js 22 and the repository's lockfile. Capture complete `npm audit --json --omit=dev` output; inspect each advisory's affected range, patched range, direct/transitive dependency path, and whether the package is required at runtime or only to build the static frontend.

    Specifically trace the previously observed findings for `body-parser` (GHSA-27r3-jxmh-p828), `qs` (GHSA-6pq8-jhm2-2vcw), and Vite's reported advisories. Use `npm explain body-parser`, `npm explain qs`, `npm explain vite`, and `npm ls --all body-parser qs vite` to map the installed graph. Verify the current fixed versions against npm advisory metadata; do not guess a patched version from an old lockfile.

    Compare the root and workspace manifests with the lockfile. Vite, `@vitejs/plugin-react`, `@tailwindcss/vite`, and Tailwind are build-time tools in this workspace; confirm how the deployment packages and serves `frontend/dist` before moving any dependency between `dependencies` and `devDependencies`. Do not reclassify a package merely to make `npm audit --omit=dev` ignore it.

    Create `.gsd/phases/1/1-DEPENDENCY-AUDIT.md` with the exact commands and outputs, advisory IDs, affected and patched ranges, dependency paths, the runtime/build classification rationale, chosen remediation, and regression tests. Keep credentials, environment values, and unrelated audit metadata out of the report. Update the matrix after remediation so the final state is auditable.

    AVOID: `npm audit fix --force`, broad `overrides`, suppressing GHSA IDs, or major upgrades without a demonstrated need. AVOID: editing `.github/workflows/production-certification.yml` to weaken or skip the audit gate.
    USE: the lowest compatible patched release or the smallest precise override where an upstream dependency has no compatible patched release; explain every override and add a regression check for its resolved version.
  </action>
  <verify>
    Run separately and capture output for each command:
    `npm audit --json --omit=dev`
    `npm explain body-parser`
    `npm explain qs`
    `npm explain vite`
    `npm ls --all body-parser qs vite`
  </verify>
  <done>
    Every baseline advisory is mapped to an exact installed package path and a verified patched version or a justified runtime/build classification. `.gsd/phases/1/1-DEPENDENCY-AUDIT.md` contains the reproducible finding and remediation matrix. No package manifest or lockfile changes are made until the graph and fix choice are understood.
  </done>
</task>

<task type="auto" effort="high">
  <name>Apply minimal compatible dependency corrections and prove production audit cleanliness</name>
  <files>
    `package.json`
    `backend/package.json`
    `frontend/package.json`
    `package-lock.json`
  </files>
  <action>
    Apply only the dependency changes justified by the remediation matrix. Update direct dependencies to compatible patched releases where available; use narrowly scoped package-manager overrides only when required to remediate a transitive package without breaking its parent contract.

    Move build-only packages to `devDependencies` only when the deployment graph proves production runtime serves the prebuilt static bundle and does not execute Vite or its plugins. Keep actual server/runtime libraries in `dependencies`. Preserve workspace declarations and Node.js 22 compatibility.

    Regenerate the lockfile using the repository's npm version and commit the package manifests and lockfile together. Do not hand-edit resolved versions or integrity hashes. Do not change unrelated packages, framework majors, or calculation code in this plan.

    AVOID: removing a dependency that is still imported, replacing Express major versions during a focused patch remediation, or adding an audit allowlist. USE: exact compatible patch releases and a reproducible `npm ci` install.
  </action>
  <verify>
    Run separately and capture output for each command:
    `npm ci`
    `npm audit --omit=dev --audit-level=high`
    `npm audit --audit-level=moderate`
    `npm --workspace=@astroworld/backend run build`
    `npm --workspace=@astroworld/frontend run lint`
    `npm --workspace=@astroworld/frontend run build`
    `npm --workspace=@astroworld/backend run test:phase9:all`
    `npm --workspace=@astroworld/backend run test:phase10:calculation-truth`
  </verify>
  <done>
    A fresh `npm ci` succeeds; the production audit reports no high or critical vulnerability; the full dependency audit has no moderate-or-higher finding; backend typecheck, frontend lint/build, and the existing Phase 9/Phase 10 suites pass. The audit report, lockfile, and manifests are committed together, and the unchanged production-certification workflow succeeds on the PR.
  </done>
</task>

</tasks>

<verification>
After both tasks, verify:
- [ ] The exact previously reported `body-parser`, `qs`, and Vite advisory paths are corrected or formally shown to be outside the production runtime graph.
- [ ] `npm audit --omit=dev --audit-level=high` exits 0 without ignored advisories.
- [ ] `npm audit --audit-level=moderate` exits 0, or any unfixable advisory is explicitly documented with risk acceptance and does not affect production runtime.
- [ ] `npm ci` succeeds from a clean checkout using the committed lockfile.
- [ ] Backend build, frontend lint/build, Phase 9 security/precision suites, and Phase 10 calculation-truth suite pass.
- [ ] No astronomical source, expected values, provider behavior, or calculation formulas changed as part of dependency remediation.
</verification>

<success_criteria>
- [ ] All tasks verified with captured command output.
- [ ] The production certification audit gate is green.
- [ ] No unrelated dependency upgrades or security-gate weakening are present.
- [ ] One task per commit, using `chore(phase-1): ...` and `fix(phase-1): ...` as appropriate.
</success_criteria>