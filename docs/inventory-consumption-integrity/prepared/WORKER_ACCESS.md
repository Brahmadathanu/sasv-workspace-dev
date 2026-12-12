# ASUS-PN41 worker access (current as of 2026-12-10)

- Worker host `ASUS-PN41`, share `\192.168.0.11\tally-agent` (host path `C:\tally-agent`), SMB port 445.
- The address is **DHCP-assigned and has changed once** (192.168.0.4 → 192.168.0.11 on 2026-12-10). A failed connection to a stored IP is not evidence that the host or Tally is down: confirm the address on the host (`ipconfig`, hostname `ASUS-PN41`) before concluding anything.
- Prefer verifying with `Test-NetConnection <ip> -Port 445` then `Get-ChildItem -LiteralPath '\<ip>\tally-agent' -Name`. Do not change router, firewall or execution-policy settings to work around a stale address; a DHCP reservation is an owner decision.
- The scheduled Tally job window (about 04:45–10:30 IST) describes when jobs run, not when the host is reachable.
- Historical receipts 33, 35, 36 keep the old address as evidence of what was true then.
- Current deployment package: `operator_stage_20261210c` (three files; supersedes `operator_stage_20261209b`, which would have aborted on the installed job hash and missed `inv_vreg_handoff.py`).
