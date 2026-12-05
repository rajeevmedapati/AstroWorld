# Plan 1.1 — Dependency Audit Evidence

**Captured:** 2026-12-05  
**Baseline commit:** `36458a5d0826229331d811883bf782f46f597c7c`  
**Diagnostic workflow:** `47492771312` (completed successfully)  
**Artifact:** `dependency-audit-diagnostics` (`15921476150`)  
**Audit command:** `npm audit --json` and `npm audit --json --omit=dev` under Node.js 22 / npm workspace install.

## Baseline summary

| Audit scope | Info | Low | Moderate | High | Critical | Total |
|---|---:|---:|---:|---:|---:|---:|
| Full workspace | 0 | 0 | 2 | 3 | 2 | 7 |
| Production-only | 0 | 0 | 1 | 2 | 0 | 3 |

The production certification workflow fails at `npm audit --omit=dev --audit-level=high` (workflow run `47489726037`, job `145579451506`). `npm ci` succeeded before that audit step. The frontend build and engine tests were skipped because the audit command exits non-zero.

## Advisory remediation matrix

| Package | Baseline resolution / path | Advisory | Severity | Fix selected for this plan | Rationale |
|---|---|---|---|---|---|
| `body-parser` | 1.20.8; `express@4.22.3` depends on `body-parser ~1.20.5` | GHSA-27r3-jxmh-p828 | High | 1.20.9 | Patched 1.x release satisfies Express's existing `~1.20.5` range; no Express major upgrade needed. |
| `qs` | 6.16.0; body-parser/Express plus SuperAgent path | GHSA-6pq8-jhm2-2vcw | Moderate | 6.16.2 | Within `~6.16.0` from body-parser/Express and `^6.14.1` from SuperAgent; patched path without a major upgrade. |
| `vite` | 8.3.2 direct at root; Vite 7.3.6 nested under Vitest 3 / vite-node | GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-587h-7wmj-h5pm, GHSA-9jrq-w75r-8gcw, GHSA-rq7h-c2jc-7f22, GHSA-vfpm-58rq-9qcg | High aggregate | 8.4.1 | A patched Vite 8 release compatible with both the selected React plugin and Tailwind Vite plugin; Vitest 4 no longer installs the old Vite 7 nested copy. |
| `@vitest/mocker` | 3.2.7 nested under Vitest 3.2.7 | GHSA-82fw-gwwq-j7x9, GHSA-qxg6-89mg-rqv8 | Moderate | `vitest@4.1.12` | The second advisory's affected range is below 4.1.12; the inspected 4.1.12 manifest pins its matching `@vitest/mocker@4.1.12`. Vite 8 and Node 22 are supported. |
| `tinypool` | 1.1.1 under Vitest 3.2.7 | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr | Critical | Remove via Vitest 4.1.12 dependency graph | Vitest 4.1.12's inspected dependency manifest does not depend on tinypool, so this removes the vulnerable worker package from the lock graph rather than overriding it. |
| `ws` | 8.22.0 appeared in lockfile audit JSON; no installed dependency path | GHSA-37g9-w4hg-h9qr | High | Remove orphan lock entries through lockfile regeneration; use 8.23.0 only if a live dependency path is discovered | `npm explain ws` on the locked installation returned `No dependencies found matching ws`. The lockfile includes stale `@google/genai` package nodes absent from all current workspace manifests; do not add a forced override for an orphan. |

## Build-tool classification

Vite and its plugins are development/build tools, not production request-handler dependencies:

- `backend/src/server.ts` dynamically imports Vite only when `isDeployedEnvironment()` is false.
- In production/staging, the backend serves the prebuilt `frontend/dist` directory with Express static middleware.
- `frontend/vite.config.ts` imports `vite`, `@vitejs/plugin-react`, and `@tailwindcss/vite` solely for the frontend build/dev server.

Accordingly, root and frontend workspace manifests should classify Vite, its build plugins, and Tailwind CSS as `devDependencies`. The actual production server still requires its Express/backend runtime dependencies. This is a dependency-role correction, not an audit bypass.

## Exact version metadata inspected

The diagnostics workflow queried npm registry metadata for:
- `body-parser@1.20.9`
- `qs@6.16.2`
- `vite@8.4.1`
- `vitest@4.1.12`
- `@vitejs/plugin-react@6.3.1`
- `@tailwindcss/vite@4.3.5`
- `tailwindcss@4.3.5`

Vitest 4.1.12 reports Node.js compatibility `^20 || ^22 || >=24` and Vite peer compatibility `^6 || ^7 || ^8`; this project uses Node.js 22 and Vite 8.4.1.

## Lockfile-generation toolchain

Node.js 22 on the hosted runner includes npm 10.9.9. The fresh-lock attempt reproduced npm/cli issue [#9787](https://github.com/npm/cli/issues/9787): Arborist 8.0.5 crashes in `#loadPeerSet` with `Cannot read properties of null (reading 'edgesOut')` while resolving Vitest 4.1.12's optional peer set. The issue's verified version matrix identifies npm 11.6.0 as containing the null-parent guard. Therefore the CI lockfile-refresh job uses npm 11.6.0 only to generate the package-lock. The standard build, `npm ci`, production certification, and deployment workflows remain on Node.js 22's default npm; the lockfile remains lockfileVersion 3 and must pass a clean npm 10.9.9 install before merge.

This is a package-manager tooling workaround backed by the runner log, not a reason to weaken peer resolution or commit an `.npmrc` with `legacy-peer-deps`.

## Remediation result — regenerated lockfile

**Generated in CI:** workflow run `47493442540`, job `145591132230`  
**Generated package-lock blob (committed by the CI lockfile-commit job):** `7954c9d108b588f73c0c4cb0ccc42fec8cfbdd9e`  
**Lock format:** `lockfileVersion: 3`, 308 package entries.

Resolved packages:
- `body-parser@1.20.9`
- root `qs@6.16.2`; SuperAgent's nested development dependency resolves `qs@6.17.1`
- `vite@8.4.1`
- `@vitejs/plugin-react@6.3.1`
- `@tailwindcss/vite@4.3.5` and `tailwindcss@4.3.5`
- `vitest@4.1.12` and `@vitest/mocker@4.1.12`

The regenerated lock has no `tinypool`, `ws`, or `@google/genai` package nodes. The earlier `ws` entry and Google GenAI nodes were stale lock-only entries; they are gone after rebuilding from the actual workspace manifests.

**CI proof from the regenerated lock:** clean `npm ci` succeeded; the patched-package-graph check passed; full audit reported 0 vulnerabilities; production-only audit reported 0 vulnerabilities. The npm 11.6.0 runtime was used only for lockfile generation because npm 10.9.9 has the documented Arborist optional-peer bug described above. The lockfile is version 3, and the normal Node 22/npm 10.9.9 typecheck/build/test and production-certification workflows must also pass on the committed branch before merge.

## Final verification gate

- [x] Regenerated lockfile has no installed vulnerable `body-parser`, `qs`, `vite`, `@vitest/mocker`, `tinypool`, or `ws` nodes.
- [x] Full workspace audit: 0 vulnerabilities.
- [x] Production-only audit: 0 vulnerabilities.
- [x] Clean install with the lockfile generator: pass.
- [ ] Standard Node 22/npm 10.9.9 `npm ci` in the repository CI workflow: pending.
- [ ] Backend typecheck, frontend lint/build, Vitest, Phase 9 security/precision, Phase 10 calculation-truth, and Phase 12 independent-lunar suites: pending final PR workflow run.

No advisory is suppressed. No `npm audit fix --force`, broad override, or audit workflow weakening is used.
