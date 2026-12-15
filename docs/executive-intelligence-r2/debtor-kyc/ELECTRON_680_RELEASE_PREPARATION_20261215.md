# Debtor KYC Overview — Electron v6.8.0 release preparation (15 Dec 2026)

Owner approved PWA acceptance, merge and Electron publication. Server PR #616 (canonical management overview read contract, `ei_debtor_kyc_overview`) was merged and deployed earlier. Client PR #617 was squash merged as `9f7bc0ff4608e825228e5e783501bee4cf0e516a` after all PR checks passed on `f2fd465e` (accepted visual head `3b9818d1`).

This release PR changes only package version metadata (6.7.0 to 6.8.0, a minor version because the Overview is a feature), the publication notes and this receipt. Publication remains manually dispatched through `publish-sasv-release.yml` against the exact merged versioned main SHA, with a successful candidate run and an independently extracted installer SHA-256. No safeguard changes, database changes, migration replay or updater activation. Existing stable assets (v6.7.0 and earlier) must remain unchanged.
