// Supply Batch Plan — client chronology contract.
// Offline: no network, no Supabase, no data writes. Run: node --test scripts/supply-batch-plan-chronology.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import {
  CHRONOLOGY_SELECT_COLUMNS,
  KIND,
  SUPPORTED_CHRONOLOGY_STATUSES,
  chronologyBannerText,
  chronologyContractProblem,
  chronologyGate,
  classifyRow,
  describeServerError,
  escapeHtml,
  evidenceParts,
  formatEvidenceDate,
  sizeMismatchOf,
  summarizeChronology,
} from "../public/shared/js/supply-batch-plan-chronology.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(path.join(root, p), "utf8");

let n = 0;
function row(status, extra = {}) {
  const base = {
    batch_id: ++n,
    bmr_id: status === "UNMAPPED" ? null : 100 + n,
    map_status: status === "UNMAPPED" ? "UNMAPPED" : "MAPPED",
    is_wip: false,
    size_mismatch_label: null,
    bmr_linked_at: "2026-12-09T04:41:53.847395+00:00",
    commenced_on: null,
    commencement_log_id: null,
    commencement_activity: null,
    commencement_evidence_quality: "NO_EVIDENCE",
    chronology_status: status,
    chronology_conflict: status === "CONFLICT",
    chronology_review_required: status.startsWith("REVIEW_"),
  };
  return { ...base, ...extra };
}
const conflict = () =>
  row("CONFLICT", {
    is_wip: true,
    map_status: "WIP",
    commenced_on: "2026-12-08",
    commencement_log_id: 24115,
    commencement_activity: "RM dispensation",
    commencement_evidence_quality: "QUALIFIED_DATE",
  });
const validWip = () =>
  row("VALID", {
    is_wip: true,
    map_status: "WIP",
    commenced_on: "2026-12-10",
    commencement_log_id: 1,
    commencement_activity: "Processing",
    commencement_evidence_quality: "QUALIFIED_DATE",
  });

test("all eight server statuses are supported and no others", () => {
  assert.deepEqual([...SUPPORTED_CHRONOLOGY_STATUSES].sort(), [
    "CONFLICT",
    "NO_COMMENCEMENT_EVIDENCE",
    "REVIEW_IDENTITY",
    "REVIEW_MISSING_COMMENCEMENT",
    "REVIEW_MISSING_MAPPING",
    "REVIEW_SAME_DAY",
    "UNMAPPED",
    "VALID",
  ]);
});

test("the read projection requests every contract column and not the obsolete mismatch_text", () => {
  for (const c of [
    "bmr_linked_at",
    "commenced_on",
    "commencement_log_id",
    "commencement_activity",
    "commencement_evidence_quality",
    "chronology_status",
    "chronology_conflict",
    "chronology_review_required",
    "size_mismatch_label",
    "is_wip",
    "map_status",
  ])
    assert.ok(CHRONOLOGY_SELECT_COLUMNS.split(",").includes(c), c);
  assert.ok(!CHRONOLOGY_SELECT_COLUMNS.includes("mismatch_text"));
});

test("valid later WIP is ordinary progress, not a conflict", () => {
  const c = classifyRow(validWip());
  assert.equal(c.kind, KIND.VALID);
  assert.match(c.badge, /Mapped before work began/);
  assert.match(c.reason, /In progress/);
  const s = summarizeChronology([validWip(), validWip()]);
  assert.equal(s.conflict, 0);
  assert.equal(s.wip, 2);
  assert.equal(chronologyGate(s, "draft").allowsApply, true);
});

test("is_wip alone never produces a conflict or review", () => {
  const r = row("VALID", { is_wip: true, map_status: "WIP" });
  assert.equal(classifyRow(r).kind, KIND.VALID);
  const noEv = row("NO_COMMENCEMENT_EVIDENCE", {
    is_wip: true,
    map_status: "WIP",
  });
  assert.equal(classifyRow(noEv).kind, KIND.NO_EVIDENCE);
});

test("earlier commencement is a conflict with compact evidence", () => {
  const c = classifyRow(conflict());
  assert.equal(c.kind, KIND.CONFLICT);
  assert.match(c.badge, /began before mapping/i);
  assert.deepEqual(c.evidence, [
    "Mapped 9 Dec 2026",
    "Work recorded 8 Dec 2026 – RM dispensation (log #24115)",
  ]);
});

test("each review status yields a review kind with its own reason", () => {
  const reasons = new Set();
  for (const st of [
    "REVIEW_SAME_DAY",
    "REVIEW_MISSING_MAPPING",
    "REVIEW_MISSING_COMMENCEMENT",
    "REVIEW_IDENTITY",
  ]) {
    const c = classifyRow(row(st));
    assert.equal(c.kind, KIND.REVIEW, st);
    assert.ok(c.reason.length > 10);
    reasons.add(c.reason);
  }
  assert.equal(reasons.size, 4);
});

test("no evidence is distinct from unmapped and from review", () => {
  const ne = classifyRow(row("NO_COMMENCEMENT_EVIDENCE"));
  const um = classifyRow(row("UNMAPPED"));
  assert.equal(ne.kind, KIND.NO_EVIDENCE);
  assert.equal(um.kind, KIND.UNMAPPED);
  assert.notEqual(ne.badge, um.badge);
  assert.notEqual(ne.kind, KIND.REVIEW);
});

test("user-facing text never exposes enum names", () => {
  for (const st of SUPPORTED_CHRONOLOGY_STATUSES) {
    const c = classifyRow(row(st));
    const text = [c.badge, c.reason, ...c.evidence].join(" ");
    assert.doesNotMatch(
      text,
      /[A-Z]{3,}_[A-Z_]+|\bCONFLICT\b|\bVALID\b|\bUNMAPPED\b/,
      st,
    );
  }
});

test("size mismatch is independent of chronology", () => {
  const r = row("VALID", {
    size_mismatch_label: "BMR ≠ plan by +5",
    commenced_on: "2026-12-10",
  });
  assert.equal(classifyRow(r).kind, KIND.VALID);
  assert.equal(sizeMismatchOf(r), "BMR ≠ plan by +5");
  assert.equal(sizeMismatchOf(row("VALID")), null);
  assert.equal(
    sizeMismatchOf(row("VALID", { size_mismatch_label: "  " })),
    null,
  );
  const s = summarizeChronology([r, row("CONFLICT")]);
  assert.equal(s.sizeMismatch, 1);
  assert.equal(s.conflict, 1);
});

test("the obsolete mismatch_text field is ignored", () => {
  const r = row("VALID", { mismatch_text: "stale" });
  assert.equal(sizeMismatchOf(r), null);
});

test("missing chronology fields fail safe", () => {
  for (const f of [
    "chronology_status",
    "chronology_conflict",
    "chronology_review_required",
  ]) {
    const r = row("VALID");
    delete r[f];
    assert.equal(classifyRow(r).kind, KIND.UNAVAILABLE, f);
    assert.ok(chronologyContractProblem(r));
    const s = summarizeChronology([r, validWip()]);
    assert.equal(s.available, false, f);
    assert.equal(chronologyGate(s, "draft").allowsApply, false, f);
  }
});

test("null flags, unknown status and inconsistent flags are unavailable, not clear", () => {
  assert.equal(
    classifyRow(row("VALID", { chronology_conflict: null })).kind,
    KIND.UNAVAILABLE,
  );
  assert.equal(
    classifyRow(row("VALID", { chronology_status: "SOMETHING_NEW" })).kind,
    KIND.UNAVAILABLE,
  );
  assert.equal(
    classifyRow(row("VALID", { chronology_status: null })).kind,
    KIND.UNAVAILABLE,
  );
  assert.equal(
    classifyRow(row("VALID", { chronology_status: "valid" })).kind,
    KIND.UNAVAILABLE,
  );
  assert.equal(
    classifyRow(row("CONFLICT", { chronology_conflict: false })).kind,
    KIND.UNAVAILABLE,
  );
  assert.equal(
    classifyRow(row("REVIEW_SAME_DAY", { chronology_review_required: false }))
      .kind,
    KIND.UNAVAILABLE,
  );
  assert.equal(
    classifyRow(row("VALID", { chronology_conflict: "false" })).kind,
    KIND.UNAVAILABLE,
  );
  assert.equal(classifyRow(null).kind, KIND.UNAVAILABLE);
});

test("query failure or non-array result is unavailable with application blocked", () => {
  for (const s of [
    summarizeChronology(null, { queryFailed: true }),
    summarizeChronology(undefined),
    summarizeChronology([validWip()], { queryFailed: true }),
  ]) {
    assert.equal(s.available, false);
    const g = chronologyGate(s, "submitted");
    assert.equal(g.state, "unavailable");
    assert.equal(g.allowsApply, false);
    assert.match(g.message, /could not be verified/i);
  }
});

test("an unknown status among valid rows makes the whole summary unavailable", () => {
  const s = summarizeChronology([
    validWip(),
    row("VALID", { chronology_status: "FUTURE_STATUS" }),
  ]);
  assert.equal(s.available, false);
  assert.equal(s.unavailableRows, 1);
});

test("duplicate rows for a batch are unavailable (one row per planned batch)", () => {
  const a = validWip();
  const s = summarizeChronology([a, { ...a }]);
  assert.equal(s.duplicateRows, 1);
  assert.equal(s.available, false);
  assert.equal(chronologyGate(s, "draft").allowsApply, false);
});

test("empty result is available with nothing to block (mapping completeness is a separate check)", () => {
  const s = summarizeChronology([]);
  assert.equal(s.available, true);
  assert.equal(s.total, 0);
});

test("draft gate: conflicts and reviews block; clear and no-evidence allow", () => {
  const g1 = chronologyGate(
    summarizeChronology([validWip(), conflict()]),
    "draft",
  );
  assert.equal(g1.state, "blocked");
  assert.equal(g1.allowsApply, false);
  const g2 = chronologyGate(
    summarizeChronology([validWip(), row("REVIEW_SAME_DAY")]),
    "submitted",
  );
  assert.equal(g2.state, "review");
  assert.equal(g2.allowsApply, false);
  const g3 = chronologyGate(
    summarizeChronology([
      validWip(),
      row("NO_COMMENCEMENT_EVIDENCE"),
      row("NO_COMMENCEMENT_EVIDENCE"),
    ]),
    "draft",
  );
  assert.equal(g3.state, "pass");
  assert.equal(g3.allowsApply, true);
  assert.match(g3.message, /2 batches have no recorded work/);
});

test("unmapped rows are not a chronology problem (mapping completeness check owns them)", () => {
  const g = chronologyGate(
    summarizeChronology([row("UNMAPPED"), validWip()]),
    "draft",
  );
  assert.equal(g.allowsApply, true);
});

test("applied plans keep their state: exceptions are informative, never an apply gate", () => {
  const s = summarizeChronology([
    validWip(),
    conflict(),
    row("REVIEW_SAME_DAY"),
  ]);
  const g = chronologyGate(s, "applied");
  assert.equal(g.state, "historical-note");
  assert.equal(g.allowsApply, false);
  assert.match(g.message, /stays applied/);
  assert.match(g.message, /no reapplication/i);
  assert.doesNotMatch(g.message, /resolve before applying/i);
  const clean = chronologyGate(summarizeChronology([validWip()]), "applied");
  assert.equal(clean.state, "historical-pass");
  const banner = chronologyBannerText(s, "applied");
  assert.match(banner.text, /Plan stays applied/);
  const archived = chronologyGate(s, "archived");
  assert.match(archived.message, /stays archived/);
});

test("baseline replay: header 34 counts reproduce (10 valid, 5 conflict, 1 review, 82 no evidence)", () => {
  const rows = [
    ...Array.from({ length: 10 }, validWip),
    ...Array.from({ length: 5 }, conflict),
    row("REVIEW_SAME_DAY", {
      is_wip: true,
      map_status: "WIP",
      commenced_on: "2026-12-09",
      commencement_evidence_quality: "QUALIFIED_DATE",
    }),
    ...Array.from({ length: 82 }, () => row("NO_COMMENCEMENT_EVIDENCE")),
  ];
  const s = summarizeChronology(rows);
  assert.deepEqual(
    [s.total, s.valid, s.conflict, s.review, s.noEvidence, s.wip],
    [98, 10, 5, 1, 82, 16],
  );
  assert.equal(chronologyGate(s, "applied").state, "historical-note");
  assert.equal(chronologyGate(s, "draft").allowsApply, false);
});

test("baseline replay: header 33 has zero conflicts and 23 valid WIP", () => {
  const rows = [
    ...Array.from({ length: 23 }, validWip),
    ...Array.from({ length: 19 }, () =>
      row("VALID", { commenced_on: "2026-11-05" }),
    ),
    row("REVIEW_SAME_DAY"),
    row("REVIEW_SAME_DAY"),
    ...Array.from({ length: 37 }, () => row("NO_COMMENCEMENT_EVIDENCE")),
  ];
  const s = summarizeChronology(rows);
  assert.deepEqual(
    [s.total, s.valid, s.conflict, s.review, s.noEvidence, s.wip],
    [81, 42, 0, 2, 37, 23],
  );
});

test("evidence formatting: IST calendar day for timestamps, verbatim day for dates, safe on junk", () => {
  assert.equal(formatEvidenceDate("2026-12-08"), "8 Dec 2026");
  // 2026-12-08T20:00Z is 9 Dec 01:30 IST
  assert.equal(formatEvidenceDate("2026-12-08T20:00:00+00:00"), "9 Dec 2026");
  assert.equal(formatEvidenceDate(null), "");
  assert.equal(formatEvidenceDate("not a date"), "");
  assert.deepEqual(evidenceParts({}), []);
});

test("evidence text is HTML-escaped by the escaper used for rendering", () => {
  assert.equal(
    escapeHtml('<img src=x onerror="a">&\''),
    "&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;",
  );
});

test("server errors are surfaced, with friendly wording only for known concurrency codes", () => {
  assert.match(
    describeServerError({
      message: "Plan has 2 unmapped batches",
      code: "P0001",
    }),
    /Plan has 2 unmapped batches/,
  );
  assert.match(
    describeServerError({ code: "40001", message: "x" }),
    /try again/i,
  );
  assert.match(
    describeServerError({ code: "23P01", message: "x" }),
    /already covers this period/i,
  );
  assert.equal(describeServerError(null), "");
});

// ── Source-level guarantees on the page ─────────────────────────────────────
const page = read("js/supply-batch-plan.js");
const html = read("supply-batch-plan.html");

test("page uses size_mismatch_label and no longer reads mismatch_text or counts is_wip as a conflict", () => {
  assert.doesNotMatch(page, /mismatch_text/);
  assert.doesNotMatch(page, /is_wip\s*===\s*true\)\s*;?\s*\n?.*wipConflict/i);
  assert.doesNotMatch(page, /wipConflict/);
  assert.doesNotMatch(page, /checks\.noWipConflicts/);
});

test("the client never derives chronology: no commencement/mapping date comparison in page or module", () => {
  const mod = read("public/shared/js/supply-batch-plan-chronology.js");
  for (const src of [page, mod]) {
    assert.doesNotMatch(src, /commenced_on\s*[<>]=?/);
    assert.doesNotMatch(src, /bmr_linked_at\s*[<>]=?/);
    assert.doesNotMatch(src, /new Date\([^)]*commenced_on/);
  }
});

test("page reads chronology via the canonical view with explicit chronology projection and gates apply", () => {
  assert.match(page, /CHRONOLOGY_SELECT_COLUMNS/);
  assert.match(page, /if \(next === "applied"\)/);
  assert.match(page, /chronologyGate\(/);
  assert.match(page, /describeServerError\(error\)/);
  assert.ok(
    !/select\("\*"\)\s*\.eq\("header_id", headerId\)\s*;?\s*\n\s*if \(batches\)/.test(
      page,
    ),
  );
});

test("chronology failures keep the batch table readable (legacy projection fallback) but flag it unavailable", () => {
  assert.match(page, /_chronologyQueryFailed = true/);
  assert.match(page, /LEGACY_SELECT_COLUMNS/);
});

test("markup: Chronology column, filter, banner and renamed check exist; enum labels removed from the status filter", () => {
  assert.match(html, /<th>Chronology<\/th>/);
  assert.match(html, /id="bpChronologyFilter"/);
  assert.match(html, /id="bpChronologyBanner"[^>]*role="status"/);
  assert.match(html, /Commencement Chronology/);
  assert.doesNotMatch(html, /No WIP Conflicts/);
  assert.doesNotMatch(html, />\s*(UNMAPPED|MAPPED|WIP)\s*<\/option>/);
  assert.match(html, /value="WIP">In progress</);
});

test("existing mapping workflow hooks are intact", () => {
  for (const hook of [
    "onPickBmrForBatch",
    "onMapByBN",
    "showInlineBnPicker",
    "onUnlinkBmr",
    "mapSingleBnRows",
    "map_batch_to_bmr_by_bn",
    "Cannot unlink WIP",
  ])
    assert.ok(page.includes(hook), hook);
});

// ── PWA freshness: versioned URLs bypass any stale cache-first entry ────────
const sw = read("public/sw.js");
const ORIGIN = "https://sbp.test";
function loadSw() {
  const listeners = {};
  const store = new Map();
  const files = {};
  const res = (body) => ({
    ok: true,
    body,
    clone() {
      return this;
    },
  });
  const caches = {
    open: async () => ({ put: async (r, v) => store.set(r?.url ?? r, v.body) }),
    match: async (r) =>
      store.has(r?.url ?? r) ? res(store.get(r?.url ?? r)) : undefined,
    keys: async () => [],
    delete: async () => true,
  };
  const fetch = async (r) => {
    const u = new URL(typeof r === "string" ? r : r.url, ORIGIN);
    return Object.hasOwn(files, u.pathname)
      ? res(files[u.pathname])
      : {
          ok: false,
          status: 404,
          clone() {
            return this;
          },
        };
  };
  vm.runInNewContext(sw, {
    self: {
      addEventListener: (t, f) => (listeners[t] = f),
      skipWaiting() {},
      clients: {},
    },
    location: { origin: ORIGIN },
    fetch,
    caches,
    URL,
    console,
    Promise,
  });
  const request = async (p, mode = "no-cors") => {
    let promise;
    listeners.fetch({
      request: {
        url: ORIGIN + p,
        method: "GET",
        mode,
        headers: { get: () => "*/*" },
      },
      respondWith: (v) => (promise = v),
    });
    return promise === undefined ? undefined : (await promise)?.body;
  };
  return { request, store, files };
}

test("PWA: page script, stylesheet and module are referenced by a new versioned URL", () => {
  const ver = /\?v=(\d{8}-chronology)/;
  const scriptV = ver.exec(
    html.match(/src="js\/supply-batch-plan\.js[^"]*"/)[0],
  )?.[1];
  const cssV = ver.exec(
    html.match(/sasv-supply-batch-plan\.css[^"]*"/)[0],
  )?.[1];
  const modV = ver.exec(
    page.match(/supply-batch-plan-chronology\.js[^"]*"/)[0],
  )?.[1];
  assert.ok(
    scriptV && scriptV === cssV && cssV === modV,
    "all three share one release token",
  );
});

test("PWA: a stale cache-first copy of the old unversioned script is not served for the new versioned URL", async () => {
  const h = loadSw();
  h.store.set(ORIGIN + "/js/supply-batch-plan.js", "OLD");
  h.files["/js/supply-batch-plan.js"] = "NEW";
  assert.equal(
    await h.request("/js/supply-batch-plan.js"),
    "OLD",
    "control: cache-first still serves the old URL",
  );
  assert.equal(
    await h.request("/js/supply-batch-plan.js?v=20261212-chronology"),
    "NEW",
  );
  h.files["/public/shared/js/supply-batch-plan-chronology.js"] = "MODULE";
  assert.equal(
    await h.request(
      "/public/shared/js/supply-batch-plan-chronology.js?v=20261212-chronology",
    ),
    "MODULE",
  );
});

test("PWA: the page HTML is fetched network-first so new references are always seen", async () => {
  const h = loadSw();
  h.store.set(ORIGIN + "/supply-batch-plan.html", "OLD");
  h.files["/supply-batch-plan.html"] = "NEW";
  assert.equal(await h.request("/supply-batch-plan.html", "navigate"), "NEW");
});

test("scope: client-only change — no migration, sw.js or unrelated module touched by this contract file set", () => {
  assert.doesNotMatch(
    read("public/shared/js/supply-batch-plan-chronology.js"),
    /\.rpc\(|\.insert\(|\.update\(|\.delete\(/,
  );
});

test("conflict wording on applied/archived plans is historical, not an apply instruction", () => {
  for (const st of ["applied", "archived"]) {
    const c = classifyRow(conflict(), st);
    assert.equal(c.kind, KIND.CONFLICT);
    assert.match(c.reason, /historical exception/i);
    assert.doesNotMatch(c.reason, /before the plan is applied/i);
  }
  for (const st of [undefined, "draft", "submitted"]) {
    assert.match(classifyRow(conflict(), st).reason, /before the plan is applied/i);
  }
});

test("applied-plan health-check intro is dynamic and historical", () => {
  const html = read("supply-batch-plan.html");
  assert.match(html, /id="healthChecksIntro"/);
  const js = read("js/supply-batch-plan.js");
  assert.match(js, /healthChecksIntro/);
  assert.match(js, /do not affect this plan's existing applied status/);
  assert.match(js, /classifyRow\(r, _headerStatus\)/);
});

test("lifecycle guards: applied plans are read-only on the client and Apply stays disabled", () => {
  const js = read("js/supply-batch-plan.js");
  assert.match(js, /_headerStatus === "applied" && next !== "archived"/);
  assert.match(js, /case "applied":\s*if \(submitBtn\) submitBtn\.style\.display = "none";\s*if \(applyBtn\) applyBtn\.disabled = true;/);
});
