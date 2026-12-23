# Electron v6.9.0 release preparation (22 Dec 2026)

## Owner provisional acceptance of the E-Aushadhi PWA
The owner provisionally accepted the E-Aushadhi PWA (client PR #665, merged as `c7ae1611608949d7d73f7fc57747944b178f463c`; documentation PR #671 merged as `8a68b8b554629a7671556aab04c5098dcbd6fdb7`) and authorised preparation and controlled publication of the next stable Electron release, subject to technical and local acceptance checks.

This is a **provisional** acceptance. It is not full operational acceptance. The following gates stay open and are not claimed by this release:
- signed-in viewer and editor PWA acceptance, including mobile;
- real verifier checks (no token 401, viewer 403, wrong pair 404);
- real PDF registration and byte verification;
- changed-object lifecycle fixture;
- Product 262 read-only reconciliation (Product 262 remains incomplete);
- portal reconciliation and any portal or evidence mutation;
- WP09 operational rollout.
Native Save and Submit restrictions remain enforced.

## Release
Baseline stable release: v6.8.0 (15 Dec 2026). Candidate version: **6.9.0** (minor: new E-Aushadhi workspace and Periodic Reporting). No newer version or tag exists.
This release PR changes only package version metadata (6.8.0 to 6.9.0 in `package.json` and both `package-lock.json` fields), the hardcoded publication notes in `publish-sasv-release.yml`, and this record. No publication or security safeguard in the workflow was altered. No database, migration, permission, server, service-worker or updater change. The installer ships the same `public/` tree already served by the PWA.
Publication remains manual through `publish-sasv-release.yml` against the exact merged main SHA, a successful candidate run, and an independently extracted installer SHA-256. v6.8.0 and earlier assets must remain unchanged.

Final evidence (candidate run, SHA-256, publication, verification) is appended in the release receipt below once recorded.

---

# Release receipt — SASV Workspace v6.9.0 (22 Dec 2026)

## Provenance
- Release PR #672 squash-merged as main `7aebde9d2a756e8a5b30c7582d8f14d40e0820de` (changes: version fields, publication notes, this record). Tag `v6.9.0` targets that exact commit.
- Candidate build on that commit: run `51016538964` (event push, success). Installer SHA-256 `929df4f1e8cccded10bcc29be6ffb6790bda57aac6fed0fe36ebb1a6214abc59`, extracted independently from the downloaded artifact and matched to the build log. SHA-512 and size (142054790) match `latest.yml`; ProductVersion 6.9.0. (A pre-merge PR build, run `51014087569`, produced a different binary; it was used only for validation and the isolated-profile launch test.)
- Owner explicitly authorised publication with exactly these parameters. Before dispatch main, the run's head SHA and the absence of an existing v6.9.0 release or tag were re-confirmed.

## Publication
Workflow `publish-sasv-release.yml` run `51024173296` succeeded on main at `7aebde9d`; every gate passed (identity and provenance, candidate hash verification, draft creation, draft asset check, promotion, served-manifest and updater simulation, previous-asset diff).
Published stable Latest `v6.9.0` (not draft, not prerelease). Assets and SHA-256:
- `SASV-Workspace-Setup-6.9.0.exe` `929df4f1…abc59`
- `SASV-Workspace-6.9.0-win.zip` `4828d863b7548e5a4f41a7ee0d85fdc0759824a59ae7bcfd08aefa462157f8aa`
- `SASV-Workspace-Setup-6.9.0.exe.blockmap` `84f808b5955aab4af9fbf4fdd5671570eae97b7ca0840e5bd7c138eb4914fe55`
- `latest.yml` `8a9cd629846552ff03d94036459deafb76258bc1744eb8670d34e53be4578707`
- `SHA256SUMS.txt` `6855e70301a4db19425b8c782e650670273c468f02ee6b41eb208e11f399bf11`

## Independent verification
- Downloaded the published assets: `sha256sum -c SHA256SUMS.txt` all OK; served `latest.yml` is byte-identical to the build artifact.
- Public `releases/latest/download/latest.yml` resolves to version 6.9.0 and `SASV-Workspace-Setup-6.9.0.exe`; the workflow's updater simulation (GitHub provider, no prerelease, newer version, asset name, size, blockmap) passed.
- Previous releases untouched: the workflow's before/after diff of v6.8.0 assets passed; v6.8.0 digests (installer `47f95a15…`, zip `5d660741…`) unchanged.
- Candidate checks before merge: Electron security, main-process and updater tests 25/25; 18 E-Aushadhi worker smokes and Electron compat smoke pass; E-Aushadhi, Fill Planner and Periodic Reporting client suites pass; unpacked candidate launched with an isolated profile and served the login page; ten sampled packaged files match the repository (ignoring line endings); worker present in `app.asar.unpacked`; `appId`, installer GUID, product name and updater cache name identical to v6.8.0.
- Developer checkout: the local `main` branch was fast-forwarded to `7aebde9d` (no working tree touched; the primary checkout on a feature branch with local changes was left as is).

## Disclosed limitation retained
`scripts/periodic-reporting/client/peq-pwa.test.mjs` fails on Windows (4 pass, 1 fail) because it derives its `git` working directory from a URL pathname with a leading slash (`spawnSync git ENOENT`). The assertion it makes (public/sw.js unchanged against origin/main) holds (empty diff). It is not a release defect; correction is deferred to a later change. `updater-artifact-verify.test.mjs` needs a raw `dist` folder with unstaged installer names and is skipped here; the publish workflow performs the equivalent checks.

## Not done and still open
- Install-over-existing upgrade on the developer PC, with authenticated launch, module navigation and settings-preservation checks: needs the owner's own signed-in session (see the developer PC steps in the release hand-over). Not claimed.
- E-Aushadhi PWA acceptance remains **provisional**. Open and unclaimed: signed-in viewer and editor PWA checks (including mobile), real verifier checks, real PDF registration and byte verification, changed-object lifecycle fixture, Product 262 reconciliation (Product 262 remains incomplete), portal reconciliation and any portal or evidence mutation, WP09 operational rollout, and wider staff installation. Native Save and Submit restrictions remain enforced.
- No database migration, permission change, evidence creation or portal write occurred in this release.

---

# Owner acceptance of the v6.9.0 Electron upgrade (23 Dec 2026)

The owner confirms that SASV Workspace v6.9.0 is installed over the existing installation and that all six upgrade acceptance checks passed: authentication, settings preservation, E-Aushadhi, Executive Intelligence, Periodic Reporting and Fill Planner. This closes the "install-over-existing upgrade" item listed above as not done. It is recorded here on the owner's statement; no separate machine evidence was captured by the client session.

Unchanged by this acceptance: the E-Aushadhi PWA remains provisionally accepted, and the operational evidence gates (real PDF registration and byte verification, changed-object lifecycle fixture, Product 262 read-only reconciliation, portal reconciliation, WP09 rollout) remain open. Native Save and Submit restrictions remain enforced. Product 262 remains incomplete.

The Windows URL-path portability defect in `peq-pwa.test.mjs` disclosed above is corrected in the live fine-tuning branch (`fileURLToPath` instead of a URL pathname; the `public/sw.js` unchanged-against-origin/main assertion is untouched).
