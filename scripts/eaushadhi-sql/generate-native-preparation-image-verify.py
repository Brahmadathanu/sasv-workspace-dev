#!/usr/bin/env python3
"""Generate the read-only production image verification SELECT from the committed image manifest.
usage: generate-native-preparation-image-verify.py <pre|post> <image_manifest.tsv> <out.sql>
The output is ONE SELECT statement (safe against production; no write, no function call beyond catalog readers).
It embeds md5(kind|object) -> fingerprint pairs of the reviewed image and compares them with the live catalog:
  expected  number of reviewed objects
  missing   reviewed objects absent live
  differs   reviewed objects whose live fingerprint differs
  extra     live objects in scope that are not in the reviewed image
  detail    object names of every missing/differs/extra entry (empty when the image matches exactly)
Fingerprints are comparable between servers of the same PostgreSQL major version; production is 17.4 (the CI PG17 run produced the manifest values checked here).
"""
import hashlib, os, sys
mode, manifest, out = sys.argv[1:4]
assert mode in ("pre", "post")
want = {}
for l in open(manifest, encoding="utf-8"):
    l = l.rstrip("\r\n")
    if not l.startswith(mode.upper() + "\t"):
        continue
    line = l.split("\t", 1)[1]
    kind, rest = line.split("|", 1)
    obj, fp = rest.rsplit("|", 1)
    want[(kind, obj)] = fp
here = os.path.dirname(os.path.abspath(__file__))
body = open(os.path.join(here, "native-preparation-image-fingerprint.sql"), encoding="utf-8").read()
body = "\n".join(l for l in body.splitlines() if not l.startswith("--"))
inner = body[body.index("from (") + len("from ("): body.rindex(") x")]
vals = ",".join("('%s','%s')" % (hashlib.md5((k + "|" + o).encode()).hexdigest(), f) for (k, o), f in sorted(want.items()))
sql = f"""-- READ-ONLY (single SELECT) production {mode}-image verification for the e-Aushadhi native preparation cutover. Generated; do not edit.
-- Source: docs/eaushadhi/native-preparation-rollback/image_manifest.tsv ({mode.upper()} lines). Run only against the intended project; it changes nothing.
with live as (
  select kind, obj, fp, md5(kind || '|' || obj) as k from (
{inner}
  ) y
), exp(k, fp) as (values {vals})
select (select count(*) from exp) as expected,
       (select count(*) from exp e where not exists (select 1 from live l where l.k = e.k)) as missing,
       (select count(*) from exp e join live l on l.k = e.k where l.fp <> e.fp) as differs,
       (select count(*) from live l where not exists (select 1 from exp e where e.k = l.k)) as extra,
       (select count(*) from live) as live_objects,
       coalesce((select string_agg(case when l.k is null then 'MISSING ' || e.k else 'DIFFERS ' || l.kind || ' ' || l.obj end, E'\\n')
                   from exp e left join live l on l.k = e.k where l.k is null or l.fp <> e.fp), '') ||
       coalesce((select string_agg('EXTRA ' || l.kind || ' ' || l.obj, E'\\n') from live l where not exists (select 1 from exp e where e.k = l.k)), '') as detail;
"""
open(out, "w", encoding="utf-8", newline="\n").write(sql)
print(f"{mode}: {len(want)} reviewed objects, {len(sql)} bytes")
