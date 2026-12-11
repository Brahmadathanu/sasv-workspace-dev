import { launchExternalReviewerOrStaff } from "./external-reviewer-workflow-entry.js";

launchExternalReviewerOrStaff("cost-build-manager",async()=>{
  const [{bootstrapCostingSuite}]=await Promise.all([
    import("./costing-suite-shell.js"),import("./costing-run-status-popover.js")
  ]);
  bootstrapCostingSuite("cost-build-manager");
});
