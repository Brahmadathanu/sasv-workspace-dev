import { launchExternalReviewerOrStaff } from "./external-reviewer-workflow-entry.js";

launchExternalReviewerOrStaff("production-route-manager",async()=>{
  const [{bootstrapCostingSuite}]=await Promise.all([
    import("./costing-suite-shell.js"),import("./costing-run-status-popover.js")
  ]);
  bootstrapCostingSuite("production-route-manager");
});
