// Owner-approved client release (16 Dec 2026): Fill Planner client modernisation against the live canonical server contract (PR #620).
// Same convention as sw-registration-approved-delta.mjs: exact committed Git blobs, this head branch only, no dirty or untracked exemption.
// Any further edit to one of the four files changes its blob and is rejected until re-reviewed and re-pinned. Nothing else is relaxed.
export const FILL_PLANNER_CLIENT_BRANCH = "claude/fill-planner-client-modernisation";
export const FILL_PLANNER_CLIENT_BLOBS = Object.freeze({
  "public/shared/fill-planner.html": "fb25e5de53e519c6d0e5dab3240cba420b8ba0b8",
  "public/shared/js/fill-planner.js": "5b2034626b293f5193a4580dd3c795d830742f9c",
  "public/shared/js/fill-planner-core.js": "8360ba3636fab75787698f007e238fe46e432514",
  "public/shared/css/sasv-fill-planner.css": "8e21040fd24e063a893b50909b6683bf8eea14b9"
});
export function fillPlannerClientApproved(file, branch, committedBlob, workingBlob) {
  const pinned = FILL_PLANNER_CLIENT_BLOBS[file];
  return !!pinned && branch === FILL_PLANNER_CLIENT_BRANCH && committedBlob === pinned && workingBlob === pinned;
}
