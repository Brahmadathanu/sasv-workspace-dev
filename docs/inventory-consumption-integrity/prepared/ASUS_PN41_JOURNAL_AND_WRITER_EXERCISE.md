# ASUS-PN41 source verification exercise

> **Verified layout, 2026-12-09 (receipt 33).** The worker share is `\\192.168.0.11\tally-agent` (the NetBIOS name hangs from the development PC) and is `C:\tally-agent`: scripts, `config`, `logs`. The installed code and today's agent log write the active voucher register working data to **`D:\tally-agent\work\vreg-in`** (hard-coded in `agent.py`, `fetch_vreg_local.py`, `inv_movement_job.py`, `parse_rm_pm_issues.py`, `vreg_purchases_job.py`), while `vreg_common.py` still names the C: path, whose copy on the share is stale. Treat both roots as candidates until `ASUS_PN41_OPERATOR_BUNDLE.ps1` reports which exist. The earlier ASUS-PN14 reference is obsolete.
>
> **Superseded by one script.** Steps 1–5 below are consolidated in [ASUS_PN41_OPERATOR_BUNDLE.ps1](ASUS_PN41_OPERATOR_BUNDLE.ps1), which also runs the new `journal_ancestry_audit.py`. Step 5's writer trace was completed from the share (receipt 33 section 9); only scheduler and service state still needs the host.

Run on ASUS-PN41 as the installed worker account during the approved operator window. Use the secured worker filesystem for the raw XML, workbooks and derived voucher details. Send only the approved evidence summary through the established incident channel. This is a read-only Tally and worker exercise with local evidence output.

1. Identify the running process and its working directory. Verify the code and data roots against the worker service configuration. The last recorded roots were `C:\tally-agent` and `D:\tally-agent`. Keep command-line secrets and the service environment out of the receipt.

   ```powershell
   Get-CimInstance Win32_Process | Where-Object {
     $_.CommandLine -match '-m scripts\.agent(\s|$)'
   } | Select-Object ProcessId, ExecutablePath
   ```

2. In the verified VREG root (`D:\tally-agent\work\vreg-in` on the last install), search for the 8 June payload and manifest. For uncompressed XML, use `Get-FileHash -Algorithm SHA256 -LiteralPath <file>`. For gzip, calculate the digest over **decompressed bytes** via Python `hashlib.sha256(gzip.decompress(path.read_bytes())).hexdigest()`. Accept the original only when it matches `0e726898165932b4f043d6b93ef6e0da4903ab7f0f381a7cf3674a8f4cf0826d`. Keep filenames, byte counts, source manifest and acquisition timestamps. If the original is absent, record the paths searched and proceed to step 3.
3. Fetch one fresh source from the verified loopback Tally listener using the installed worker Python and module. In the verified code root, set `SASV_JOURNAL_CAPTURE` to a new filename under the secured evidence directory, then run the following. This calls the installed worker's validated read path and opens the local file in exclusive-create mode. Clear the task-specific variable afterwards.

   ```powershell
   $env:SASV_JOURNAL_CAPTURE = 'D:\tally-agent\work\evidence\voucher-register-20260608-fresh.xml'
   @'
   import hashlib
   import os
   from pathlib import Path
   from scripts.inv_movement_job import _fetch_validated
   raw, validation = _fetch_validated("2026-06-08", "SASV 2026-2027")
   with Path(os.environ["SASV_JOURNAL_CAPTURE"]).open("xb") as output:
       output.write(raw)
   print(len(raw), hashlib.sha256(raw).hexdigest(), validation.outcome)
   '@ | py -3 -
   Remove-Item Env:SASV_JOURNAL_CAPTURE
   ```

   Record a distinct operator receipt with company, date, fetch time, bytes, hash and validation outcome. If neither XML includes the expected Journal entries, use the authorised Tally UI to inspect and export those exact Journal vouchers with inventory and ledger details. Record that separate report identity and hash as well.

4. Run the checkout's audit against the retained daily “voucher entries 08 Jun” workbook on the worker, using the actual digest of the XML being audited.

   ```powershell
   py -3 <checkout>\tools\tally-agent-canonical\scripts\journal_source_audit.py `
     <secured-xml-path> <secured-day-workbook-path> 2026-06-08 <captured-sha256>
   ```

   For each matched Journal voucher, inspect the complete XML ancestry of its Fire Wood inventory entry, the inventory allocation, godown, sign and units. Record whether each of the 19 appears in the raw register, whether its stock item appears under a supported voucher-root container or a nested ledger container, and whether the parser emits the same quantity. Record voucher number, GUID, debit/credit ledger roles, reference to any invoice or receipt, value, and stock sign. Compare totals against the evidenced **224,490 Kg inward** at Warehouse No.2. Preserve paired vouchers and attributable counterparty evidence. Classify export, parser or admission failure only from the resulting evidence. Keep unmatched cases open.
5. Identify the monthly writer from the **installed** dispatcher. Search the verified source root for `PARSE_CONSUMABLES_MONTHLY`, `parse_item_monthly_consumption` and `tally_consumables_monthly_snapshot`. Follow the dispatch branch to the import, its write target and any scheduler or queue producer. Report the exact paths and file hashes, registered task/service, whether it is enabled, and its last successful execution or absence from retained logs. The prior audit saw a dormant candidate. The installed version still needs confirmation. Leave the service, scheduler and writer state intact.
