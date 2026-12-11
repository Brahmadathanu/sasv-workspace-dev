import { launchExternalReviewerOrStaff } from "./external-reviewer-workflow-entry.js";

launchExternalReviewerOrStaff("costing-control-center",async()=>{
  const [{bootstrapCostingSuite}]=await Promise.all([
    import("./costing-suite-shell.js"),import("./costing-run-status-popover.js")
  ]);
  bootstrapCostingSuite("costing-control-center");
});
