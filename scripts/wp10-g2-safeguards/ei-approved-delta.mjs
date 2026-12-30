// Owner-approved EI delta, 26 Nov 2026. Exact Git blobs, exact branch, no dirty/untracked exemptions.
export const EI_BRANCH = "claude/upbeat-lovelace-tdc1jm";
export const EI_CLIENT_BLOBS = Object.freeze({
  "public/shared/js/mis-evidence-report.js": "96f58acccfa706c63ccc73cbc9838ff2cb44f41d",
  "public/shared/js/module-registry.js": "817b493389a8a0d1730cfe19b2952a5b65ea59fc",
  "public/shared/executive-mis-dashboard.html": "b3515e9ce71f3b0baa37675329c66fed230b15fb",
  "public/shared/js/executive-mis-dashboard.js": "4910e1dfb0d2570cb7966c9f8660f9da884312a7",
  "public/shared/js/executive-intelligence-model.js": "4ccc27d7dadb43fbe4aef08aafe5d891c45c947e"
});
// R5 owner-directed UX harmonisation; only three exact page-local client blobs.
export const EI_R5_BRANCH = "fix/executive-intelligence-r5-production-ux";
export const EI_R5_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "9b79bb69676694195dfe9adb7cfcff19088be9d8",
  "public/shared/js/executive-mis-dashboard.js": "22a5f593ba09c986a539ee1dfa00d56265ae5140",
  "public/shared/js/executive-intelligence-model.js": "5528eebcdad9a546eb8fa4f639cca233f4324b47"
});
// Owner-directed R5 dashboard maturity, exact page-local content only.
export const EI_MATURITY_BRANCH = "fix/executive-intelligence-r5-dashboard-maturity";
export const EI_MATURITY_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "d8f402f41ab8f9e82f64a5127f20f710d728bd27",
  "public/shared/js/executive-mis-dashboard.js": "af183657b22ab7ff03776442a6e51c91732e6126",
  "public/shared/js/executive-intelligence-model.js": "27dd46ad870cd9c4ed9cabaa19eaf55cf8c439b5"
});
// Final owner cosmetic refinements, two exact client blobs only.
export const EI_COSMETIC_BRANCH = "fix/executive-intelligence-final-cosmetics";
export const EI_COSMETIC_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "40e6537d746f9b9122abf204b4f7d4f0200c3bb5",
  "public/shared/js/executive-mis-dashboard.js": "99e3c3b8ec902100960a1ca6d4b0ac87ea04d8f7"
});
export const EI_R6_BRANCH = "fix/executive-intelligence-r6-retirement";
export const EI_R6_CLIENT_BLOBS = Object.freeze({
  "public/shared/js/module-registry.js": "f78f3ba6d1a403cf4b588afc5d285f48df962361",
  "public/shared/sales-viewer.html": "8e137302da17a20254d7af18c070726f82ecb5b8",
  "public/shared/js/sales-viewer.js": "abea8c67082baf547280e920a7df769a7c38f124"
});
// Owner-directed R7 design-language parity (27 Nov 2026): one exact page-local blob; JS and model are unchanged by R7.
export const EI_R7_BRANCH = "fix/executive-intelligence-r7-design-parity";
export const EI_R7_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "2080c2b5f8c130d85b683e46c1242e0b86fb0380"
});
export const EI_R8_BRANCH = "fix/executive-intelligence-r8-shell";
// R8 intermediate release (27 Nov 2026): the three exact page-local client blobs; no registry, permission or service-worker change.
export const EI_R8_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "98a10d4bc043c8bb3472d998e42d2dcb2673ed11",
  "public/shared/js/executive-mis-dashboard.js": "8fef6d45af965a665b6419aa5474d29407a8f0cb",
  "public/shared/js/executive-intelligence-model.js": "292ab388f06cd056eb1188e8062ae6954f419009"
});
// R8 narrow-screen correction: allow only the two page-local client blobs on the N1 branch.
const EI_R8_N1_BRANCH = "fix/ei-r8-narrow-screen-n1";
const EI_R8_N1_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "73cc5ff03d7f6f8b1ebf187acc28c885effa65ac",
  "public/shared/js/executive-mis-dashboard.js": "bb00be62f073530676e3d93dc08f21ab80943608",
});
// Debtor KYC client uses the existing Executive Intelligence shell and PWA delivery rules.
export const EI_DEBTOR_KYC_CLIENT_BRANCH = "codex/r8-debtor-kyc-client";
export const EI_DEBTOR_KYC_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "dacbc8351743b87b2662e52fda8bc1023a4c87c6",
  "public/shared/js/executive-mis-dashboard.js": "c823c22e413b795b55d4d5b3f7e7e9c76d21f263",
  "public/shared/js/executive-intelligence-model.js": "4324624bdd26dc41300caa5dbae57dd18194e174",
  "public/shared/js/ei-debtor-contract.js": "bfd8864fed70ba2bccfff8171e9dde2f19f574f9",
  "public/shared/js/ei-debtor-workspace.js": "c372ac1f58c350646100af19a2b883abb9e55296",
});
export const EI_KYC_PLACEMENT_BRANCH = "claude/ei-r8-kyc-placement-export";
// Owner-directed Debtor KYC placement (module header) and Finance Export relocation: exact client blobs only.
export const EI_KYC_PLACEMENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "e96059da32b288c6395f2ef6a6e1b6562d99ba58",
  "public/shared/js/executive-mis-dashboard.js": "c8919981845aa863767cb010dde70e99f21047ee",
  "public/shared/js/executive-intelligence-model.js": "4324624bdd26dc41300caa5dbae57dd18194e174",
  "public/shared/js/ei-debtor-contract.js": "bfd8864fed70ba2bccfff8171e9dde2f19f574f9",
  "public/shared/js/ei-debtor-workspace.js": "1c532a4d7be5ddda1a84fea437789100d799239b"
});
export const EI_SALES_R8_BRANCH = "claude/intelligent-euler-9hsk7l";
// Sales Performance R8 phases 1-3: exact client blobs only (no server, registry, permission or service-worker change).
export const EI_SALES_R8_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "23e446f98a9efaa894fc15174251932aa343d152",
  "public/shared/js/executive-mis-dashboard.js": "e4a4837bf37e3316eb6e301208dcfc5a93c86550",
  "public/shared/js/executive-intelligence-model.js": "a7f6d2828b34dfea637a9031c7b0497b322b01e4",
  "public/shared/js/ei-debtor-contract.js": "bfd8864fed70ba2bccfff8171e9dde2f19f574f9",
  "public/shared/js/ei-debtor-workspace.js": "1c532a4d7be5ddda1a84fea437789100d799239b"
});
export const EI_ACCESS_CLIENT_BRANCH = "claude/charming-franklin-aayrjy";
// R8 consolidated client (owner-approved pins): exact full blobs, this branch only, committed and working blob must both match.
export const EI_ACCESS_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "3f65a4227e85224074bc2ca051394a17f67df7ee",
  "public/shared/js/executive-mis-dashboard.js": "cbbadaf987ac543de3198449925ccd02486d913c",
  "public/shared/js/executive-intelligence-model.js": "05fb78cd4c2afe02c52d80b5588c660f1a6364a6",
  "public/shared/js/ei-debtor-contract.js": "e17474346ca5453cffad8ea60bdb66fae0fa4070",
  "public/shared/js/ei-debtor-workspace.js": "0fcd541be351cffef71653504e71913e9511da40",
  "public/shared/js/ei-capabilities.js": "802e9d6233a7ec169a56f5853e0ebe5c87a6540a",
  "public/shared/js/ei-debtor-fields.js": "2cea79ec9009591ce0bfdbaf8d830dc2cc9057e2"
});
export const EI_REGISTRY_BASE = "f78f3ba6d1a403cf4b588afc5d285f48df962361";
// Owner-approved PR #563 Sales Summary checkpoint (supersedes PR #561 on the same branch); exact client blobs only.
export const EI_FINANCE_ANALYTICS_BRANCH = "claude/kind-tesla-e7my36";
export const EI_FINANCE_ANALYTICS_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "9b29848c31091e26bc44a142b95659f069fbc4ad",
  "public/shared/js/executive-mis-dashboard.js": "10bf77ee029e1ed67fee707bc3654ae30a3fbff3",
  "public/shared/js/executive-intelligence-model.js": "6a233f98f9eb9cbbebd56bc86602a3884c25173f"
});
// Owner-authorised PR #566, reviewed 3 December 2026: exact final shell/Products client blobs, branch only.
export const EI_SHELL_PRODUCTS_BRANCH = "claude/zen-lovelace-e6fog6";
export const EI_SHELL_PRODUCTS_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "e460c21b92609790be178aad12e721284fe3b4e2",
  "public/shared/js/executive-mis-dashboard.js": "4226370e446ee266660d5427d0d3a72f7b5cdc24",
  "public/shared/js/executive-intelligence-model.js": "b3dbc91ee0513b8167b0acec24b83d29fb807597"
});
// Owner-authorised PR #567: exact reviewed scope/territory client blobs, including PWA cache-key advance.
export const EI_SCOPE_TERRITORY_BRANCH = "claude/ei-r8-scope-territory-closure";
export const EI_SCOPE_TERRITORY_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "3c05faafcc0a1e8cb4f596f0ddfa016f45f5416b",
  "public/shared/js/executive-mis-dashboard.js": "c5f8251e7c30f9f8eb4953595fa5b8bb8df5a1ed",
  "public/shared/js/executive-intelligence-model.js": "09ccce0d07ebe134a0ffd657392effc96369572b"
});
// Owner-accepted PR #569: exact Growth refinement client blobs.
export const EI_PRODUCTS_GROWTH_BRANCH = "claude/products-growth-refinement-o4bej9";
export const EI_PRODUCTS_GROWTH_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "f382567d51c0652d9a5ec28510e78e253178ed2f",
  "public/shared/js/executive-mis-dashboard.js": "93a9b53824f06849485bdf96123b6c715e22bf26",
  "public/shared/js/executive-intelligence-model.js": "7d8dcc1361fe96d131881056c0c35475210ec528"
});
// Owner-accepted PR #570: exact Portfolio/Finance and local Products refinement client blobs.
export const EI_PORTFOLIO_FINANCE_BRANCH = "claude/ei-r8-portfolio-finance-8qk9qj";
export const EI_PORTFOLIO_FINANCE_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "d0260a9afbc4c2df6cd577f9d0bfed2ebd67e9d6",
  "public/shared/js/executive-mis-dashboard.js": "8af7a302b35cb5840c3295670a2a98a6c4bdc0be",
  "public/shared/js/executive-intelligence-model.js": "281e3d9369ad1af8e2e09ba22c2070698e119b70"
});
// Owner-accepted History package, exact branch and client blobs only.
export const EI_HISTORY_BRANCH = "claude/ei-r8-sales-history-refinement";
export const EI_HISTORY_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "200d77a860f1f8f2d2076c2e64f320aa3c533beb",
  "public/shared/js/executive-mis-dashboard.js": "686c6a31afc4a65fcbc8e1fa433b98684b1af935",
  "public/shared/js/executive-intelligence-model.js": "b9378b7be28f60c42ea56433158b9d3014767d9b"
});
// Owner-accepted Territory and History heat map closure: exact branch and client blobs only.
export const EI_TERRITORY_CLOSURE_BRANCH = "claude/ei-r8-territory-heatmap-closure";
export const EI_TERRITORY_CLOSURE_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "bb1a6f0a20559176c705c244a15d3637f607fc10",
  "public/shared/js/executive-mis-dashboard.js": "baaa7eb2c0f7f274567f94fd3a03aef0bc9f222f",
  "public/shared/js/executive-intelligence-model.js": "fbcbdfeb3148b071c079a31b41c17322ed33e10a"
});
// Owner-accepted Exceptions and Data Health package: exact branch and client blobs only.
export const EI_EXCEPTIONS_HEALTH_BRANCH = "ei-r8-exceptions";
export const EI_EXCEPTIONS_HEALTH_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "c488c8a46c5a55fb0a82b5d0f7e1784900d3a486",
  "public/shared/js/executive-mis-dashboard.js": "147e6f0f554b9dfd76427ddeaf75db7bbb5b1e6a",
  "public/shared/js/executive-intelligence-model.js": "2239bf2596724f5378aae8a8298ed7e445689569"
});
export const EI_FINAL_RETIREMENT_BRANCH = "fix/final-sales-viewer-client-retirement";
export const EI_FINAL_RETIREMENT_BLOBS = Object.freeze({
  "public/shared/js/module-registry.js": "9ae5177f0b91ee25081fa53f98dedd022e2111fe",
  "public/shared/js/launcher-presentation-contract.js": "60131a74ce1479ac34617c0fb805bf78cf5bcefd",
});
export const EI_FINAL_RETIREMENT_DELETIONS = Object.freeze({
  "public/shared/sales-viewer.html": "8e137302da17a20254d7af18c070726f82ecb5b8",
  "public/shared/js/sales-viewer.js": "abea8c67082baf547280e920a7df769a7c38f124",
});
export function eiRetirementDeletionApproved(path, branch, baseBlob, committedExists, workingExists) {
 return branch === EI_FINAL_RETIREMENT_BRANCH && Object.hasOwn(EI_FINAL_RETIREMENT_DELETIONS,path) && baseBlob === EI_FINAL_RETIREMENT_DELETIONS[path] && committedExists === false && workingExists === false;
}
// Owner-accepted PR #580 local refinement; exact two page-local blobs only.
export const EI_MATFG_REFINEMENT_BRANCH = "claude/ei-r8-materials-fg-refinement";
export const EI_MATFG_REFINEMENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "5aa11774186f3048a98cc9e195d5e328d1f3c91f",
  "public/shared/js/executive-mis-dashboard.js": "dddb5c0d59db8c41945f69247f77dbb7db8bce8c",
});
// Owner-authorised PR #585 baseline: exact independently checked client blobs on this branch only.
export const EI_PRODUCTION_ALERTS_CLIENT_BRANCH = "claude/ei-r8-lenses-impl-a8s1bu";
export const EI_PRODUCTION_ALERTS_CLIENT_BLOBS = Object.freeze({
  "public/shared/js/ei-production-model.js": "22035efbe4e2dd4d262b3615d385349bc5f3b15c",
  "public/shared/js/executive-mis-dashboard.js": "92fe70d6b643720fc6ec1724ada55b228c78bfd1",
  "public/shared/js/executive-intelligence-model.js": "e7aec2849448794125b6e3d1883a1dd2e0a6fb99",
  "public/shared/executive-mis-dashboard.html": "1e3cf9f39a936ab7ca974d434beb69a8ac9e7d2d"
});
// Owner-accepted EI R8 final client (11 Dec 2026): exact client blobs on this branch only.
export const EI_R8_FINAL_CLIENT_BRANCH = "claude/ei-r8-production-refinement";
export const EI_R8_FINAL_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "c29072355e2e81a5a64147684b79b33506501229",
  "public/shared/js/executive-mis-dashboard.js": "80ba496984662879c2a20607a2c0f4a6b447f8b0",
  "public/shared/js/executive-intelligence-model.js": "dfd3d07c57c5ff03f1ac43971d61b4dadb486d2a",
  "public/shared/js/ei-production-model.js": "d291677c1fe6aed9adc311c082e94e5d7b125922",
  "public/shared/js/ei-alerts-model.js": "9416cf3502ee5cd6cc60d59e7bda26dde1dd89dd"
});
// Standalone Debtor KYC Workbench (owner-approved 12 Dec 2026): exact client blobs and the two reviewed migrations, this branch only.
export const EI_KYC_WORKBENCH_BRANCH = "feat/debtor-kyc-workbench";
export const EI_KYC_WORKBENCH_CLIENT_BLOBS = Object.freeze({
  "public/shared/css/sasv-debtor-kyc-workbench.css": "e9d043ab16851cdf9cb3abac7c5408a5ca1c6c94",
  "public/shared/debtor-kyc.html": "e4e8553b444907ea5cd49a954dbebbef77bb49b3",
  "public/shared/executive-mis-dashboard.html": "999257ca8890f498533b94b21d80290ab2552962",
  "public/shared/js/debtor-kyc-access.js": "f60112764fe50934254fc8ad8dce8ae56746472a",
  "public/shared/js/debtor-kyc-audit.js": "39e27370640fd5b012342a37c11a3806bb1ca382",
  "public/shared/js/debtor-kyc-commercial.js": "2b931ebebb235510a208bf1d296eff042bf78454",
  "public/shared/js/debtor-kyc-identity.js": "8c7185d804bda9363606a147fa6baf14ca0480dd",
  "public/shared/js/debtor-kyc-masters.js": "77ce0ae4adbff80147b2621e9a295196bdcd0ed4",
  "public/shared/js/debtor-kyc-model.js": "32faa362ae2c51e4ee40df72438e4a1fecf44cb5",
  "public/shared/js/debtor-kyc-ui.js": "3f6b942567fcb0ed96dc884b1c55e46d5b5e27e1",
  "public/shared/js/debtor-kyc-workbench.js": "a72ffe83c440ee1c90447ffe074d628c98f1d85b",
  "public/shared/js/debtor-kyc.js": "94d088b07dfdc933f59468fdbad0cb44edf9aa85",
  "public/shared/js/ei-capabilities.js": "32600909563bac51f3620910a797bdc6c7f476bc",
  "public/shared/js/ei-debtor-contract.js": "b1f392d2212e0ee34ad15d08c06e9601a3acda64",
  "public/shared/js/ei-debtor-workspace.js": "d451450a4fa1bbe59f67f427edd389b6a7d47a12",
  "public/shared/js/executive-mis-dashboard.js": "c7578acb03a41a9f001ea6459a586e8e5a8ed2fd"
});
// Debtor KYC Management Overview client (owner brief 14 Dec 2026, server PR #616): exact content pins for every client file this branch adds or changes. This head branch only.
export const EI_KYC_OVERVIEW_CLIENT_BRANCH = "claude/brave-dijkstra-nowb0p";
export const EI_KYC_OVERVIEW_CLIENT_BLOBS = Object.freeze({
  "public/shared/css/sasv-debtor-kyc-overview.css": "44fb5da7ecfb152e67dee7276b772b0e7aa61de3",
  "public/shared/debtor-kyc.html": "e48a81d1f9a9e969525cfb97f0595d75c2421e15",
  "public/shared/executive-mis-dashboard.html": "12a61be99f079f7de73b7d37db97340bce38dffc",
  "public/shared/js/debtor-kyc-audit.js": "3fd056289eaad1709231ea5191859f48086e4ee5",
  "public/shared/js/debtor-kyc-commercial.js": "cf1a02a3cf6420c6c798ce968310d0b998b83c26",
  "public/shared/js/debtor-kyc-identity.js": "b846b6623d682e9319598195586d51f573018941",
  "public/shared/js/debtor-kyc-masters.js": "9e62ad4e6ef766fb23e62873a79457866dc1fe30",
  "public/shared/js/debtor-kyc-overview-model.js": "8c9bc852fbdc88c93dd6a1b07508d1324d6ac78d",
  "public/shared/js/debtor-kyc-overview.js": "7d2e34531ca51fac99eafeb6885aff792dd20192",
  "public/shared/js/debtor-kyc-ui.js": "28e9a87d3ebfbef6201d60c662ad3f06a1ad58eb",
  "public/shared/js/debtor-kyc-workbench.js": "6faa30c65490947b8e11d5a0909ba7d05a5a016b",
  "public/shared/js/debtor-kyc.js": "0fbcb34c7d6c2bad8220542922e24217fc9e86c2",
  "public/shared/js/executive-mis-dashboard.js": "8e0a0e3d2c667712542d5ed84f33b269758b7e6b"
});
export const eiKycOverviewPins = (branch) => (branch === EI_KYC_OVERVIEW_CLIENT_BRANCH ? Object.entries(EI_KYC_OVERVIEW_CLIENT_BLOBS) : []);
// Owner-approved PEQ row-render hotfix, 21 Dec 2026: exact branch and reviewed blobs only.
export const PEQ_TOOLTIP_BRANCH = "fix/peq-rm-tooltip-20261221";
export const PEQ_TOOLTIP_BLOBS = Object.freeze({
  "public/shared/js/production-execution-queue.js": "e27aef84dae7b763e31eaa52abbad484aa89852e",
  "scripts/periodic-reporting/client/peq-render-regression.test.mjs": "e234d8b5df0a38fc118d1607dc01d485c3ca79bb",
});
export function eiClientApproved(path, branch, committedBlob, workingBlob) {
 const pins = branch === EI_MANAGEMENT_BRANCH ? EI_MANAGEMENT_BLOBS : branch === EI_RELIABILITY_BRANCH ? EI_RELIABILITY_BLOBS : branch === IND_EI_INTEGRATION_BRANCH ? { ...IND_EI_INTEGRATION_CLIENT_BLOBS, ...IND_EI_INTEGRATION_CI_BLOBS } : branch === EI_FINAL_CLOSURE_BRANCH ? EI_FINAL_CLOSURE_BLOBS : branch === PEQ_TOOLTIP_BRANCH ? PEQ_TOOLTIP_BLOBS : EI_PMR_MATERIAL_BRANCHES.includes(branch) ? EI_PMR_MATERIAL_BLOBS : branch === EI_PERIODIC_CLIENT_BRANCH ? EI_PERIODIC_CLIENT_BLOBS : branch === EI_PERIODIC_C1_BRANCH ? EI_PERIODIC_C1_BLOBS : branch === EI_KYC_OVERVIEW_CLIENT_BRANCH ? EI_KYC_OVERVIEW_CLIENT_BLOBS : branch === EI_KYC_WORKBENCH_BRANCH ? EI_KYC_WORKBENCH_CLIENT_BLOBS : branch === EI_R8_FINAL_CLIENT_BRANCH ? EI_R8_FINAL_CLIENT_BLOBS : branch === EI_PRODUCTION_ALERTS_CLIENT_BRANCH ? EI_PRODUCTION_ALERTS_CLIENT_BLOBS : branch === EI_MATFG_REFINEMENT_BRANCH ? EI_MATFG_REFINEMENT_BLOBS : branch === EI_FINAL_RETIREMENT_BRANCH ? EI_FINAL_RETIREMENT_BLOBS : branch === EI_EXCEPTIONS_HEALTH_BRANCH ? EI_EXCEPTIONS_HEALTH_BLOBS : branch === EI_TERRITORY_CLOSURE_BRANCH ? EI_TERRITORY_CLOSURE_BLOBS : branch === EI_HISTORY_BRANCH ? EI_HISTORY_BLOBS : branch === EI_PORTFOLIO_FINANCE_BRANCH ? EI_PORTFOLIO_FINANCE_BLOBS : branch === EI_PRODUCTS_GROWTH_BRANCH ? EI_PRODUCTS_GROWTH_BLOBS : branch === EI_SCOPE_TERRITORY_BRANCH ? EI_SCOPE_TERRITORY_BLOBS : branch === EI_SHELL_PRODUCTS_BRANCH ? EI_SHELL_PRODUCTS_BLOBS : branch === EI_FINANCE_ANALYTICS_BRANCH ? EI_FINANCE_ANALYTICS_BLOBS : branch === EI_BRANCH ? EI_CLIENT_BLOBS : branch === EI_R5_BRANCH ? EI_R5_CLIENT_BLOBS : branch === EI_MATURITY_BRANCH ? EI_MATURITY_CLIENT_BLOBS : branch === EI_COSMETIC_BRANCH ? EI_COSMETIC_CLIENT_BLOBS : branch === EI_R6_BRANCH ? EI_R6_CLIENT_BLOBS : branch === EI_R7_BRANCH ? EI_R7_CLIENT_BLOBS : branch === EI_R8_BRANCH ? EI_R8_CLIENT_BLOBS : branch === EI_R8_N1_BRANCH ? EI_R8_N1_CLIENT_BLOBS : branch === EI_KYC_PLACEMENT_BRANCH ? EI_KYC_PLACEMENT_BLOBS : branch === EI_SALES_R8_BRANCH ? EI_SALES_R8_BLOBS : branch === EI_ACCESS_CLIENT_BRANCH ? EI_ACCESS_CLIENT_BLOBS : branch === EI_DEBTOR_KYC_CLIENT_BRANCH ? EI_DEBTOR_KYC_CLIENT_BLOBS : null;
 return !!pins && Object.hasOwn(pins,path) && committedBlob === pins[path] && workingBlob === committedBlob;
}
export function eiRegistryApproved(path, branch, committedBlob, workingBlob, baseBlob) {
 return path === "public/shared/js/module-registry.js" && (baseBlob === EI_REGISTRY_BASE || (branch === EI_R6_BRANCH && baseBlob === EI_CLIENT_BLOBS[path]) || (branch === EI_FINAL_RETIREMENT_BRANCH && baseBlob === EI_R6_CLIENT_BLOBS[path])) && eiClientApproved(path,branch,committedBlob,workingBlob);
}

export const EI_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261125152054_executive_intelligence_r1_sales_inventory_registry.sql": "5b7b88d1087e986659af76b4ce618dd6e600384b",
  "supabase/migrations/20261126102211_executive_intelligence_r3_r4_reporting_parity.sql": "35c1f2f38a79fef25db03a3238d25737c601b935",
  "supabase/migrations/20261126103241_executive_intelligence_product_rows_type_fix.sql": "f03b4b87dff7f0edf8314b5d2f584b6ab822dd19",
  "supabase/migrations/20261126103624_executive_intelligence_facility_latency_fix.sql": "4536897f5ba091aec39e6ee50c106038bae29fbd",
  "supabase/tests/mis_g7/ei_access_live_catalog_fixture.sql": "172aee12360990ac88d26b04d55b6b20e25cfb6f",
  "supabase/tests/mis_g7/ei_r3_r4_access_pg.test.mjs": "f35c094c2e9b8fbafeb15c37023250cd4303130c",
  "supabase/tests/mis_g7/ei_r3_r4_extended_pg.test.mjs": "93d6db88d14d28214ed619fac3123abbc74e75a4",
  "supabase/tests/mis_g7/ei_r3_r4_pg.test.mjs": "3f4cc4a84c38e048a3a59e7a2d6d7ae60234a64a",
  "supabase/tests/mis_g7/mis_r1_reporting_pg.test.mjs": "6928a12ebd84ded192343df4af68740083c09c9b",
  // R8 server registrations, already applied in production (do not replay): Finance ageing and the guarded summary refresh.
  "supabase/migrations/20261127144051_ei_r8_finance_ageing.sql": "8342ff9e9e77085f2cf5398e7e9f993a09628d1d",
  "supabase/migrations/20261127154330_ei_guarded_summary_refresh.sql": "d754470b5797bd1928e65e624365382a2cdedce6"
});
export const EI_DEBTOR_KYC_BRANCH = "server/ei-debtor-kyc-foundation";
export const EI_DEBTOR_KYC_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261128084946_ei_r8_debtor_kyc_canonical.sql": "246158727c11ca935b3ada07000620e6306b8e53",
  "supabase/tests/mis_g7/debtor_kyc/baseline.sql": "0a3140d6a0e7daabd7a2d9ed7531135395a36923",
  "supabase/tests/mis_g7/debtor_kyc/capture.sql": "7c95d61d4248277b7b1ca55f18984e61dc0b74a3",
  "supabase/tests/mis_g7/debtor_kyc/production_authenticated.sql": "bd6de7b2ee633431923a77595ff78099bf1facf5",
  "supabase/tests/mis_g7/debtor_kyc/production_receipt.sql": "ee930fe4354d992fd0f5a814b05c761b1cbd6a16",
  "supabase/tests/mis_g7/debtor_kyc/regression.sql": "c999e0cce4fab4c6b17d3fed68db92cb873eda51",
  "supabase/tests/mis_g7/debtor_kyc/run.sh": "9669980fb33b5b717620748f6920990e6ecb63ca"
});
export const EI_STATE_SORTING_BRANCH = "server/ei-r8-state-sorting";
export const EI_STATE_SORTING_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261128153420_ei_r8_state_sorting.sql": "071a9c83af3cd377b29d5231572b2104deb89d9f",
  "supabase/tests/mis_g7/debtor_kyc/regression.sql": "245e32c4e76f5059513064ea3592e10667e1c456",
  "supabase/tests/mis_g7/debtor_kyc/run.sh": "869ac16a1aa6cd454fa90acb1083ad4020f2a296",
  "supabase/tests/mis_g7/debtor_kyc/state_sorting.sql": "2ed2ecc3460d38331f66c77da8907d1f475df85f",
  "supabase/tests/mis_g7/debtor_kyc/state_sorting_receipt.sql": "429ce0c423fae138ecd92edd644bb3994abfb75f",
});
// Owner-approved R8 access governance draft. These pins admit the exact PR
// payload to the source guard. Production registration is governed separately.
export const EI_ACCESS_GOVERNANCE_BRANCH = "codex/ei-r8-access-governance";
export const EI_ACCESS_GOVERNANCE_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261129104045_ei_r8_access_governance.sql": "70863a11d262a5363b21acc5ff3c8823b100094c",
  "supabase/tests/mis_g7/ei_access_governance_fixture.sql": "62618cf09447c9957b352ac2c5f0a9896bfbdc10",
  "supabase/tests/mis_g7/ei_r3_r4_access_pg.test.mjs": "b7ee223659fdb2803b1b68e314fd95605221d59d",
});
// Independently reviewed PR #584, exact tested head 68f9c7e88698ed3a7cf1597a489557bb432cb153; production activation separately gated.
export const EI_PRODUCTION_ALERTS_BRANCH = "chatgpt/ei-r8-production-alerts-server";
export const EI_PRODUCTION_ALERTS_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261208161725_ei_production_approved_cost_reference.sql": "7d98bd684f1e709fd0e6a22465c8c6cf553f9303",
  "supabase/rollback-evidence/ei-r8-production/drop_production_contracts.sql": "7f7f3f88c8d4197b2b129a97350a00b0df24c717",
  "supabase/rollback-evidence/ei-r8-production/restore_management_alerts.sql": "717bef12396bf04432a4ea2cebf62fdf0097459d",
  "supabase/rollback-evidence/ei-r8-production/restore_production_value_summary.sql": "0b411c5eb6787b62afd464fc9d6f59ab757e3448",
  "supabase/tests/mis_g7/ei_r8_production_pg.test.mjs": "4d9e733248c027ced6521b7de593c1f38b395be3",
  "supabase/tests/mis_g7/production_r8/fixture.sql": "117129d1b6896b93749c24d885a2eb1b67b6e8a0",
  "supabase/tests/mis_g7/production_r8/regression.sql": "0d7863e4549ead882506bfd21ba2aa66b16059a4"
});
// Owner-directed Production scope candidate, exact source files; deployment gated separately.
export const EI_PRODUCTION_SCOPE_BRANCH = "chatgpt/ei-r8-production-product-scope";
export const EI_PRODUCTION_SCOPE_BLOBS = Object.freeze({
  "supabase/migrations/20261209120000_ei_production_product_scope.sql": "8103f44f930dc0b8b5b7535b07a8693aa375258b",
  "supabase/tests/mis_g7/ei_r8_production_pg.test.mjs": "5747281545cf0d79defe5f11b112317810c2b523",
  "supabase/tests/mis_g7/production_r8/product_scope.sql": "e5a213eed9ea70b4755b56183514059d91850b47",
  "supabase/tests/mis_g7/production_r8/product_scope_fixture.sql": "6a90834cec4e228efe5d9540b07f68c60cc74638",
  "supabase/rollback-evidence/ei-r8-production/restore_product_scope.sql": "ab310af602f1163405de7774b4d041de3f91c382"
});
// R8 Management Alerts recovery and dispatcher as registered in production.
const EI_ALERTS_RECOVERY_BRANCH = "codex/ei-r8-canonical-management-alerts";
const EI_ALERTS_RECOVERY_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261211034319_ei_r8_management_alerts_performance_recovery.sql": "e86e785ded440ed3a02192e0669d0c2c0bc1031a",
  "supabase/migrations/20261211034757_ei_r8_management_alerts_reporting_dispatcher.sql": "0b4e6ad70b2596a9654187344ee7f54699f1645e"
});
// Owner-approved R8 Management Alerts closure as registered in production.
const EI_ALERTS_CLOSURE_BRANCH = "codex/ei-r8-evidence-metadata";
const EI_ALERTS_CLOSURE_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261211125141_ei_r8_management_alerts_evidence_metadata.sql": "188ac2f5d4b4b5e49533991905bc4813a9b48a43"
});
// Exact server-only Debtor KYC delivery and fixture blobs.
const EI_KYC_SERVER_FINAL_BRANCH = "feat/debtor-kyc-server-final";
const EI_KYC_SERVER_FINAL_BLOBS = Object.freeze({
  "supabase/migrations/20261212150000_debtor_kyc_live_contract_snapshot.sql": "3c1ff6be0a40c3cdea03456687b16b50c68fb425",
  "supabase/migrations/20261212151000_debtor_kyc_module_registration.sql": "790bc28240a41e890c3a474c0a2a4dab87dec51a",
  "supabase/migrations/20261213044532_debtor_kyc_server_final.sql": "d8758e146614d92d4c9166280653e02ebaf3faec",
  "supabase/tests/mis_g7/debtor_kyc/closure_acceptance.sql": "b357ac2e93ac7f872292af52311c27911684c6f7",
  "supabase/tests/mis_g7/debtor_kyc/run_server_final.sh": "31d3b9ce5b9d40bc3d3a5bb497b50b4229962c31",
  "supabase/tests/mis_g7/debtor_kyc/server_final.sql": "6d2faaf603b3fe00b0c9f18daf27a660c958bcc3",
  "supabase/tests/mis_g7/debtor_kyc/server_final_catalogue.sql": "c97e39990ed584122ba188ab12b3581a8e9a3d41",
});
// Owner-approved additive management overview: exact deployed migration and rollback-only acceptance suite.
export const EI_KYC_OVERVIEW_SERVER_BRANCH = "feat/debtor-kyc-overview-server";
export const EI_KYC_OVERVIEW_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261214175407_debtor_kyc_management_overview.sql": "0de58ff104058e981daca367da6f19e827bbeac8",
  "supabase/tests/mis_g7/debtor_kyc/overview_acceptance.sql": "80861ba41a0156da3159c5feb6edd8e1722e4d30"
});
// Owner-approved FG priority evidence: exact production migration, registered 17 Dec 2026.
export const EI_FG_PRIORITY_SERVER_BRANCH = "codex/ei-r8-fg-priority-evidence";
export const EI_FG_PRIORITY_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261217041404_ei_r8_fg_priority_evidence.sql": "711c409381903ee7e34537e860a3df5f4985337b"
});
// Owner-approved exact production periodic reporting evidence migration.
export const EI_PERIODIC_EVIDENCE_BRANCH = "codex/ei-periodic-pipeline-materials-evidence";
export const EI_PERIODIC_EVIDENCE_BLOBS = Object.freeze({
  "supabase/migrations/20261217065211_ei_periodic_pipeline_materials_evidence.sql": "64cfc58e58c317f07a960b43aab7d0fa58e81a09"
});
// Owner-approved exact periodic canonical blocker evidence production migration.
export const EI_PERIODIC_BLOCKER_BRANCH = "codex/ei-periodic-canonical-blocker-evidence";
export const EI_PERIODIC_BLOCKER_BLOBS = Object.freeze({
  "supabase/migrations/20261217072142_ei_periodic_canonical_blocker_evidence.sql": "05d9e53d7223c234c7d3036687f97f8b29cd5eda"
});
export function eiServerApproved(path,branch,committedBlob,workingBlob) {
 const pins = branch === EI_MANAGEMENT_BRANCH ? EI_MANAGEMENT_SERVER_BLOBS : branch === EI_RELIABILITY_BRANCH ? EI_RELIABILITY_SERVER_BLOBS : branch === IND_EI_INTEGRATION_BRANCH ? IND_EI_INTEGRATION_SERVER_BLOBS : branch === EI_FINAL_CLOSURE_BRANCH ? EI_FINAL_CLOSURE_SERVER_BLOBS : branch === EI_PERIODIC_BLOCKER_BRANCH ? EI_PERIODIC_BLOCKER_BLOBS : branch === EI_PERIODIC_EVIDENCE_BRANCH ? EI_PERIODIC_EVIDENCE_BLOBS : branch === EI_FG_PRIORITY_SERVER_BRANCH ? EI_FG_PRIORITY_SERVER_BLOBS : branch === EI_ALERTS_CLOSURE_BRANCH ? EI_ALERTS_CLOSURE_SERVER_BLOBS : branch === EI_ALERTS_RECOVERY_BRANCH ? EI_ALERTS_RECOVERY_SERVER_BLOBS : branch === EI_PRODUCTION_SCOPE_BRANCH ? EI_PRODUCTION_SCOPE_BLOBS : branch === EI_PRODUCTION_ALERTS_BRANCH ? EI_PRODUCTION_ALERTS_SERVER_BLOBS : branch === EI_ACCESS_GOVERNANCE_BRANCH ? EI_ACCESS_GOVERNANCE_SERVER_BLOBS
   : branch === EI_KYC_OVERVIEW_SERVER_BRANCH ? EI_KYC_OVERVIEW_SERVER_BLOBS
   : branch === EI_KYC_SERVER_FINAL_BRANCH ? EI_KYC_SERVER_FINAL_BLOBS
   : branch === EI_DEBTOR_KYC_BRANCH ? EI_DEBTOR_KYC_SERVER_BLOBS
   : branch === EI_STATE_SORTING_BRANCH ? EI_STATE_SORTING_SERVER_BLOBS
   : [EI_BRANCH,"fix/executive-intelligence-r1-server",EI_R8_BRANCH].includes(branch) ? EI_SERVER_BLOBS : null;
 return !!pins && Object.hasOwn(pins,path) && committedBlob===pins[path] && workingBlob===committedBlob;
}
// Owner-directed final refinement of Periodic Reporting (the eighth Executive Intelligence lens): the exact reviewed client blobs, active on that head branch only.
// Every other branch gets an empty list, so the protected-scope guard stays fully in force elsewhere. Any later edit to a listed file changes its blob and fails the guard until re-reviewed.
export const EI_PERIODIC_CLIENT_BRANCH = "claude/serene-volta-oc77kj";
export const EI_PERIODIC_CLIENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "62c3e5488ec062a3516e3951b84a373f79599b88",
  "public/shared/js/debtor-kyc.js": "f14257765017ac7682f45b00c0c7887cc41f974f",
  "public/shared/js/ei-production-model.js": "445571175a9fdb124322f288ef437d4123f6d747",
  "public/shared/js/executive-intelligence-model.js": "546b33a33025f6c9175527316268010962d215ca",
  "public/shared/js/executive-mis-dashboard.js": "98a9702b7fab358ed3ed3374ee4c5ea2847cf8d5",
  "public/shared/js/periodic-reporting-annex.js": "f9adf9b0dad5662dc326e91117206d5688f082a6",
  "public/shared/js/periodic-reporting-api.js": "6e2ce1a358e709a063de201436cd0da05ed0775a",
  "public/shared/js/periodic-reporting-brief.js": "885182e9a24775c8d613cb6d91827dffc0708c2b",
  "public/shared/js/periodic-reporting-charts.js": "8cba5e7bf3ae8376445d688e6fa46fcda5671225",
  "public/shared/js/periodic-reporting-contract.js": "e52a33541bfaa88edcc79ad13e4e4faef5ff999a",
  "public/shared/js/periodic-reporting-detail.js": "04614d3b67b31334daea446f68cd2e4ea8d092c7",
  "public/shared/js/periodic-reporting-export.js": "1e0d6360f7a4b512b1d34e78ace6ee3220dce73f",
  "public/shared/js/periodic-reporting-model.js": "41e750ae07150a0a4209ec2e56f73e565ff9233b",
  "public/shared/js/periodic-reporting-pdf.js": "b1de8c5dd8c8f0a7978dfd65a67dab37508e6e72",
  "public/shared/js/periodic-reporting-report.js": "19b37252a64a932945494874f1c6e0d97376c09a",
  "public/shared/js/periodic-reporting-story.js": "a1395822872f24a1d010f89a58b79c4fb48577cd",
  "public/shared/js/periodic-reporting-view.js": "8a6e48134ab9c671c02f48c88cbb9fcbb59965e7",
  "public/shared/js/periodic-reporting-wip.js": "ffca019671524b70464c3a961f617004382ab3ab",
  "public/shared/js/periodic-reporting.js": "de8626b58ae148d68fc32cceef5dd0232ac2586f",
  "public/shared/periodic-reporting/sasv-periodic-reporting.css": "5a6fb29a2120d3421dec519e73a52d930b50ab2e",
  "scripts/periodic-reporting/client/client.test.mjs": "ef298e9bb76b0e073576d7900f4d6660a28472a8",
  "scripts/periodic-reporting/client/fixtures.mjs": "4b3dc69d954817aade743382d0ee1e98406092ac",
  "scripts/periodic-reporting/client/harness.mjs": "35d6549b6a14943aed92c4d5e21f9c3f308b9314",
  "scripts/periodic-reporting/client/integration.test.mjs": "1ce6c16886c5593f497706b775b30b5db0f04ca2",
  "scripts/periodic-reporting/client/refinement.test.mjs": "61e1fe03da55408f73746b74c75e25060829a359",
  "scripts/periodic-reporting/client/mock-server.mjs": "d2b3746f02c70b01247c78ee1553e43fd210b10c",
  "scripts/wp10-g2-safeguards/wp11-approved-delta.mjs": "6fa3bb6d09796705a06a794af69393d1d74b337b"
});
// Owner-approved final C1 client package (PR #659, 20 Dec 2026): the exact reviewed blobs (23 original, re-pinned and extended to 29 files with the 20261220-pr23 final package; re-pinned again for the 20261222-pr26 live-export corrections, 40 files), active on that head branch only; empty on every other branch.
// Any later edit to a listed file changes its blob and fails the guard until re-approved.
export const EI_PERIODIC_C1_BRANCH = "claude/zealous-johnson-z0vbqk";
export const EI_PERIODIC_C1_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "c26cca916b02a512ca60de918a53eaf09da70aa9",
  "public/shared/js/executive-mis-dashboard.js": "3b81bf44b9b646be09e027172fba407f445f5035",
  "public/shared/js/periodic-reporting-annex.js": "6c3bd728b5aef03b160c7a92cc08642d4138a867",
  "public/shared/js/periodic-reporting-api.js": "5092296915f3a07453d06a8286ec2c39e98a5ada",
  "public/shared/js/periodic-reporting-brief.js": "25279d43281cb580377f127363280842cc8e54ed",
  "public/shared/js/periodic-reporting-charts.js": "83ed269a3d9f8c84f73373640017d1ac8025f515",
  "public/shared/js/periodic-reporting-contract.js": "12569cab48f41456f2ff0b06323438a579949715",
  "public/shared/js/periodic-reporting-detail.js": "08e80e2ba70d0f1fe2c27f2d4d1e6e9a9e675ef0",
  "public/shared/js/periodic-reporting-evidence.js": "9058c886c92025797dfdbcb4b5eea8a2b91613ac",
  "public/shared/js/periodic-reporting-export.js": "989b83c29873663673936fb5cafdf8fb607364fa",
  "public/shared/js/periodic-reporting-footer.js": "76e289df534248bce8d985b3720823973d750a38",
  "public/shared/js/periodic-reporting-model.js": "1ddbea2cd3b10b3cec1ccd60f28a1f984a9197ff",
  "public/shared/js/periodic-reporting-report.js": "f6af8825ab2cb10bf341f5c04dce3982b45f1c84",
  "public/shared/js/periodic-reporting-statement.js": "24616fc5f4491719bbb524f02ccdb3737d4a0f83",
  "public/shared/js/periodic-reporting-story.js": "96655cf5f9bad52af77ca46f1b7341dc00ca3de5",
  "public/shared/js/periodic-reporting-view.js": "c6ecb65e3907aae8fe5b3655f54f472edb85df2e",
  "public/shared/js/periodic-reporting.js": "cab916054ee1c944ebb8a98272314e3403a82ef2",
  "public/shared/js/production-execution-queue.js": "0226f76a7917473ae8e3657abfaa628caf48e6a6",
  "public/shared/periodic-reporting/sasv-periodic-reporting.css": "e35224012b2f65621f8769fe24c9a08370e5509b",
  "scripts/periodic-reporting/client/capture-final.mjs": "34d052ffaf0c0ce15ab04a5bee6c8d7fee702e52",
  "scripts/periodic-reporting/client/console-measure.test.mjs": "0f80b247a84bf478ec750ca237e9e0fc84177ff8",
  "scripts/periodic-reporting/client/final-c1-browser.test.mjs": "6ed9a4fe94b6c127d3ff9f8435ba6c953491cabf",
  "scripts/periodic-reporting/client/final-c1.test.mjs": "a2609014c652335b5487bcbd25c0f018065819ca",
  "scripts/periodic-reporting/client/final-client-browser.test.mjs": "cff777ddbcf6d5e5bd29f302604367660e2544a3",
  "scripts/periodic-reporting/client/final-lifecycle.test.mjs": "22b66dfbb4f005472e1943f7f923e5d395cbd684",
  "scripts/periodic-reporting/client/final-management.test.mjs": "b32bbd76db8d5bbfce9d56cee7406efea489564e",
  "scripts/periodic-reporting/client/fixtures.mjs": "aaa96b42ce83c59ed43bac56143eed3d914554c7",
  "scripts/periodic-reporting/client/harness.mjs": "9b7c99c5bef11bbcad3fd0fe9bd486ab2878012f",
  "scripts/periodic-reporting/client/integration.test.mjs": "e7941d09b68dcd4e651d5f545bf04ce2a906c8e1",
  "scripts/periodic-reporting/client/live-export-defects.test.mjs": "88609872ace66f6b930ca5b4fc8255e9ded5e275",
  "scripts/periodic-reporting/client/management-reconciliation.test.mjs": "2bb82f6223fa45f760846e32687a5f5120c59061",
  "scripts/periodic-reporting/client/mock-server.mjs": "3824f48949449a2e193b49fa8727885f60e200f8",
  "scripts/periodic-reporting/client/november-benchmark.mjs": "07f52c9a85f43cd1fda6bf5dff3c6bed14142674",
  "scripts/periodic-reporting/client/november-benchmark.test.mjs": "dd67c9bc8888a327a3a58abd26838143f7fbf91a",
  "scripts/periodic-reporting/client/partial-wip.test.mjs": "163346a0a1bdcdb806ec2222e8819c78d59db28f",
  "scripts/periodic-reporting/client/peq-pwa.test.mjs": "810013eee1ff700a96ac1001975c44bb7e24e558",
  "scripts/periodic-reporting/client/peq-render-regression.test.mjs": "e234d8b5df0a38fc118d1607dc01d485c3ca79bb",
  "scripts/periodic-reporting/client/refinement.test.mjs": "5ccb617d444016970b8486bc7824eca4c53d9f06",
  "scripts/periodic-reporting/client/statement.test.mjs": "f80eaf701bb3dcaf6c0755bccc9cc51a5c09814f",
  "scripts/periodic-reporting/client/valuation.test.mjs": "f6f910010a7c803cb28ee97ceba4f7f5e7665f72"
});
export const eiPeriodicPins = (branch) => (branch === PEQ_TOOLTIP_BRANCH ? Object.entries(PEQ_TOOLTIP_BLOBS) : branch === EI_PERIODIC_CLIENT_BRANCH ? Object.entries(EI_PERIODIC_CLIENT_BLOBS) : branch === EI_PERIODIC_C1_BRANCH ? Object.entries(EI_PERIODIC_C1_BLOBS) : []);

// Periodic Reporting coordinated client package (material evidence, manufacturing statement, Production Execution Queue status compatibility): exact reviewed blobs, active on that head branch only.
// Every other branch gets an empty list. Any later edit to a listed file changes its blob and fails the guard until re-reviewed.
export const EI_PMR_MATERIAL_BRANCH = "claude/pmr-material-evidence";
// The same reviewed package is continued on the session branch busy-bell-j5mzsw (PR #640 head is not writable from that session); the pins apply to both heads.
export const EI_PMR_MATERIAL_BRANCHES = Object.freeze([EI_PMR_MATERIAL_BRANCH, "claude/busy-bell-j5mzsw"]);
export const EI_PMR_MATERIAL_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "c882f5cbb523f84777553aa96cc5a530e49fd1ee",
  "public/shared/js/executive-mis-dashboard.js": "f7565340da8515651712cf5990b96a6277dccfbd",
  "public/shared/js/peq-gate-state.js": "c3777976885b5d1b5b687dbdac53871715447db3",
  "public/shared/js/periodic-reporting-annex.js": "cefa7c5079e94ad98bc81d07d21084ce3df75afc",
  "public/shared/js/periodic-reporting-api.js": "dffc887ea854d2fe607e436ece52c56ad9009c4a",
  "public/shared/js/periodic-reporting-brief.js": "a43b3dc3547e9548d13f268b083519c775d88f40",
  "public/shared/js/periodic-reporting-contract.js": "658f6ba54043d12305a67538c9093d839bb82a43",
  "public/shared/js/periodic-reporting-detail.js": "4a26d7377daeba4441a92c895908b1f4578d8aea",
  "public/shared/js/periodic-reporting-evidence.js": "b469cdc2eab3a697259e90ba6bd23517f8e3ef21",
  "public/shared/js/periodic-reporting-export.js": "9ae303d2ae277243aad3aee2a10bd17e9ac916bd",
  "public/shared/js/periodic-reporting-model.js": "565c4b64aa7f83e87f52e6429730fc8393dffaeb",
  "public/shared/js/periodic-reporting-pdf.js": "d188c8649ab3acd110329c3333ad8fed390a0230",
  "public/shared/js/periodic-reporting-report.js": "28a5a1cfd89247bd275aff505347281ca57a7e0a",
  "public/shared/js/periodic-reporting-statement.js": "5185f5a2d14c0379081e933176850a8a795b24d0",
  "public/shared/js/periodic-reporting-story.js": "4188a81f5c40f2acfdc8f85c03fb0020bee3ab0d",
  "public/shared/js/periodic-reporting-view.js": "da79d3c6e14273e62de8d37a180b5ee81773a1af",
  "public/shared/js/periodic-reporting-wip.js": "aff2deac9d56c46a51d5bd546423aa5f3209522d",
  "public/shared/js/periodic-reporting.js": "e8201b85ee7209cb2049953d136ca4311e975cb4",
  "public/shared/js/production-execution-queue.js": "2fec349fa27aba5e49eebea2eba0b0a6306deb62",
  "public/shared/periodic-reporting/sasv-periodic-reporting.css": "1bd856fa31a4c75eed4aabec69a7a519cda571c5",
  "public/shared/production-execution-queue.html": "7c5979ecd6d37422ad220cac88bcac81f3537267",
  "scripts/periodic-reporting/client/client.test.mjs": "f866c35eed92185cd20e1eabb3f3669203dc3435",
  "scripts/periodic-reporting/client/capture.mjs": "cc10c582393dcd7d5fd00927caf9ae9b28a2e694",
  "scripts/periodic-reporting/client/evidence-adversarial.test.mjs": "6dd9e403c761a6f45d303696aa2289351fd40137",
  "scripts/periodic-reporting/client/fixtures.mjs": "1687127810f1cc28f3d527230a8efe2dd7ac54db",
  "scripts/periodic-reporting/client/harness.mjs": "325ba72a541a08607ee51e9407fac1f4677414df",
  "scripts/periodic-reporting/client/integration.test.mjs": "e5132808dc613eec55a82f022a982b8e60a3163f",
  "scripts/periodic-reporting/client/mock-server.mjs": "c3b59e048129babef05ac89394a7aac0b102a678",
  "scripts/periodic-reporting/client/peq-compat.test.mjs": "d77f9e7ba6635f11c9ed3108a959ee4058a9d1e3",
  "scripts/periodic-reporting/client/peq-pwa.test.mjs": "8bb7f83be69951f1f3a051803e5f89ea2e61903e",
  "scripts/periodic-reporting/client/refinement.test.mjs": "7caad1ec953fd6d4a54f6b1fa99d0b6c74e4dc61",
  "scripts/periodic-reporting/client/statement.test.mjs": "067bf52f91a138aeaa771d3f9a6a8c90bda2c56b",
  "scripts/periodic-reporting/client/valuation.test.mjs": "0ffe6b483e1944611c6eb96926c7efb0ac3f742a"
});
export const eiPmrMaterialPins = (branch) => (EI_PMR_MATERIAL_BRANCHES.includes(branch) ? Object.entries(EI_PMR_MATERIAL_BLOBS) : []);

// Cross-module runtime reliability (PR #635): exact reviewed blobs of the client files this branch changes, active on that head branch only;
// empty on every other branch. Any later edit to one of these files fails the protected-file guards until re-reviewed.
export const RUNTIME_RELIABILITY_BRANCH = "claude/cross-module-runtime-reliability";
export const RUNTIME_RELIABILITY_BLOBS = Object.freeze({
  "js/production-planning-workbench.js": "78e85750328a6f9c49ea1e766d45d5700db65f7d",
  "js/update-log-status.js": "deab15228bf673d685cd2223d17dc2265c587d0a",
  "manage-category-map.html": "06a758dcd08598873c0b30bab0fbb1ad67fd8c16",
  "production-planning-workbench.html": "23c3972e6eecf2a9256c0e399484d85044a8fe11",
  "public/shared/bmr-card-not-initiated.html": "c5375945ceb2a3b800c9032d26bc4306d9e21516",
  "public/shared/bottled-stock.html": "f3db7366c79ca2ca41fbfceff605edad2a23831f",
  "public/shared/fg-bulk-stock.html": "1239c429559ec7e3cad26e00fc7e1095e998a72c",
  "public/shared/js/bmr-card-not-initiated.js": "b2242c526de4803a5b277826069c6f7897ffe989",
  "public/shared/js/bottled-stock.js": "dc9acf2bf9ea430ed65a9f3949fbfceec70c3a89",
  "public/shared/js/external-reviewer-workflow-entry.js": "0f1352ea6c223fbbc89afaa7f56548b830a88c4a",
  "public/shared/js/fg-bulk-stock.js": "5ef04aaca6e6df8c2b1ba7d30ce1cb51a34aa0ac",
  "public/shared/js/log-view.js": "71065e78fe325e4d5da4a1e3d4ce2782056640ae",
  "public/shared/js/manage-category-map.js": "2dd0e73f55153a305260907c3928e6109394cf41",
  "public/shared/js/mrp-material-board.js": "b7015b57b23524d4144e5b36ba300d05cee9b871",
  "public/shared/js/procurement-execution-console.js": "3d241242641be7e4648fb99e720b459e6c51da61",
  "public/shared/js/production-execution-queue.js": "88f7e46b8e357da9515091971d46d664b2f07c81",
  "public/shared/js/rm-seasonal-overlay.js": "7f87c3ef23669d9e53a6de4523c7ea741c6d2b1b",
  "public/shared/js/sasv-home-nav-early.js": "852e6a7f3448fba51d178152f6220cf26c65d8c4",
  "public/shared/js/sasv-home-nav.js": "ce21535233ef6322835887e4ae5fb55e31a9f6f4",
  "public/shared/js/stock-checker.js": "13201d6b5c3891a2e413eef7b7c80ecd457c0dfe",
  "public/shared/js/wip-stock.js": "c9e20a8d3ef0920dca701ce170ce9ff6bc858d41",
  "public/shared/production-execution-queue.html": "ff760b6c936833d1cd6804542cd9fab147a14ea0",
  "public/shared/stock-checker.html": "b8ef901a74adb357b3b2f8ebb5e6bbc816876aa7",
  "public/shared/view-logs.html": "3360839c32c02b6862d3ef9969376c8c43fab70d",
  "public/shared/wip-stock.html": "4b6dedaec39b2803edfc6949f67bfee4b425046e",
  "public/sw.js": "69549622780275720de6e671df90b51c0a747b24",
  "scripts/fg-bit-ux-1/sw-freshness.test.mjs": "bb2d6970851ca61a4af20c7d902614adf7dfd36f",
  "scripts/home-nav-reliability/audit-home-navigation.mjs": "734d568bddbec4bfec4477997a4f23b13fc93f85",
  "scripts/home-nav-reliability/browser.test.mjs": "7fc3fc7677bc27c761cb979f5f6ffcc8e8e3db2e",
  "scripts/home-nav-reliability/static.test.mjs": "894f43157a70fb2009c3d8a77475168e213a1dfa",
  "scripts/lib/pec-protected-path-guard.mjs": "d42d5075f7da3a3b1b50e80dead89d2a2c8329bc",
  "scripts/mis-g7-reporting/static.test.mjs": "9a3a5e9c85af8add30da7c18d7d6d81ad4e525c6",
  "scripts/pec-pwa-cache-freshness.test.mjs": "ada4b0cdabe8a7521371a589b830b1994feed218",
  "scripts/wp10-g2-safeguards/source.test.mjs": "905523b17e9bde45e514fa8ad515b7cc81a2b95d",
  "scripts/wp10-g2-safeguards/wp11-approved-delta.mjs": "7edfe08d9eea7ddc19ddb6b99bd676c6c98fcee6",
  "update-log-status.html": "00e11cf50d70d7facee9715d2bb44de41f93a846"
});
export const runtimeReliabilityPins = (branch) => (branch === RUNTIME_RELIABILITY_BRANCH ? Object.entries(RUNTIME_RELIABILITY_BLOBS) : []);

// EI final closure (#641, PR #675): exact owner-approved blobs (22 Dec 2026), active on that head branch only; every other branch gets an empty list.
// Client/test blobs and the two already-deployed migrations are pinned separately. Any later edit to a listed file fails the guards until re-reviewed.
export const EI_FINAL_CLOSURE_BRANCH = "claude/fervent-curie-9js68j";
export const EI_FINAL_CLOSURE_BLOBS = Object.freeze({
  "public/shared/css/sasv-stock-checker.css": "5a91f40446e2a4deefdc9d6c0943e547891b4c3e",
  "public/shared/executive-mis-dashboard.html": "54f45b5125005643605fefeaa90e94ac66449de7",
  "public/shared/js/executive-intelligence-model.js": "9be135c3c2811821edac8713f2b6645b1c686f16",
  "public/shared/js/executive-mis-dashboard.js": "04bdc43567ac72d6d9d0ff19c4edd4898d2f0834",
  "public/shared/js/fill-planner.js": "a453c8ce46be1b36f6fc094d1c5913a41d9e3f93",
  "public/shared/js/periodic-reporting-annex.js": "1345938567ec1a1487c46ff180ecf795798962b4",
  "public/shared/js/periodic-reporting-api.js": "2604cc3c4e0b6f35bbefde77764263dd34f196b5",
  "public/shared/js/periodic-reporting-brief.js": "23bc1dab96d1a67d2fdfe84c68268cc591bf0dcb",
  "public/shared/js/periodic-reporting-detail.js": "9c769c4c29fee65060b8af999c7b21f79f478ffa",
  "public/shared/js/periodic-reporting-evidence.js": "2dfd1d021f65988c4c74c6cb1f721ad5cdfe5609",
  "public/shared/js/periodic-reporting-export.js": "dccb51c9b0e568c63b2636b30e3a1398c55aceac",
  "public/shared/js/periodic-reporting-model.js": "8b186b861e845e31f2f34348077e6e2327622d13",
  "public/shared/js/periodic-reporting-report.js": "f0a747501dbe459d74c9fbd097b4622256fef5f6",
  "public/shared/js/periodic-reporting-statement.js": "44c390721b5f059b375146dae394a6ab9457488c",
  "public/shared/js/periodic-reporting-story.js": "369c99011ae95705ee80b74f8b1f5401a92dd576",
  "public/shared/js/periodic-reporting-view.js": "3782a65e488ab4afb3dfce1f59efbd9576e5f2de",
  "public/shared/js/periodic-reporting.js": "1cad2185011dd0d14cd08f0af5d60ba4142e8fcc",
  "public/shared/js/production-execution-queue.js": "1651230fc7c1708b173deeb3bc3256abd0cc0097",
  "public/shared/js/products.js": "afd3a7fab7ccd8468d4d999f7f13f07d4cfa6f4c",
  "public/shared/js/stock-checker.js": "4e5f741aa31d69b74a79a47c315b3a68aa54f945",
  "public/shared/manage-products.html": "67d3a6a4415ad8a10c1a381e091601849022a951",
  "public/shared/stock-checker.html": "377548e7f5b29d86e5a259d3d65f06ee1304f515",
  "scripts/fill-planner/browser.test.mjs": "f6d5a8834671f053710ce345bf62932e6a161fff",
  "scripts/fill-planner/harness.mjs": "5458a5a44fd8b3d35160d9028e033dbe823f5a71",
  "scripts/mis-c1/ei-stock-fixture.mjs": "e42485e24366e2dcbd7ea5a0751b63bbaceccafb",
  "scripts/mis-g7-reporting/executive-intelligence-r8-stock.test.mjs": "65bb2a979a867f1df9041aad8f2d2fdac54541d0",
  "scripts/periodic-reporting/client/ei-final-closure-traded-products.test.mjs": "60c7455191b40a4748eac00b715b74c403ec0f25",
  "scripts/periodic-reporting/client/final-client-browser.test.mjs": "24cb32fc73d694d84dfed20378b4aa75724c438e",
  "scripts/periodic-reporting/client/final-management.test.mjs": "2376d11b2684477e8f1d6af3fa34e24481a76ef8",
  "scripts/periodic-reporting/client/harness.mjs": "8fa0b54486917085cc4ab26138318ed1bdc6eb07",
  "scripts/periodic-reporting/client/integration.test.mjs": "ce78f14a0c4b1ae9675d35484285e8a5dd668314",
  "scripts/periodic-reporting/client/management-reconciliation.test.mjs": "56a5354926b03f35fa41744de49498db02fed9a7",
  "scripts/periodic-reporting/client/peq-pwa.test.mjs": "fbff39f743f67240b024b57c5ba8629e6103f789",
  "scripts/product-sku-lifecycle-smoke.mjs": "bef4bf9dddde2f2da5cf6f0b2e743e7507e916ad"
});
export const EI_FINAL_CLOSURE_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql": "f4e19a393d4e90ecf49975dad7bc8e98ccb83eef",
  "supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql": "a5abd467d655a09e839a7c27b476b920fbf46b97"
});
// The candidate-harness workflow change already reviewed in the server phase (commits 4e12435, 6d58530: two candidate steps and the two migration path triggers).
export const EI_FINAL_CLOSURE_CI_BLOBS = Object.freeze({
  ".github/workflows/periodic-reporting.yml": "1cfec6aaf677709809216c7e277a2e6ed6b3aa12"
});
export const eiFinalClosurePins = (branch) => (branch === EI_MANAGEMENT_BRANCH ? [...Object.entries(EI_MANAGEMENT_BLOBS), ...Object.entries(EI_MANAGEMENT_SERVER_BLOBS), ...Object.entries(EI_MANAGEMENT_GUARD_BLOBS), ...Object.entries(EI_MANAGEMENT_CI_BLOBS)] : branch === EI_RELIABILITY_BRANCH ? [...Object.entries(EI_RELIABILITY_BLOBS), ...Object.entries(EI_RELIABILITY_SERVER_BLOBS), ...Object.entries(EI_RELIABILITY_GUARD_BLOBS), ...Object.entries(EI_RELIABILITY_CI_BLOBS)] : branch === IND_EI_INTEGRATION_BRANCH ? [...Object.entries(IND_EI_INTEGRATION_CLIENT_BLOBS), ...Object.entries(IND_EI_INTEGRATION_SERVER_BLOBS), ...Object.entries(IND_EI_INTEGRATION_CI_BLOBS)] : branch === EI_FINAL_CLOSURE_BRANCH ? [...Object.entries(EI_FINAL_CLOSURE_BLOBS), ...Object.entries(EI_FINAL_CLOSURE_SERVER_BLOBS), ...Object.entries(EI_FINAL_CLOSURE_CI_BLOBS)] : []);
// A migration addition is approved only for the exact branch, exact path, status "A" (added, never modified, deleted or renamed) and exact blob.
export const eiFinalClosureMigrationApproved = (path, branch, status, blob) => status === "A" && ((branch === EI_FINAL_CLOSURE_BRANCH && Object.hasOwn(EI_FINAL_CLOSURE_SERVER_BLOBS, path) && EI_FINAL_CLOSURE_SERVER_BLOBS[path] === blob) || (branch === IND_EI_INTEGRATION_BRANCH && Object.hasOwn(IND_EI_INTEGRATION_SERVER_BLOBS, path) && IND_EI_INTEGRATION_SERVER_BLOBS[path] === blob) || (branch === EI_RELIABILITY_BRANCH && Object.hasOwn(EI_RELIABILITY_SERVER_BLOBS, path) && EI_RELIABILITY_SERVER_BLOBS[path] === blob) || (branch === EI_MANAGEMENT_BRANCH && Object.hasOwn(EI_MANAGEMENT_SERVER_BLOBS, path) && EI_MANAGEMENT_SERVER_BLOBS[path] === blob));

// ---------------------------------------------------------------------------------------------------------------
// e-Aushadhi EA-SERVER-FINAL-CLOSURE server lane (draft PR #661). Active on the exact head branch below and nowhere else.
// Every supabase/ path the branch adds is pinned by exact Git blob and by change type; nothing is wildcarded. The lane admits
// ADDED files only (new migrations, unexecuted historical registrations, server tests); a modified, deleted or renamed path
// is never admitted, so an already-applied migration cannot be edited under this lane. The pin block is generated by
// scripts/eaushadhi-server-pins.mjs after implementation and tests are frozen; do not edit it by hand.
// ---------------------------------------------------------------------------------------------------------------
export const EAUSHADHI_SERVER_BRANCH = "claude/bold-wozniak-mmhuxw";
export const EAUSHADHI_CHANGE_TYPES = Object.freeze(["NEW_MIGRATION", "HISTORICAL_REGISTRATION", "SERVER_TEST", "EDGE_FUNCTION", "CONFIG_ENTRY"]);
// EAUSHADHI_SERVER_PINS_BEGIN
export const EAUSHADHI_SERVER_PINS = Object.freeze({
  "supabase/config.toml": { blob: "7bcfaf6e61db853ff209c87c2f4a147f339e8980", type: "CONFIG_ENTRY" },
  "supabase/functions/eaushadhi-support-doc-verify/index.ts": { blob: "693cd4c2bf9b0ca73763a093978d3de5e1ee1552", type: "EDGE_FUNCTION" },
  "supabase/migrations/20260901144223_create_regulatory_foundation.sql": { blob: "7cf7901553569f4a6dd634c00fd62141fda6e9fe", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20260901150723_add_immutable_source_capture_and_relational_resolution.sql": { blob: "9c8423df550512ac8570e797fd93c3ac18032923", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20260902093158_eaushadhi_portal_review_and_readiness_layer_v2.sql": { blob: "e129bb8ada2916ea67ea754957797dbed043f2d6", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20260902100248_eaushadhi_product_review_overlay_v2.sql": { blob: "5852bc39acfc5231ec0b39ac8ba4f202b43db668", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20260902101044_eaushadhi_pharmacological_action_review_and_evidence_status_v2.sql": { blob: "908d977d16fa28f9af6c0038986f313dbfb60f9c", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20260907150958_eaushadhi_first_controlled_worker_lifecycle.sql": { blob: "47fe341d6adffe7370bfdb3026b83f99991b8ad1", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20260908085948_eaushadhi_product_portal_classification_review.sql": { blob: "70c0c881ba15545fd3934c76d9733f5149b075cd", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261025163252_wp07_ux1_2_worklist_classification.sql": { blob: "50b5f4f5f4d138a256304054a8c1df10b291d48f", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261025173239_wp07_ux1_four_eyes.sql": { blob: "f8fb5b7b9950a0e1b4efe8dcb6a1742d31767ef8", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261026133841_wp07_ux2_stage_review_state.sql": { blob: "cd7a3710e73f29fa1a9ef924a7974ca396482665", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261027135522_wp07_ux3_bulk_seed_review_rows.sql": { blob: "c3fcb3eb01788fd4ae8b7052870bb909c2966977", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261027161124_wp07_ux4_saved_for_review_by.sql": { blob: "46f9bd7feda2bc375091a9bf72086e18cbb333dc", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261029141456_wp07_pkg2_correction_note_separator.sql": { blob: "09b4fee3fb07bb57e6de94dd4f57b89dd763309e", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261029141512_wp07_pkg3a_portal_entry_gate.sql": { blob: "146a5c08637bdd2c68f9b41f460651edb9218977", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261029144643_wp07_pkg1_portal_option_capture_load.sql": { blob: "1f43d13f5319ccc42b319f3b5026c6f43d203199", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261031102139_eaushadhi_ux9_bulk_source_reference.sql": { blob: "047bf5a2ae1f6efb1f9b8f760923f4f7aab458ed", type: "HISTORICAL_REGISTRATION" },
  "supabase/migrations/20261221120000_eaushadhi_server_final_projection.sql": { blob: "cbc988b3140f1efae21fee4c480d9f8c6c0a6440", type: "NEW_MIGRATION" },
  "supabase/migrations/20261221120100_eaushadhi_anon_rpc_execute_hardening.sql": { blob: "679face770c8e390237b34e617909165d8c60c15", type: "NEW_MIGRATION" },
  "supabase/tests/eaushadhi/00_fixture.sql": { blob: "3b79a9e961492136e053c3c7eb78eb2b59243df0", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/01_migration_acceptance.sql": { blob: "c04f5ef08b55f186a73a9dedf9d6f5d2ddead38b", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/02_inventory_source_acceptance.sql": { blob: "e2a9a7c03274b684fc2e0633a72a45ebc97068c6", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/03_preparation_validation_acceptance.sql": { blob: "114d72a7b07dcf6cf7bfea65103ac71d774a87c4", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/04_permissions_four_eyes_acceptance.sql": { blob: "c194b6222b98c31f1396ebc47a576c39d4bd5e43", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/05_version_hash_audit_acceptance.sql": { blob: "15508fb5a13fa8c7a4b62ffa658751280e940bc7", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/06_qc_evidence_acceptance.sql": { blob: "64f7c80120e94fbbfa12304958b39a79689802f5", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/07_portal_lifecycle_acceptance.sql": { blob: "1a36420d59406e4fe521a397ac0330386cf1f4df", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/08_completeness_acceptance.sql": { blob: "907a4ca85085de08eab9dc111ff2d271d430d0d9", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/09_idempotency_concurrency_acceptance.sql": { blob: "bd6b3565efc196759f2ce94856c682798a4f833b", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/10_scale_acceptance.sql": { blob: "6a86217ce62b5b78bf9fdb37e15b123f7a91cf20", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/11_closure_semantics_acceptance.sql": { blob: "a5cbf1c6774ff2731579cd1838fa6a579c3f0073", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/12_support_doc_verifier_acceptance.sql": { blob: "11f1c63a96fe29cef9606e77ed6614c57c873e7b", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/13_production_authorization_compat.sql": { blob: "46a4f872b8257d56ee3041639c87aef6d9abfe46", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/bench/perf_evidence.sql": { blob: "65416bfdb2fb43e3d5cc6f0177c1d4d0dbdd1461", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/catalog/10_catalog_functions.sql": { blob: "3f832c97290eaf7bcfd81647768d40f305645461", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/catalog/11_catalog_tables.sql": { blob: "d8e66b579abc1ad75ae79307c280134f3205609a", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/catalog/12_grants.sql": { blob: "11902221130eb5f09640a8725160432d51917f28", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/catalog/catalog_fingerprint.sql": { blob: "8d2b1bf074e4ab8d73008cc069f78afd2d7b0d1a", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/catalog/grants_fingerprint.sql": { blob: "734591d5a95aed5bd7f0f7401d82d0bdbd95c3e7", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/catalog/prod_fingerprint_20261220.txt": { blob: "e8d0315b0e185e08ddf840d0dd79167a45d9b5a8", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/fixtures/live_governance_contract_20261220.sql": { blob: "ded5d173176f93b09a297f7bfc9fe8aea2ff1501", type: "SERVER_TEST" },
  "supabase/tests/eaushadhi/fixtures/scenario_helpers.sql": { blob: "d24dac8639125f72c9b78c58f816542e0d418822", type: "SERVER_TEST" }
});
// EAUSHADHI_SERVER_PINS_END
const EA_MIGRATION_RE = /^supabase\/migrations\/\d{14}_(eaushadhi|wp07)_[a-z0-9_]+\.sql$/;
const EA_TEST_RE = /^supabase\/tests\/eaushadhi\/[A-Za-z0-9_./-]+$/;
// The two foundation registrations (owner-approved 2026-12-20) are exact paths, not a pattern; the single new Edge Function is an exact path too.
const EA_FOUNDATION_PATHS = Object.freeze([
  "supabase/migrations/20260901144223_create_regulatory_foundation.sql",
  "supabase/migrations/20260901150723_add_immutable_source_capture_and_relational_resolution.sql",
]);
// The one bounded configuration change (owner-approved 2026-12-21): the single [functions.eaushadhi-support-doc-verify] stanza in supabase/config.toml.
// It is the only modified (status "M") path the lane admits, and only at its exact pinned blob.
const EA_CONFIG_PATH = "supabase/config.toml";
const EA_EDGE_FUNCTION_PATH = "supabase/functions/eaushadhi-support-doc-verify/index.ts";
const eaPathMatchesType = (p, type) =>
  type === "SERVER_TEST" ? EA_TEST_RE.test(p)
  : type === "EDGE_FUNCTION" ? p === EA_EDGE_FUNCTION_PATH
  : type === "CONFIG_ENTRY" ? p === EA_CONFIG_PATH
  : type === "HISTORICAL_REGISTRATION" ? EA_MIGRATION_RE.test(p) || EA_FOUNDATION_PATHS.includes(p)
  : EA_MIGRATION_RE.test(p);
// One path: admitted only on the exact branch, with the exact committed blob, an unmodified working tree, and change status "A" (added).
export function eaushadhiServerApproved(path, branch, committedBlob, workingBlob, changeStatus, pins = EAUSHADHI_SERVER_PINS) {
  if (branch !== EAUSHADHI_SERVER_BRANCH) return false;
  if (!Object.hasOwn(pins, path)) return false;
  const pin = pins[path];
  // added files only, except the single pinned config entry which is a modification of an existing file
  if (changeStatus !== (pin.type === "CONFIG_ENTRY" ? "M" : "A")) return false;
  return EAUSHADHI_CHANGE_TYPES.includes(pin.type) && eaPathMatchesType(path, pin.type) && committedBlob === pin.blob && workingBlob === committedBlob;
}
// Whole-branch evaluation: every supabase/ entry the branch changes plus every untracked supabase/ file. Returns violations (empty = admitted).
// On any other branch it returns [] so every existing lane keeps exactly its own rules.
export function eaushadhiServerScopeViolations(branch, entries, untracked = [], pins = EAUSHADHI_SERVER_PINS) {
  if (branch !== EAUSHADHI_SERVER_BRANCH) return [];
  const out = [];
  for (const e of entries) {
    if (e.status !== "A" && !(e.status === "M" && pins[e.path]?.type === "CONFIG_ENTRY")) out.push(`${e.path}: change status ${e.status} is not admitted (added files only; applied migrations are immutable)`);
    else if (!Object.hasOwn(pins, e.path)) out.push(`${e.path}: not in the exact approved e-Aushadhi server scope`);
    else if (!eaushadhiServerApproved(e.path, branch, e.committedBlob, e.workingBlob, e.status, pins)) out.push(`${e.path}: blob ${e.committedBlob} / working ${e.workingBlob} differs from the pinned ${pins[e.path].blob}`);
  }
  for (const u of untracked) out.push(`${u}: untracked supabase path is not admitted`);
  return out;
}

// ---- e-Aushadhi support-document read closure lane (PR #668, owner-approved exact permit; server receipt section 8) ----------------
// Exact branch, exact paths, exact committed blob == working-tree blob, no wildcard. Added files, plus a modification only of an existing
// e-Aushadhi test file from exactly its recorded previous blob. supabase/config.toml, supabase/functions/**, historical migrations and every
// other path are never admitted. Every pin must be used, nothing may be untracked.
export const EAUSHADHI_CLOSURE_BRANCH = "feat/eaushadhi-support-doc-read-20261221";
export const EAUSHADHI_CLOSURE_PINS = Object.freeze({
  "supabase/migrations/20261221150000_eaushadhi_extend_product_readiness_document_detail.sql": { blob: "d45b3bfdd6a56e8968e6c44a87285228e64e4fa3", status: "A" },
  "supabase/migrations/20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql": { blob: "3a80c1ea011a76b4e2cd149e35a791f2554cd448", status: "A" },
  "supabase/tests/eaushadhi/01_migration_acceptance.sql": { blob: "c04f5ef08b55f186a73a9dedf9d6f5d2ddead38b", status: "M", previous: "3e05e74422e08f1ff36998f050cd58628349c740" },
  "supabase/tests/eaushadhi/08_completeness_acceptance.sql": { blob: "d87a26a8f00f5a3cab5991b18dbeea93d7e732f7", status: "M", previous: "907a4ca85085de08eab9dc111ff2d271d430d0d9" },
  "supabase/tests/eaushadhi/14_support_document_read.sql": { blob: "c1ac980f30d6259a85291f530b65f1b1db92f4ca", status: "A" },
  "supabase/tests/eaushadhi/15_support_document_fail_closed.sql": { blob: "4d35a337a7b986313b69b5e85b27338395e30aec", status: "A" },
  "supabase/tests/eaushadhi/16_canonical_uniqueness_and_integrity_resilience.sql": { blob: "c1ecd48e6adc250c485ff1d82269e97c4135765f", status: "A" },
});
const EA_CLOSURE_BLOB_RE = /^[0-9a-f]{40}$/;
const EA_CLOSURE_MIGRATION_RE = /^supabase\/migrations\/\d{14}_eaushadhi_[a-z0-9_]+\.sql$/;
const EA_CLOSURE_TEST_RE = /^supabase\/tests\/eaushadhi\/[A-Za-z0-9_./-]+$/;
const eaClosureNever = (p) => p === "supabase/config.toml" || p.startsWith("supabase/functions/") || p.includes("..");
export function eaushadhiClosureApproved(path, branch, facts, pins = EAUSHADHI_CLOSURE_PINS) {
  if (branch !== EAUSHADHI_CLOSURE_BRANCH || eaClosureNever(path) || !Object.hasOwn(pins, path)) return false;
  const pin = pins[path];
  if (!EA_CLOSURE_BLOB_RE.test(pin.blob) || !EA_CLOSURE_BLOB_RE.test(String(facts.committed)) || !EA_CLOSURE_BLOB_RE.test(String(facts.working))) return false;
  if (facts.status !== pin.status) return false;
  if (facts.committed !== pin.blob || facts.working !== pin.blob) return false;
  if (pin.status === "A") return (EA_CLOSURE_MIGRATION_RE.test(path) || EA_CLOSURE_TEST_RE.test(path)) && facts.previous == null && pin.previous == null;
  return pin.status === "M" && EA_CLOSURE_TEST_RE.test(path) && EA_CLOSURE_BLOB_RE.test(String(pin.previous)) && facts.previous === pin.previous;
}
export function eaushadhiClosureScopeViolations(branch, entries, pins = EAUSHADHI_CLOSURE_PINS, untracked = []) {
  if (branch !== EAUSHADHI_CLOSURE_BRANCH) return [];
  const out = [];
  for (const e of entries) if (!eaushadhiClosureApproved(e.path, branch, e, pins)) out.push(`${e.path}: status ${e.status} / blob ${e.committed} is not the exact approved change`);
  const seen = new Set(entries.map((e) => e.path));
  for (const q of Object.keys(pins)) if (!seen.has(q)) out.push(`pinned path not changed: ${q}`);
  for (const u of untracked) out.push(`${u}: untracked supabase path is not admitted`);
  return out;
}

// IND/EI integration lane (issue #641): exact Git blobs of what the integration branch adds or changes on top of main. Active on the exact head branch below and nowhere else.
// Generated by scripts/mis-g7-reporting/gen-ind-ei-integration-pins.mjs after the content is frozen; do not edit by hand. A later edit to a listed file fails the guards until re-generated and re-reviewed.
// IND_EI_INTEGRATION_PINS_BEGIN
export const IND_EI_INTEGRATION_BRANCH = "claude/ind-ei-integration-641";
export const IND_EI_INTEGRATION_CLIENT_BLOBS = Object.freeze({
  "public/shared/css/sasv-stock-checker.css": "5a91f40446e2a4deefdc9d6c0943e547891b4c3e",
  "public/shared/executive-mis-dashboard.html": "76a185b7587a59ad668c4be7f587c5a4d3b2e172",
  "public/shared/js/executive-intelligence-model.js": "9be135c3c2811821edac8713f2b6645b1c686f16",
  "public/shared/js/executive-mis-dashboard.js": "7a9ec2d6ba8a7ef1a612c2f9b36bf1458a4170b2",
  "public/shared/js/fill-planner.js": "a453c8ce46be1b36f6fc094d1c5913a41d9e3f93",
  "public/shared/js/periodic-reporting-annex.js": "e3ca21753010cf488768aa96489f6660f77f90f8",
  "public/shared/js/periodic-reporting-api.js": "d7a9999fdd432daff7e38e642eb867e682b28e03",
  "public/shared/js/periodic-reporting-brief.js": "dc062bafe14feb9d4659744b453a807783295ba1",
  "public/shared/js/periodic-reporting-charts.js": "77de8b86b336cade1826a6d1eea576110e13107d",
  "public/shared/js/periodic-reporting-contract.js": "bb3a09882544840b168b2ef67e6586d2e32c15b3",
  "public/shared/js/periodic-reporting-detail.js": "e3f5f863c20e2ef3abb5ed41b19a8de61b7b6414",
  "public/shared/js/periodic-reporting-diagnostics.js": "aa06ab6d58a0fcea3e3e80ddf26f54c72caeb1d5",
  "public/shared/js/periodic-reporting-evidence.js": "f8e17f1ed7e5e00f7625fe1df58419bd3316b3d6",
  "public/shared/js/periodic-reporting-export.js": "e04a3573ab113959d5df00880dbb121ec4e2c3a6",
  "public/shared/js/periodic-reporting-footer.js": "f17572d2331ae28abd4fdcdee18b02d6f9c0d1fb",
  "public/shared/js/periodic-reporting-management.js": "6167da0566732cbe141ad6cb46972a3731c2d77b",
  "public/shared/js/periodic-reporting-matrix.js": "3aea9d412d5d0afa9beb36d3d15d572acb1ae29c",
  "public/shared/js/periodic-reporting-model.js": "67d58c9fe53b59da12960f689ce1ae193c98db6c",
  "public/shared/js/periodic-reporting-readiness.js": "86231784851ea2de879daac537e088ef10a95d20",
  "public/shared/js/periodic-reporting-report.js": "dc7e5b772b9b86a862da302608be5f9fea050173",
  "public/shared/js/periodic-reporting-statement.js": "3586cb82b00460d42ff30de3d5e26e6cc215c239",
  "public/shared/js/periodic-reporting-story.js": "100ed3bafec8deea746562d85d5c308584f7ca3f",
  "public/shared/js/periodic-reporting-view.js": "129a19231409329ab490c984481a44560cfb73c5",
  "public/shared/js/periodic-reporting-wip.js": "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391",
  "public/shared/js/periodic-reporting.js": "8ee2450bea7daf6074ad34c55282878424ee58cc",
  "public/shared/js/production-execution-queue.js": "736fd54ca9584d02de7d925792a9a59377a0ba8e",
  "public/shared/js/products.js": "afd3a7fab7ccd8468d4d999f7f13f07d4cfa6f4c",
  "public/shared/js/stock-checker.js": "4e5f741aa31d69b74a79a47c315b3a68aa54f945",
  "public/shared/manage-products.html": "67d3a6a4415ad8a10c1a381e091601849022a951",
  "public/shared/periodic-reporting/sasv-periodic-reporting.css": "b2190f83c33aa7200f87090629de24ffd6f3fe53",
  "public/shared/stock-checker.html": "377548e7f5b29d86e5a259d3d65f06ee1304f515",
  "scripts/fill-planner/browser.test.mjs": "f6d5a8834671f053710ce345bf62932e6a161fff",
  "scripts/fill-planner/harness.mjs": "5458a5a44fd8b3d35160d9028e033dbe823f5a71",
  "scripts/ind-canonical-641/.gitattributes": "b62063a78c128acd0201f01a594731fe554d9a89",
  "scripts/ind-canonical-641/deploy-atomic-641.sql": "4182c43b99b85b4882af80d84f81f21567f9c97c",
  "scripts/ind-canonical-641/failed-head-3288c769/migration.sql": "f588fc8f16973543dade9529a21c9358fa20f628",
  "scripts/ind-canonical-641/failed-head-3288c769/rollback.sql": "fff36cb2334924e4e3e2224384077941c19caeb3",
  "scripts/ind-canonical-641/ind-canonical-641-acceptance.sql": "8522f75ee3e7de0a9a217127a1f05c6711fffbc5",
  "scripts/ind-canonical-641/ind-canonical-641-api-setup.sql": "b2e7839d2f62873944f845a1d556ea92661dba3d",
  "scripts/ind-canonical-641/ind-canonical-641-api.py": "04f7717aa196caae82b618483c73cda24571a0b7",
  "scripts/ind-canonical-641/ind-canonical-641-concurrency.sql": "ac8d978ce5963cc3c18fe4aad71aa58ec30be5e9",
  "scripts/ind-canonical-641/ind-canonical-641-coupled-preimage.sql": "bdc20aa16871e06e6bd4b788fca4561d213ed1ee",
  "scripts/ind-canonical-641/ind-canonical-641-coupled-run.sh": "8e878ea6c75ed9d59a961afcdb73605d7dfb4623",
  "scripts/ind-canonical-641/ind-canonical-641-coupled.sql": "7de756f721d99fc56477012fc58171af758f2b44",
  "scripts/ind-canonical-641/ind-canonical-641-preacceptance.sql": "1ef679c5588559b152133b526fd2a40bf0a10cb3",
  "scripts/ind-canonical-641/ind-canonical-641-rollback-acceptance.sql": "331a0873d4a483abee5e0f8003e65d730608c49d",
  "scripts/ind-canonical-641/ind-canonical-641-rollback-prepare.sql": "82d61acdbc6e9bf7d579100519f11d84793286bf",
  "scripts/ind-canonical-641/ind-canonical-641-rollback.sql": "53598dfb7e47aa8070387ba07f308dbb6becff87",
  "scripts/ind-canonical-641/ind-canonical-641-run.sh": "2af4c57e3cd6056af5543ac8540f662201232b50",
  "scripts/ind-canonical-641/ind-final-641-acceptance.sql": "c3d83be497eac411d450317cdb7da375706c85e5",
  "scripts/ind-canonical-641/ind-final-641-api.py": "1742122a3df79e698019ad58605a55d695c70bcb",
  "scripts/ind-canonical-641/ind-final-641-deployed-ledger.txt": "a0d504512b322d7e5e9b4f06334c9606470c5b9b",
  "scripts/ind-canonical-641/ind-final-641-http-prep.sql": "127c45ec92fc50f72d54d8d5a268b77374c41334",
  "scripts/ind-canonical-641/ind-final-641-http-run.sh": "691894b80eaef3ccf7d6628dbcdc1b58aef7f08f",
  "scripts/ind-canonical-641/ind-final-641-http-setup.sql": "d8c26aa3fc66562162e0e3fdc0f0dc5f2d2766c5",
  "scripts/ind-canonical-641/ind-final-641-probe-run.sh": "dbab196dc6d47d2907234d590d7c49c14c06da7a",
  "scripts/ind-canonical-641/ind-final-641-probe-selftest.sh": "224d462e2df02222681ded6783309023c3fe3f84",
  "scripts/ind-canonical-641/ind-final-641-prod-probe.sql": "eb34b27fd3b5932537dcd58dea649e6308e4a6cd",
  "scripts/ind-canonical-641/ind-final-641-scale-check.py": "10475ba8144290b91aa8ca4b46d6bd515677a40a",
  "scripts/ind-canonical-641/ind-final-641-scale-reject.sh": "ae1e35df21b740c2582762463709b63d9d9796c1",
  "scripts/ind-canonical-641/ind-final-641-scale-run.sh": "629709667e4b4692b7da472d70c4e391a5b73646",
  "scripts/ind-canonical-641/ind-final-641-scale.sql": "890d4f80599cf97560795f254f08c2a5e5843ec1",
  "scripts/ind-canonical-641/ind-final-641-seed.sql": "1f563419346bb27153a202eab863d9b659f961b1",
  "scripts/ind-canonical-641/ind-final-correction-641-rollback.sql": "5e26cb017d22d3173579d05acaa26467dc96c678",
  "scripts/ind-canonical-641/ind-monthly-recurring-641-rollback.sql": "9d01797f1043e91e2aa91cca6308f5166f980aba",
  "scripts/ind-canonical-641/p4-apply-editor-build.py": "d030716a191c205a497d85d71ed9ad9b62c210a2",
  "scripts/ind-canonical-641/p4-supply-641-acceptance.sql": "808e5443b17529486209477e3887c36c7472b6bd",
  "scripts/ind-canonical-641/p4-supply-641-fixture.sql": "b3f530a5a75c3f4e6e31c7377c57bde6345384fd",
  "scripts/ind-canonical-641/p4-supply-641-rollback.sql": "40a3660535dcc43ca8e9dd5e8cedc6f69953fa89",
  "scripts/ind-canonical-641/p4-supply-641-run.sh": "d1c07fc26fd0f7e712beda77d7f4c908ae545021",
  "scripts/ind-canonical-641/p4-supply-641-scale.sql": "535051c584f411408cb2f1721b33f460cb6ef1cc",
  "scripts/ind-canonical-641/p4-supply-641-verify.sql": "2db7ec01fa4fe52651c8ca5ff442c49fa08fcd7a",
  "scripts/ind-canonical-641/p5-apply-editor-build.py": "92e3bfb39f8662d2e687c0f9e1daf98d700ad808",
  "scripts/ind-canonical-641/p5-refresh-641-acceptance.sql": "26337bb4744c9d362929ccb58852472b5f9be37a",
  "scripts/ind-canonical-641/p5-refresh-641-fixture.sql": "765c5172244187a5354c834a2da9128014a26eb4",
  "scripts/ind-canonical-641/p5-refresh-641-rollback.sql": "c7e9cde8bfc5d2827a06d6c18b9b84c525511894",
  "scripts/ind-canonical-641/p5-refresh-641-run.sh": "3d05c6d6df025aa218685925af21797ef67fedbc",
  "scripts/ind-canonical-641/p5p4-rehearsal-checks.sql": "746cff573917e861d4003272eab76403f2119a20",
  "scripts/ind-canonical-641/p5p4-rehearse.sql": "05aa180a1ea2c5c2cccaa751586696fb2e307328",
  "scripts/ind-canonical-641/pipeline-alias-fix-641-rollback.sql": "b1e0a4b896babf4cc6af9ae527d92b9ce5dc6967",
  "scripts/ind-canonical-641/preimage-fixture.sql": "bb1ab4e95063fa49af1ec890beda5c0e0b942583",
  "scripts/ind-canonical-641/production-functions-641.sql": "6844fd86eea7dc512a0d9f8d7001d7a5d2eaae1e",
  "scripts/ind-canonical-641/production-views-641.sql": "e32608968a5532986776e0801c78009812c57046",
  "scripts/ind-canonical-641/r3-compaction-641-acceptance.sql": "9afe7e55fca0af41efa90d9c84cf27243d3110f3",
  "scripts/ind-canonical-641/r3-compaction-641-rollback.sql": "a73304746493e408b02f76aa2d9082520247da42",
  "scripts/ind-canonical-641/r3-compaction-641-run.sh": "8728b15eda1faa2698fe95df0d148efdc804c64a",
  "scripts/ind-canonical-641/r3-deploy-verify.sql": "e1f7ba55dab885ecc0223cf39cbe30465a77b031",
  "scripts/ind-canonical-641/r3-p1-etl-observe.sql": "b5b62a9685e34f65b7534debe3cb2dcda7d8774e",
  "scripts/ind-canonical-641/r3-quantities-641-acceptance.sql": "c1294ca604bcb7c4b7d0514fc64d6b0b3ae3fc27",
  "scripts/ind-canonical-641/r3-quantities-641-rollback.sql": "369e735a960f49c8607d8b0db263d97249ea3c41",
  "scripts/ind-canonical-641/r3-quantities-641-run.sh": "414e3b368ed0ba73b5f02cd8d031b9f70e506926",
  "scripts/ind-canonical-641/r3-readiness-641-acceptance.sql": "2cc361fe4da75d0c82cad78fe81602bd6a25221e",
  "scripts/ind-canonical-641/r3-readiness-641-rollback.sql": "ad9cfe9613498db974ba4df9c975767708858a60",
  "scripts/ind-canonical-641/r3-readiness-641-run.sh": "2a1f7ffce66da5a3634f446967a9622f5bf827b0",
  "scripts/ind-canonical-641/r3-readiness-preimage.sql": "e336d97fbbfbd81eceb8b4cefa8de018d7e4e970",
  "scripts/ind-canonical-641/r3-rehearse.mjs": "5089e0caca573ed295b818163f65773dea93c508",
  "scripts/ind-canonical-641/r3-rollback-defs-cleanup.sql": "e1895fe07dabb01ccfd79aab2086f728b7367831",
  "scripts/ind-canonical-641/r3-verify-run.mjs": "82fcfb5f0f277a2d844144b94497adc648b8aac0",
  "scripts/ind-canonical-641/r3-verify-selftest.mjs": "fb54f8899d6cfb80e906334e22789f55ca374d9d",
  "scripts/ind-canonical-641/rollback-atomic-641.sql": "53c652378f5c99e34158df32083324eaf2b7fe14",
  "scripts/ind-canonical-641/verify-merge-sequence-641.sh": "92ef7f1f9d1a39cdce3be80f97f6297a7b36d07b",
  "scripts/lib/pec-protected-path-guard.mjs": "77e388e10a81474514608d320ee9185d964e3a92",
  "scripts/mis-c1/ei-stock-fixture.mjs": "e42485e24366e2dcbd7ea5a0751b63bbaceccafb",
  "scripts/mis-g7-reporting/debtor-kyc-overview.test.mjs": "74124dbb828caebd3dd9fc156c2a20e5bfa0be32",
  "scripts/mis-g7-reporting/executive-intelligence-live.test.mjs": "95ba9a2e6d373ebc896408402e5590e14eafa46a",
  "scripts/mis-g7-reporting/executive-intelligence-r5.test.mjs": "16f327c7ff676aa51ea631c0cf01c16cf4b41183",
  "scripts/mis-g7-reporting/executive-intelligence-r8-stock.test.mjs": "65bb2a979a867f1df9041aad8f2d2fdac54541d0",
  "scripts/periodic-reporting/client/client.test.mjs": "e90e3cf06211b1a57e3974e5ea74090f58ace51b",
  "scripts/periodic-reporting/client/ei-final-closure-traded-products.test.mjs": "710966d80dd5e611223f3bf5009dbe9b42695492",
  "scripts/periodic-reporting/client/final-c1-browser.test.mjs": "39c72f55514f58662362962b4136480a14c57907",
  "scripts/periodic-reporting/client/final-client-browser.test.mjs": "15829590987659872b4242eb5fc6ed987c8c16f5",
  "scripts/periodic-reporting/client/final-lifecycle.test.mjs": "0dffb430663ed1d1a2a215f3f3f6435caec2e7cc",
  "scripts/periodic-reporting/client/final-management.test.mjs": "13d95364d467ae5a46a4ccb0b0eb1644336256f0",
  "scripts/periodic-reporting/client/fixtures.mjs": "0db342649130e1401005f8bb227c4adae3590aa6",
  "scripts/periodic-reporting/client/harness.mjs": "a210811323e728f621a6ea4f56112bbfc3e7dd01",
  "scripts/periodic-reporting/client/ind-client-641-browser.test.mjs": "fa8f94b5d2ab4d8e4e2b176cd181672aca3dd6c1",
  "scripts/periodic-reporting/client/ind-client-641.test.mjs": "f0348d8254c88ef6ea908cce9f33693c272a9ac6",
  "scripts/periodic-reporting/client/ind-management-641-shots.mjs": "d147eb50c4d4563b41ab0bf7a282a3196b8dfa43",
  "scripts/periodic-reporting/client/ind-management-641.test.mjs": "e93209e8932027d3416bed2280312dc8b070eba5",
  "scripts/periodic-reporting/client/integration.test.mjs": "71b447dfc25bd6fb3ee481226e2881105130532e",
  "scripts/periodic-reporting/client/live-export-defects.test.mjs": "0b6042dd1d596be7b0074e3e73524e090f4f3068",
  "scripts/periodic-reporting/client/management-reconciliation.test.mjs": "025d251ef3c4ec78f2538781021229b75624cb1f",
  "scripts/periodic-reporting/client/mock-server.mjs": "31940e289065ad8ffbccd69fa3b89011327c290e",
  "scripts/periodic-reporting/client/november-benchmark.test.mjs": "dcec0d1b20e6110b5e21006796a28162720d7933",
  "scripts/periodic-reporting/client/partial-wip.test.mjs": "2d194cc98644e7a5482c67e803131f1277379662",
  "scripts/periodic-reporting/client/peq-pwa.test.mjs": "ab7f9c754f8aa9716096384deae8c8e14031be5e",
  "scripts/periodic-reporting/client/r3-refinements-browser.test.mjs": "2a6dd2de4caac336a7666ceaa81faca1f9699f64",
  "scripts/periodic-reporting/client/r3-refinements.test.mjs": "a2935649c821683eddb1b1fffff56dabce4012f3",
  "scripts/periodic-reporting/client/refinement.test.mjs": "9085c1adc2ec002f1285c51251f47814fa19b545",
  "scripts/periodic-reporting/ei-final-closure-641-acceptance-postrollback.sql": "d71a308507d2163c0d815fb15a1aca3a541ef417",
  "scripts/periodic-reporting/ei-final-closure-641-acceptance.sql": "0fe85d6c19751d9d0426f269171de0eb9def42ee",
  "scripts/periodic-reporting/ei-final-closure-641-api-setup.sql": "0ffef4254a37d45a96c06c8a8551d57d830d1fc7",
  "scripts/periodic-reporting/ei-final-closure-641-api.py": "15c008088dafd58cc5d068a839e38ab8389b5bab",
  "scripts/periodic-reporting/ei-final-closure-641-fixture-stockchecker.sql": "bd48c5780e844d55db431c6cc30f4a8e5335952b",
  "scripts/periodic-reporting/ei-final-closure-641-fixture.sql": "2330fbacef0b95abc46a11db52096144df6b513b",
  "scripts/periodic-reporting/ei-final-closure-641-origin-acceptance-pre.sql": "e47a9fe53d6fbb905b9b4d23a631a5f2c3312fc8",
  "scripts/periodic-reporting/ei-final-closure-641-origin-acceptance.sql": "699e475e9d843fe9855bfd64901b468bf14475a3",
  "scripts/periodic-reporting/ei-final-closure-641-origin-api.py": "ca9e28a7811bed424bbea709186f004dcfa3902e",
  "scripts/periodic-reporting/ei-final-closure-641-origin-data.sql": "6a4c94f652d3e32ceff3ba81b0d60214ee077aa5",
  "scripts/periodic-reporting/ei-final-closure-641-origin-fg-fixture.sql": "3dfb7ad15743df4ad70308d38bf2fc2d9823ec68",
  "scripts/periodic-reporting/ei-final-closure-641-origin-fixture.sql": "45158d3833e40e12edcfea4627af2896765ea53a",
  "scripts/periodic-reporting/ei-final-closure-641-origin-run.sh": "e5bf5b4019f804412e091f377596b4a0f1dbf548",
  "scripts/periodic-reporting/ei-final-closure-641-origin-split-rollback.sql": "ba279c93b6dafe39139497599d87086b8da29294",
  "scripts/periodic-reporting/ei-final-closure-641-readonly-probes.sql": "feb18f08b4f554eca9467446b5710a7c1b0f2c80",
  "scripts/periodic-reporting/ei-final-closure-641-rollback-prepare.sql": "a925efb6dfbac7dd564ff048ef8faa573594c3fd",
  "scripts/periodic-reporting/ei-final-closure-641-rollback.sql": "76f1c01357fd6822c1b500d8d9ff6bd3b2001f72",
  "scripts/periodic-reporting/ei-final-closure-641-run.sh": "12fa5dcd85e24ba9e4b1bcde44341da56e2de47e",
  "scripts/periodic-reporting/ei-final-closure-641-seed-acceptance.sql": "28c260830965b4968322c6af69740729c5176231",
  "scripts/periodic-reporting/ei-final-closure-641-seed-fixture-data.sql": "3727fcd61485d8fe8f0e276f6a6f28366c5a0f43",
  "scripts/periodic-reporting/ei-final-closure-641-seed-fixture-sales.sql": "df10e038858fce8ae774107657eb2e11fd227713",
  "scripts/periodic-reporting/ei-final-closure-641-seed.sql": "c98d47c248609f73b303b1d05c0eea7d1ffabbe0",
  "scripts/periodic-reporting/ei-final-closure-evidence-641-acceptance.sql": "713c9e000e43a70ccb9be50f8d5ea9afca90c1d5",
  "scripts/periodic-reporting/ei-final-closure-evidence-641-gate-parity.mjs": "d7e0721b6277581a88a93896cc502a5f2d5aab32",
  "scripts/periodic-reporting/ei-final-closure-evidence-641-rollback.sql": "f5dda6eb37bca582f13a72bff50c9951bf226d9f",
  "scripts/periodic-reporting/prepared/pec-s5-planner-preimage.sql": "7956e8e4d09410c868e10e4271e2c9a0c2fedd3e",
  "scripts/periodic-reporting/valuation-641b-acceptance.sql": "5cd9eb21de3faa01b960d9d2b11402b13fbc6f64",
  "scripts/product-sku-lifecycle-smoke.mjs": "bef4bf9dddde2f2da5cf6f0b2e743e7507e916ad"
});
export const IND_EI_INTEGRATION_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql": "f4e19a393d4e90ecf49975dad7bc8e98ccb83eef",
  "supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql": "a5abd467d655a09e839a7c27b476b920fbf46b97",
  "supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql": "3a893e40525792d33eda2d55d42de008e005147e",
  "supabase/migrations/20261223120000_ind_canonical_stock_consumption_641.sql": "8e08ed70ca31eb696d757303df7c59ec7dcb7633",
  "supabase/migrations/20261223183000_ind_monthly_recurring_acquisition_641.sql": "3b0e0eb11b043eb3ab8c30cd7240aa6ff98c5f75",
  "supabase/migrations/20261223190000_ind_monthly_recurring_current_fy_only_641.sql": "66e0e88e343b90db3c911bf073fedb5a553de3cb",
  "supabase/migrations/20261223193000_ind_fy_recovery_driver_641.sql": "09a6ab3106f906dde9a653899e376d672d4ff908",
  "supabase/migrations/20261224100000_ind_final_planning_correction_641.sql": "46851352272543cf45138b451c626dd9528b8f0c",
  "supabase/migrations/20261224150000_periodic_pipeline_gate_alias_fix_641.sql": "2f16bad482d21a47cf8bb00a76cc205fcd6e3de3",
  "supabase/migrations/20261225100000_material_readiness_content_aware_641.sql": "9a5a918275d54b9113cc6cd9a7e3494733993c7f",
  "supabase/migrations/20261225110000_material_requirement_quantities_641.sql": "f30c800e7c2faa868af548efc33d75ae2a118e13",
  "supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql": "42503bbdbbecbd483ae750045b9864b3bca13c20",
  "supabase/migrations/20261228100000_material_refresh_sequence_641.sql": "8df310282bd0c75ffacaf55d418f46e82209059c",
  "supabase/migrations/20261228110000_material_supply_position_641.sql": "420ed5712f0e58209ba54f7cfa4490c29b2a72b5"
});
export const IND_EI_INTEGRATION_CI_BLOBS = Object.freeze({
  ".github/workflows/periodic-reporting.yml": "b226e0436c46a154f7ab3fe27b8f0f3df1076f8a"
});
// IND_EI_INTEGRATION_PINS_END
// EI_RELIABILITY_PINS_BEGIN
// Periodic Reporting reliability correction (PR #726), owner-approved 29 Dec 2026 after independent review: exact committed blobs, this head branch only.
// No wildcard, no service worker or module registry; one migration, the owner-approved sales import evidence, by exact path and blob. Any later change to a listed file fails the guards until it is reviewed again.
export const EI_RELIABILITY_BRANCH = "claude/ei-periodic-reliability";
export const EI_RELIABILITY_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "dba6e34f0c5503105a20f7359268fd31a3079ae8",
  "public/shared/js/executive-mis-dashboard.js": "84f5260379d4cd62af3ffe95c4f2354f0f91970b",
  "public/shared/js/periodic-reporting-annex.js": "73bbfd94f5fb14aa3fa0ba66f5632729ad5356d2",
  "public/shared/js/periodic-reporting-api.js": "de4d6c14d50bcf7bb51e2e8b1e391a629eefbe82",
  "public/shared/js/periodic-reporting-brief.js": "5820b3dff793d1040a3024c2b024f09ca5d7333e",
  "public/shared/js/periodic-reporting-contract.js": "5fd5dcca79e61d09b93a8553b82a8017ca8d9666",
  "public/shared/js/periodic-reporting-detail.js": "c076597036bdaa968854505e032280212b442882",
  "public/shared/js/periodic-reporting-diagnostics.js": "0c0a5b6fea7721c550a6e633e1122d79433f682c",
  "public/shared/js/periodic-reporting-evidence.js": "983b289514750a911cf1f24f65ce742f938b7e9c",
  "public/shared/js/periodic-reporting-export.js": "63e6e99a9884332dddc73986aaed124c39e0515a",
  "public/shared/js/periodic-reporting-management.js": "98ee73c3edfe9c73463d009b4c6d3d64c5a64107",
  "public/shared/js/periodic-reporting-matrix.js": "036e178243f4431c3afe4d43c0fe542624461ab2",
  "public/shared/js/periodic-reporting-model.js": "3f8fa7cdc8fef103645835ae2d148d71e0f168a4",
  "public/shared/js/periodic-reporting-readiness.js": "e1c53f4152c16c64b76dbe99fd8b89f90e363e7d",
  "public/shared/js/periodic-reporting-report.js": "4e592da768f0a111d01f76130a0eacb10c2802f9",
  "public/shared/js/periodic-reporting-statement.js": "83c1d6fd4b48e4944cf85e26b86521fbc1744cb6",
  "public/shared/js/periodic-reporting-story.js": "6be6f4ab405a73821b8c4e6542d1b27b2fe2f97e",
  "public/shared/js/periodic-reporting-view.js": "1ae4d0f72cd867d4ae2306b6bac7e22827730375",
  "public/shared/js/periodic-reporting.js": "33deb18ea6b79a4d73486f72004d5d65641f7c8e",
  "public/shared/js/production-execution-queue.js": "50ff67bfa97457be0ff1c3db47a1f015945d8913",
  "public/shared/periodic-reporting/sasv-periodic-reporting.css": "f5800ce2ce8a17e550b5deb63a742cd6fbd5e8f2",
  "scripts/periodic-reporting/client/export-timing.mjs": "c6467c3a48c35e1c2c27b72eefffed07f7ca42cf",
  "scripts/periodic-reporting/client/final-lifecycle.test.mjs": "19a29c64a21742d5a351c1d1f9ce20b2c47b8ab0",
  "scripts/periodic-reporting/client/final-management.test.mjs": "606258a7671696cde776a287342cba5bede89a67",
  "scripts/periodic-reporting/client/harness.mjs": "1d4c0976f122a1cecacaefafe3cf5f4a7ab811cd",
  "scripts/periodic-reporting/client/ind-client-641.test.mjs": "3673f7ffc7930f732f86d097bc015e8a65d5a82c",
  "scripts/periodic-reporting/client/ind-management-641-shots.mjs": "d54597d9fa63c922ddd7559912421acee0203cb5",
  "scripts/periodic-reporting/client/integration.test.mjs": "04b290b47d0c0e6e2b28c81f38178543a803f3d6",
  "scripts/periodic-reporting/client/mock-server.mjs": "982b6f994355cfa5bcbc75b96137726fde588ce5",
  "scripts/periodic-reporting/client/peq-pwa.test.mjs": "c9cc0a430c730ee22297c6d7b6e276451bd008fb",
  "scripts/periodic-reporting/client/refinement.test.mjs": "42891b30cd16f0b08ac6aa39288b6bc967f1422f",
  "scripts/periodic-reporting/client/reliability-browser.test.mjs": "d61d4e80b532d32a94bdfb1e861a7a5a6e076494",
  "scripts/periodic-reporting/client/reliability.test.mjs": "9193cd8a42070c898499d41501943e84d111214d",
  "scripts/periodic-reporting/sales-import-evidence-acceptance.sql": "a3610781e785589e088928e9fa67d369da2a89e9",
  "scripts/periodic-reporting/sales-import-evidence-fixture.sql": "187dd1c42ec659baaf25e807a0e98df72745eb4a",
  "scripts/periodic-reporting/sales-import-evidence-preimage.sql": "7472771828ebd8adbc0c088faebb6abb213e0a25",
  "scripts/periodic-reporting/sales-import-evidence-rollback.sql": "bc1a9f233ada3548998c9da242503cf60b7dedea",
  "scripts/periodic-reporting/sales-import-evidence-run.sh": "c00f5b127dd058af1e8c578ec882c0377e8fd9c7"
});
export const EI_RELIABILITY_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261229150000_periodic_sales_import_evidence.sql": "1297147120a6b7f320274a8b035b76a13ab38d55"
});
// The two protected-path guard files, changed only to register that migration.
export const EI_RELIABILITY_GUARD_BLOBS = Object.freeze({
  "scripts/lib/pec-protected-path-guard.mjs": "ae10f0879348dbcf5563144ed428948ad2b14dda",
  "scripts/pec-protected-path-guard.test.mjs": "18fa614780d64c18ba03d3dcaf7ea0cb8e48eac3"
});
export const EI_RELIABILITY_CI_BLOBS = Object.freeze({
  ".github/workflows/periodic-reporting.yml": "2cf576d726cf98fd174f9e6237daa342d3a81169"
});
// EI_RELIABILITY_PINS_END
// EI_MANAGEMENT_PINS_BEGIN
// Periodic Reporting management refinement, 30 Dec 2026: exact committed blobs, this head branch only. A draft until the owner accepts it. The first migration is applied with the owner's
// approval; the second is for development and testing only and is not applied. No wildcard, no service worker or module registry. Any later change to a listed file fails the guards until it is reviewed again.
export const EI_MANAGEMENT_BRANCH = "claude/bold-albattani-jk5tnc";
export const EI_MANAGEMENT_BLOBS = Object.freeze({
  "public/shared/executive-mis-dashboard.html": "349b1d93e1fbd7f36ded5757c01875031b2733cc",
  "public/shared/js/executive-mis-dashboard.js": "8a90f13be0ce641c64e6d5ce60b519a1d50017f9",
  "public/shared/js/periodic-reporting-annex.js": "481586742295346041897bb4d1c8fe48b5879440",
  "public/shared/js/periodic-reporting-api.js": "ec3c5f48b590c027b5da56b98bcb055821a2a659",
  "public/shared/js/periodic-reporting-brief.js": "2ad7fd533bbc7b3a6a6d05eb8599d10787bcf053",
  "public/shared/js/periodic-reporting-charts.js": "52768762e02be748809419683f66a7148783b012",
  "public/shared/js/periodic-reporting-contract.js": "d2e98d29b018224df9ed5749113ed6e2f3bc6c82",
  "public/shared/js/periodic-reporting-detail.js": "ab843596fa5173fbe0bae0014f131caba10b219c",
  "public/shared/js/periodic-reporting-diagnostics.js": "e7450c6a5e78a581ad3a25b856427f2b595f925f",
  "public/shared/js/periodic-reporting-evidence.js": "f24b4e1162cd4f4a91fe94b6e41e9ccf54489da1",
  "public/shared/js/periodic-reporting-export.js": "80b41bc8c1975a18242ee4ae1707769d01bf6243",
  "public/shared/js/periodic-reporting-management.js": "4378809683658f09bfde7fc3b002849092ec237a",
  "public/shared/js/periodic-reporting-matrix.js": "b4ba3ce458bd011d01d6a7f4cf3ca9b9e6b7f58a",
  "public/shared/js/periodic-reporting-model.js": "6a7a0b4aa9d2f3a3a49f88380c9c944114e37f1c",
  "public/shared/js/periodic-reporting-readiness.js": "39de53b635340601a26eedcad72954ad527df9fc",
  "public/shared/js/periodic-reporting-report.js": "5ffc9f2931e7b13bf43f1c6dc117ae325bb3baa3",
  "public/shared/js/periodic-reporting-statement.js": "721ae364882fb604cfce9046583d87e0d71d49a7",
  "public/shared/js/periodic-reporting-story.js": "b05cabd3452fcd64a6fee9a76bc6d58527b040f5",
  "public/shared/js/periodic-reporting-view.js": "b1c74fd64b4fac6f473b82fc4e0cd2e3b68a81b1",
  "public/shared/js/periodic-reporting.js": "502329af6677e4c31ee5fcfd6de2f34e1e81777c",
  "public/shared/js/production-execution-queue.js": "021f770c985b06d03ee6787df4b2e9209b4ced84",
  "public/shared/periodic-reporting/sasv-periodic-reporting.css": "c4e4d6fd23de7a8c0e79146297172345bc0d4573",
  "scripts/periodic-reporting/client/client.test.mjs": "0af5042fd38755a8564590c68a03f1bc5424b191",
  "scripts/periodic-reporting/client/ei-final-closure-traded-products.test.mjs": "ab64922643b4a8e71e732fd7e959e6ec6427b898",
  "scripts/periodic-reporting/client/final-c1-browser.test.mjs": "cf0d783f5139c5565f160c1edffbf47aac709074",
  "scripts/periodic-reporting/client/final-client-browser.test.mjs": "a588e1a60ba907f94f73ea5070dde1918f868252",
  "scripts/periodic-reporting/client/final-management.test.mjs": "3708294c7bfa0008c53d2e04e53cdc77d2f7fba1",
  "scripts/periodic-reporting/client/fixtures.mjs": "7ef9378d90e42774ef4bec6fb101e560af48c83f",
  "scripts/periodic-reporting/client/harness.mjs": "066c8b67cf774b0c6581690148bb4cc12117a34f",
  "scripts/periodic-reporting/client/ind-client-641-browser.test.mjs": "7f1e3d4eb7e9c2f30277cbb03ad72b68606bb1b3",
  "scripts/periodic-reporting/client/ind-client-641.test.mjs": "38fe3334b27e6bf0b71a6c4237e61a5ce5d03551",
  "scripts/periodic-reporting/client/ind-management-641-shots.mjs": "159d09203d31b28177cd93cf0afcc141c9056feb",
  "scripts/periodic-reporting/client/ind-management-641.test.mjs": "61368f6662dfb426bc806f51fee98913958bd115",
  "scripts/periodic-reporting/client/integration.test.mjs": "7db0da9bde8830738dcc73771b281f7f4622e76a",
  "scripts/periodic-reporting/client/management-indicators.test.mjs": "c24bf8dfa86362af87121eb22a2b750b36c0702d",
  "scripts/periodic-reporting/client/management-reconciliation.test.mjs": "4f290e1fbf22804da8f3a76b34c945c3cd117870",
  "scripts/periodic-reporting/client/mock-server.mjs": "d310752734fe5448ca5b3e3cc34a390bbacd5a2e",
  "scripts/periodic-reporting/client/peq-pwa.test.mjs": "5781a4571c01cc4f17371e2be7b283d506ed78a4",
  "scripts/periodic-reporting/client/r3-refinements.test.mjs": "b92b259e9e1a3ef00a0c75b6e7c74214b6cc13e1",
  "scripts/periodic-reporting/client/refinement.test.mjs": "d6e11dfc4293be8f48122cd1287dd9904e085a36",
  "scripts/periodic-reporting/client/reliability-browser.test.mjs": "2c713c13f259e8fd52d49e5f1f1e779f58a39e77",
  "scripts/periodic-reporting/client/reliability.test.mjs": "96dd8596769f5ec9dc4dcdd8903be12578d588f8",
  "scripts/periodic-reporting/fg-priority-acceptance.sql": "7640e14c88bac02d2f11545cd4e3abb5cc6f55ea",
  "scripts/periodic-reporting/fg-priority-fixture.sql": "e10073da88f02b2e1646ddeb5d88d70c878a1a5d",
  "scripts/periodic-reporting/fg-priority-rollback.sql": "80058237f4235454a23c0cf89d102ee2170ef47e",
  "scripts/periodic-reporting/management-indicators-acceptance.sql": "2905d69de9426dae545662a53d30398e1d89c6fc",
  "scripts/periodic-reporting/management-indicators-fixture.sql": "9463ff12ec6901f79fce365060a5bd725b6c55ce",
  "scripts/periodic-reporting/management-indicators-rollback.sql": "ece6b2a09fa5102c7be023706812e66e829e1d73",
  "scripts/periodic-reporting/management-indicators-run.sh": "64a98951804bbac2ff74d38852f4fbf902f81d71",
  "scripts/periodic-reporting/management-indicators-sales-cost.mjs": "1c80755d20a9931fd669cca9fa641a43b301f142"
});
export const EI_MANAGEMENT_SERVER_BLOBS = Object.freeze({
  "supabase/migrations/20261231090000_periodic_management_indicators.sql": "eef0531fdf8f98be22a5781ea56694ba43931ee7",
  "supabase/migrations/20261231100000_periodic_fg_priority_skus.sql": "f070fe7aa8f19d5bd41791ea1e89fa9bbfb86c56"
});
// The two protected-path guard files, changed only to register those migrations.
export const EI_MANAGEMENT_GUARD_BLOBS = Object.freeze({
  "scripts/lib/pec-protected-path-guard.mjs": "bb39940dff6d3b730b441ed83f247b12eb742d1c",
  "scripts/pec-protected-path-guard.test.mjs": "82750e0d8fe152ce88646810e4fd14763a50b175"
});
export const EI_MANAGEMENT_CI_BLOBS = Object.freeze({
  ".github/workflows/periodic-reporting.yml": "d7d04e339f35fd2e04df3f0bbf5a96594d16221e"
});
// EI_MANAGEMENT_PINS_END
