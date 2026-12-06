# scripts/census_vreg.py  -- READ-ONLY census of retained Voucher Register XML files.
# Usage (on the Tally PC, never modifies anything):
#   python -I -m scripts.census_vreg <out.json> <file1.xml> [file2.xml ...]
# File names must be voucher_register_YYYY-MM-DD.xml. Output is AGGREGATE only
# (voucher type x entry mode x direction), no raw vouchers, no credentials.
import json, re, sys
from pathlib import Path
from .inv_movement_parse import parse_movement_lines, aggregate_census

def main(argv):
    out = Path(argv[1]); files = [Path(a) for a in argv[2:]]
    total = {}; per_file = []
    for f in files:
        m = re.search(r"(\d{4}-\d{2}-\d{2})", f.name)
        if not m:
            raise SystemExit(f"cannot derive date from {f.name}")
        lines, st = parse_movement_lines(f.read_bytes(), m.group(1))
        per_file.append({"file": f.name, **{k: v for k, v in st.items() if k != "source_hash"}})
        for k, v in aggregate_census(lines).items():
            t = total.setdefault(k, {"vouchers": 0, "lines": 0, "items": set(), "uoms": set(), "godowns": set(), "flags": set(), "dest_lines": 0, "days": 0})
            t["vouchers"] += v["vouchers"]; t["lines"] += v["lines"]; t["dest_lines"] += v["dest_lines"]; t["days"] += 1
            for key in ("items", "uoms", "godowns", "flags"):
                t[key].update(v[key])
    rows = [{"voucher_type": k[0], "entry_mode": k[1], "direction": k[2],
             **{kk: (sorted(vv) if isinstance(vv, set) else vv) for kk, vv in v.items()}} for k, v in sorted(total.items(), key=lambda x: str(x[0]))]
    out.write_text(json.dumps({"files": per_file, "census": rows}, indent=1))
    print(f"wrote {out}: {len(rows)} census rows over {len(files)} files")

if __name__ == "__main__":
    main(sys.argv)
