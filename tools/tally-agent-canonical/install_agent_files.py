#!/usr/bin/env python3
"""Installer / verifier / rollback for the canonical inventory movement agent files.

  python install_agent_files.py --agent-root \\ASUS-PN41\tally-agent --dry-run
  python install_agent_files.py --agent-root \\ASUS-PN41\tally-agent --apply
  python install_agent_files.py --agent-root <root> --verify
  python install_agent_files.py --agent-root <root> --rollback <backup_dir_name>

Safety: preconditions on current file hashes (refuses to replace a file that is not the expected base),
backup of every replaced file, atomic replace, py_compile check, JSON install receipt with before/after
sha256. agent.py is NOT touched (inventory jobs ride the FETCH_XML worker, loaded fresh per job).
"""
import argparse, hashlib, json, os, py_compile, shutil, sys, tempfile
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
PARSER_VERSION_FILE = HERE / "scripts" / "inv_movement_parse.py"
# (relative target, source in this package, permitted sha256 values for the current target or None if new)
BASES = json.loads((HERE / "agent_files" / "expected_bases.json").read_text())
FILES = [
    ("scripts/inv_movement_parse.py", HERE / "scripts" / "inv_movement_parse.py"),
    ("scripts/inv_vreg_handoff.py", HERE / "scripts" / "inv_vreg_handoff.py"),
    ("scripts/inv_movement_job.py", HERE / "scripts" / "inv_movement_job.py"),
    ("scripts/fetch_xml_worker.py", HERE / "agent_files" / "scripts" / "fetch_xml_worker.py"),
    ("scripts/tally_source_validate.py", HERE / "agent_files" / "scripts" / "tally_source_validate.py"),
    ("config/requests/inv_movement_upsert.xml", HERE / "agent_files" / "config" / "requests" / "inv_movement_upsert.xml"),
    ("config/requests/inv_company_probe.xml", HERE / "agent_files" / "config" / "requests" / "inv_company_probe.xml"),
    ("config/requests/inv_movement_census.xml", HERE / "agent_files" / "config" / "requests" / "inv_movement_census.xml"),
]

def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()

def plan(root: Path):
    rows = []
    for rel, src in FILES:
        tgt = root / rel
        cur = sha(tgt) if tgt.exists() else None
        new = sha(src)
        exp = BASES.get(rel)
        allowed_bases = exp if isinstance(exp, list) else [exp]
        if cur == new: state = "UP_TO_DATE"
        elif cur is None and exp is None: state = "NEW"
        elif cur is not None and cur in allowed_bases: state = "REPLACE"
        else: state = "PRECONDITION_FAILED"
        rows.append({"file": rel, "state": state, "current": cur, "new": new, "expected_base": exp})
    return rows

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--agent-root", required=True)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true"); g.add_argument("--apply", action="store_true")
    g.add_argument("--verify", action="store_true"); g.add_argument("--rollback")
    a = ap.parse_args(); root = Path(a.agent_root)
    if not (root / "scripts" / "agent.py").is_file():
        sys.exit(f"{root} does not look like the agent root (scripts/agent.py missing)")
    if a.rollback:
        bak = root / "scripts" / a.rollback
        manifest = json.loads((bak / "manifest.json").read_text())
        for rel in manifest["replaced"]:
            shutil.copy2(bak / Path(rel).name, root / rel)
        for rel in manifest["created"]:
            (root / rel).unlink(missing_ok=True)
        print("rolled back", a.rollback); return
    rows = plan(root)
    for r in rows: print(f"{r['state']:20} {r['file']}")
    if a.dry_run or a.verify:
        bad = [r for r in rows if r["state"] == "PRECONDITION_FAILED" or (a.verify and r["state"] != "UP_TO_DATE")]
        sys.exit(1 if bad else 0)
    if any(r["state"] == "PRECONDITION_FAILED" for r in rows):
        sys.exit("ABORT: a target file is not the expected base version; nothing changed")
    if all(r["state"] == "UP_TO_DATE" for r in rows):
        print("nothing to do: all files already up to date"); return
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    bakdir = root / "scripts" / f"_bak_inv_movement_{ts}"; bakdir.mkdir()
    replaced, created = [], []
    for (rel, src), r in zip(FILES, rows):
        if r["state"] == "UP_TO_DATE": continue
        tgt = root / rel
        py_compile.compile(str(src), cfile=os.path.join(tempfile.gettempdir(), "chk.pyc"), doraise=True) if rel.endswith(".py") else None
        if tgt.exists(): shutil.copy2(tgt, bakdir / tgt.name); replaced.append(rel)
        else: created.append(rel)
        fd, tmp = tempfile.mkstemp(dir=tgt.parent, prefix="." + tgt.name + ".")
        os.close(fd); shutil.copyfile(src, tmp); os.replace(tmp, tgt)
    (bakdir / "manifest.json").write_text(json.dumps({"replaced": replaced, "created": created}))
    after = plan(root)
    ver = [l for l in PARSER_VERSION_FILE.read_text().splitlines() if l.startswith("PARSER_VERSION")][0]
    receipt = {"installed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "backup_dir": bakdir.name,
               "parser": ver, "files": [{"file": r["file"], "sha256_before": r["current"], "sha256_after": r["new"],
               "verified": sha(root / r["file"]) == r["new"]} for r in rows]}
    (root / "scripts" / f"INSTALL_RECEIPT_{ts}.json").write_text(json.dumps(receipt, indent=1))
    print(json.dumps(receipt, indent=1))
    if not all(f["verified"] for f in receipt["files"]): sys.exit("VERIFY FAILED")

if __name__ == "__main__":
    main()
