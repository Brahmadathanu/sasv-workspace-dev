// Owner-approved hotfix (5 Dec 2026): hosting-aware service worker registration in Stock Checker and Fill Planner.
// Exact Git blobs on the hotfix branch only; no dirty or untracked exemption. Every other client file stays unapproved.
export const SW_REGISTRATION_BRANCH = "claude/kind-goodall-bvw4ks";
export const SW_REGISTRATION_CLIENT_BLOBS = Object.freeze({
  "public/shared/stock-checker.html": "19c80a01a9d794a8f70f5471baee357fb40811d2",
  "public/shared/fill-planner.html": "1b569022cb0ceb6238a0452a3ffee6faf5528e27"
});
export function swRegistrationClientApproved(file, branch, committedBlob, workingBlob) {
  const pinned = SW_REGISTRATION_CLIENT_BLOBS[file];
  return !!pinned && branch === SW_REGISTRATION_BRANCH && committedBlob === pinned && workingBlob === pinned;
}
