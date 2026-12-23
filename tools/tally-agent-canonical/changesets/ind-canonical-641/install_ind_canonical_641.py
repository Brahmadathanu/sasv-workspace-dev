#!/usr/bin/env python3
"""Installer / verifier / rollback for the canonical IND agent changeset (#641, agent v5.14-ind641).

  python install_ind_canonical_641.py --agent-root D:\\tally-agent --dry-run
  python install_ind_canonical_641.py --agent-root D:\\tally-agent --apply --confirm-agent-stopped
  python install_ind_canonical_641.py --agent-root D:\\tally-agent --verify
  python install_ind_canonical_641.py --agent-root D:\\tally-agent --rollback _ind641_backup_<UTC timestamp>

Rules (all enforced, none optional):
  * every file that is replaced must match the recorded live pre-image SHA-256 exactly; anything else is PRECONDITION_FAILED and nothing is touched
  * the three retired parsers are MOVED (not deleted) to scripts/_retired_ind641/, also hash-checked first
  * the three Tally request templates are only VERIFIED (never written): a template that is not the reviewed one blocks the install
  * a backup of every replaced/moved file and a JSON receipt (before/after SHA-256) are written before the first change
  * each file is replaced atomically (temp file in the same directory + os.replace); a failure part-way restores everything from the backup
  * `--apply` also requires --confirm-agent-stopped: the agent must be stopped gracefully (current jobs finished) before files change
  * no network, no database, no credentials, no .env: this program only reads and writes files under --agent-root
"""
import argparse, hashlib, json, os, py_compile, shutil, sys, tempfile
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
RETIRED_DIR = "scripts/_retired_ind641"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def load_manifest(path: Path = None) -> dict:
    return json.loads((path or HERE / "MANIFEST.json").read_text(encoding="utf-8"))


def plan(root: Path, man: dict, pkg: Path):
    rows = []
    for e in man["replace"]:
        t = root / e["path"]
        cur = sha(t) if t.is_file() else None
        src = pkg / "files" / e["path"]
        if not src.is_file() or sha(src) != e["new_sha256"]:
            state = "PACKAGE_CORRUPT"
        elif cur == e["new_sha256"]:
            state = "UP_TO_DATE"
        elif cur == e["preimage_sha256"]:
            state = "REPLACE"
        else:
            state = "PRECONDITION_FAILED"
        rows.append({"file": e["path"], "action": "replace", "state": state, "current": cur, "expected": e["preimage_sha256"], "new": e["new_sha256"]})
    for e in man["new"]:
        t = root / e["path"]
        cur = sha(t) if t.is_file() else None
        src = pkg / "files" / e["path"]
        if not src.is_file() or sha(src) != e["new_sha256"]:
            state = "PACKAGE_CORRUPT"
        elif cur is None:
            state = "NEW"
        elif cur == e["new_sha256"]:
            state = "UP_TO_DATE"
        else:
            state = "PRECONDITION_FAILED"
        rows.append({"file": e["path"], "action": "new", "state": state, "current": cur, "expected": None, "new": e["new_sha256"]})
    for e in man["retire"]:
        t = root / e["path"]
        dst = root / e["moved_to"]
        cur = sha(t) if t.is_file() else None
        if cur is None and dst.is_file() and sha(dst) == e["preimage_sha256"]:
            state = "UP_TO_DATE"
        elif cur == e["preimage_sha256"] and not dst.exists():
            state = "RETIRE"
        else:
            state = "PRECONDITION_FAILED"
        rows.append({"file": e["path"], "action": "retire", "state": state, "current": cur, "expected": e["preimage_sha256"], "new": e["moved_to"]})
    for e in man["verify_unchanged"] + man.get("must_not_change", []):
        t = root / e["path"]
        cur = sha(t) if t.is_file() else None
        rows.append({"file": e["path"], "action": "verify", "state": "UNCHANGED_OK" if cur == e["sha256"] else "PRECONDITION_FAILED", "current": cur, "expected": e["sha256"], "new": None})
    return rows


def _atomic_write(dst: Path, data: bytes):
    dst.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(dst.parent), prefix=dst.name + ".", suffix=".new")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, dst)
    except BaseException:
        if os.path.exists(tmp): os.unlink(tmp)
        raise


def _compile_check(path: Path):
    with tempfile.TemporaryDirectory() as td:
        py_compile.compile(str(path), cfile=str(Path(td) / "x.pyc"), doraise=True)


def apply(root: Path, man: dict, pkg: Path, now=None) -> dict:
    rows = plan(root, man, pkg)
    bad = [r for r in rows if r["state"] in ("PRECONDITION_FAILED", "PACKAGE_CORRUPT")]
    if bad:
        raise SystemExit("REFUSED: " + "; ".join(f"{r['file']}={r['state']}" for r in bad))
    stamp = (now or datetime.now(timezone.utc)).strftime("%Y%m%dT%H%M%SZ")
    bak = root / f"_ind641_backup_{stamp}"
    if bak.exists():
        raise SystemExit(f"REFUSED: {bak} already exists")
    todo = [r for r in rows if r["state"] in ("REPLACE", "NEW", "RETIRE")]
    for r in rows:
        if r["action"] in ("replace", "retire") and r["state"] in ("REPLACE", "RETIRE"):
            dst = bak / r["file"]; dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(root / r["file"], dst)
    receipt = {"contract": man["contract"], "agent_version": man["agent_version"], "applied_utc": stamp, "agent_root": str(root), "rows": rows, "after": {}}
    (bak).mkdir(parents=True, exist_ok=True)
    (bak / "INSTALL_RECEIPT.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    done = []
    try:
        for r in todo:
            if r["action"] == "retire":
                dst = root / r["new"]; dst.parent.mkdir(parents=True, exist_ok=True)
                os.replace(root / r["file"], dst)
                done.append(r)
            else:
                data = (pkg / "files" / r["file"]).read_bytes()
                _atomic_write(root / r["file"], data)
                done.append(r)                      # recorded before the compile check so a failure restores this file too
                if r["file"].endswith(".py"): _compile_check(root / r["file"])
        for e in man["replace"] + man["new"]:
            if sha(root / e["path"]) != e["new_sha256"]: raise RuntimeError(f"post-install hash mismatch: {e['path']}")
        for e in man["retire"]:
            if (root / e["path"]).exists() or sha(root / e["moved_to"]) != e["preimage_sha256"]: raise RuntimeError(f"retirement failed: {e['path']}")
    except BaseException as ex:
        _restore(root, man, bak, done)
        raise SystemExit(f"INSTALL FAILED and was rolled back: {ex!r}")
    receipt["after"] = {e["path"]: sha(root / e["path"]) for e in man["replace"] + man["new"]}
    (bak / "INSTALL_RECEIPT.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    return {"backup": bak.name, "rows": rows}


def _restore(root: Path, man: dict, bak: Path, done):
    newfiles = {e["path"]: e["new_sha256"] for e in man["new"]}
    for r in done:
        if r["action"] == "retire":
            src = root / r["new"]
            if src.is_file(): os.replace(src, root / r["file"])
        elif r["action"] == "replace":
            shutil.copy2(bak / r["file"], root / r["file"])
        elif r["action"] == "new":
            p = root / r["file"]
            if p.is_file() and sha(p) == newfiles[r["file"]]: p.unlink()


def rollback(root: Path, man: dict, backup_name: str) -> dict:
    bak = root / backup_name
    rec = json.loads((bak / "INSTALL_RECEIPT.json").read_text(encoding="utf-8"))
    done = [r for r in rec["rows"] if r["state"] in ("REPLACE", "NEW", "RETIRE")]
    for r in done:
        if r["action"] == "replace" and sha(bak / r["file"]) != r["expected"]:
            raise SystemExit(f"REFUSED: backup of {r['file']} does not match the recorded pre-image")
    _restore(root, man, bak, done)
    # the retirement directory is removed only if it is now empty
    rd = root / RETIRED_DIR
    if rd.is_dir() and not any(rd.iterdir()): rd.rmdir()
    return {"restored": [r["file"] for r in done]}


def verify(root: Path, man: dict, pkg: Path):
    rows = plan(root, man, pkg)
    ok = all(r["state"] in ("UP_TO_DATE", "UNCHANGED_OK") for r in rows)
    return ok, rows


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--agent-root", required=True)
    ap.add_argument("--confirm-agent-stopped", action="store_true")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true"); g.add_argument("--apply", action="store_true")
    g.add_argument("--verify", action="store_true"); g.add_argument("--rollback")
    a = ap.parse_args(argv); root = Path(a.agent_root); man = load_manifest()
    if not (root / "scripts" / "agent.py").is_file():
        sys.exit(f"{root} does not look like the agent root (scripts/agent.py missing)")
    if a.dry_run:
        rows = plan(root, man, HERE)
        for r in rows: print(f"{r['state']:<20} {r['action']:<8} {r['file']}")
        sys.exit(0 if not any(r["state"] in ("PRECONDITION_FAILED", "PACKAGE_CORRUPT") for r in rows) else 2)
    if a.verify:
        ok, rows = verify(root, man, HERE)
        for r in rows: print(f"{r['state']:<20} {r['action']:<8} {r['file']}")
        sys.exit(0 if ok else 3)
    if a.rollback:
        print(json.dumps(rollback(root, man, a.rollback), indent=2)); return
    if not a.confirm_agent_stopped:
        sys.exit("REFUSED: --apply requires --confirm-agent-stopped (stop the agent gracefully first)")
    print(json.dumps(apply(root, man, HERE), indent=2))


if __name__ == "__main__":
    main()
