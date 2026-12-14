# Debtor KYC — Electron v6.7.0 release preparation (14 Dec 2026)

Owner approved PWA acceptance, merge and Electron publication. Server PR #614 deployed; client PR #609 squash merged as `f9d79ba7bd44fb2038390f5fe51f6b36b2d9694d` after all final PR checks passed on `57b02e00`.

The merged-head Windows candidate run 49341504239 passed smoke, NSIS/ZIP packaging, manifest and hash verification, but used the existing 6.6.1 package version. It is not a publishable new release. PEC integrated acceptance passed. WP12 hosted provenance run 49341504395 initially failed fetching 13 hosted assets; retry requested, not yet verified.

This release PR changes only package version metadata, publication notes and this receipt. Publication remains manually dispatched via `publish-sasv-release.yml` against the exact merged versioned main SHA, with a successful candidate run and independently extracted installer SHA-256. No safeguard changes, database changes or updater activation. Existing stable assets must remain unchanged. Do not claim stable publication or installed Electron acceptance until independently verified.
