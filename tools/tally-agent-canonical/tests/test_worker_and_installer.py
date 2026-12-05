import importlib.util, json, os, sys, types, shutil, subprocess, pathlib
import pytest
ROOT = pathlib.Path(__file__).resolve().parents[1]

def load_worker(monkeypatch, calls):
    pkg = sys.modules["scripts"]
    gen = types.ModuleType("scripts.tally_fetch_generic"); gen.fetch_and_upload = lambda *a: calls.append(("fetch", a))
    inv = types.ModuleType("scripts.inv_movement_job"); inv.run_dispatch = lambda rp, t: calls.append(("inv", rp, t)) or 0
    monkeypatch.setitem(sys.modules, "scripts.tally_fetch_generic", gen)
    monkeypatch.setitem(sys.modules, "scripts.inv_movement_job", inv)
    spec = importlib.util.spec_from_file_location("scripts.fetch_xml_worker_t", ROOT / "agent_files/scripts/fetch_xml_worker.py")
    m = importlib.util.module_from_spec(spec); m.__package__ = "scripts"; spec.loader.exec_module(m); return m

def test_worker_routes_inventory_templates_and_leaves_other_fetches_untouched(monkeypatch):
    calls = []; w = load_worker(monkeypatch, calls)
    monkeypatch.setattr(sys, "argv", ["w", json.dumps({"request_path": r"D:\\x\\inv_company_probe.xml", "save_key": "k", "tokens": {"company": "C"}})])
    assert w.main() == 0 and calls[-1][0] == "inv"
    monkeypatch.setattr(sys, "argv", ["w", json.dumps({"request_path": "rm_stock_and_rate_request.xml", "save_key": "k", "tokens": {"FROM": "1"}})])
    assert w.main() == 0 and calls[-1][0] == "fetch" and calls[-1][1][1] == "k"

def test_worker_inventory_import_failure_cannot_break_normal_fetch(monkeypatch):
    calls = []; w = load_worker(monkeypatch, calls)
    monkeypatch.delitem(sys.modules, "scripts.inv_movement_job")
    monkeypatch.setattr(sys, "argv", ["w", json.dumps({"request_path": "item_monthly_summary_request.xml", "save_key": "k"})])
    assert w.main() == 0 and calls[-1][0] == "fetch"

def make_root(tmp):
    (tmp / "scripts").mkdir(); (tmp / "config/requests").mkdir(parents=True)
    (tmp / "scripts/agent.py").write_text("# agent")
    return tmp

def run_installer(root, *args):
    return subprocess.run([sys.executable, str(ROOT / "install_agent_files.py"), "--agent-root", str(root), *args], capture_output=True, text=True)

def test_installer_refuses_unexpected_base_then_installs_and_rolls_back(tmp_path):
    root = make_root(tmp_path)
    (root / "scripts/fetch_xml_worker.py").write_text("tampered base")
    (root / "scripts/tally_source_validate.py").write_text("tampered base")
    r = run_installer(root, "--apply"); assert r.returncode != 0 and "PRECONDITION_FAILED" in r.stdout
    assert not (root / "scripts/inv_movement_job.py").exists()   # nothing changed
    bases = json.loads((ROOT / "agent_files/expected_bases.json").read_text())
    # simulate the true base files: a stand-in whose hash we pin by monkeypatching the expectations file copy
    (root / "scripts/fetch_xml_worker.py").write_text("base-w"); (root / "scripts/tally_source_validate.py").write_text("base-v")
    import hashlib; h = lambda t: hashlib.sha256(t.encode()).hexdigest()
    pkg = tmp_path / "pkg"; shutil.copytree(ROOT, pkg, ignore=shutil.ignore_patterns("__pycache__", "tests"))
    (pkg / "agent_files/expected_bases.json").write_text(json.dumps({"scripts/fetch_xml_worker.py": h("base-w"), "scripts/tally_source_validate.py": h("base-v")}))
    cmd = lambda *a: subprocess.run([sys.executable, str(pkg / "install_agent_files.py"), "--agent-root", str(root), *a], capture_output=True, text=True)
    r = cmd("--apply"); assert r.returncode == 0, r.stdout + r.stderr
    assert (root / "scripts/inv_movement_job.py").exists() and (root / "config/requests/inv_movement_upsert.xml").exists()
    receipts = list((root / "scripts").glob("INSTALL_RECEIPT_*.json")); assert len(receipts) == 1
    rec = json.loads(receipts[0].read_text()); assert all(f["verified"] for f in rec["files"]) and "inv-movement" in rec["parser"]
    assert cmd("--apply").returncode == 0                       # idempotent
    bak = rec["backup_dir"]; assert cmd("--rollback", bak).returncode == 0
    assert (root / "scripts/fetch_xml_worker.py").read_text() == "base-w" and not (root / "scripts/inv_movement_job.py").exists()
