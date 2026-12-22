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
