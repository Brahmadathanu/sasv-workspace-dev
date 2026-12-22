# Proposal: read-only supporting-document contract (for architectural approval)

> **WITHDRAWN — HISTORICAL ONLY (22 December 2026).** This proposed standalone `rpc_eaushadhi_support_document_current_v1` was withdrawn before implementation by the owner's 21 December directive (one canonical source of truth). It was **never implemented and must not be implemented**. The accepted and deployed contract is the extended `rpc_eaushadhi_product_readiness_v1` (`attachment_status.supporting_document_detail`), see `SERVER_FINAL_CONTRACT_20261220.md`, `SUPPORT_DOCUMENT_READ_SERVER_RECEIPT_20261221.md` and `SUPPORT_DOCUMENT_READ_PRODUCTION_ACCEPTANCE_RECEIPT_20261222.md`. Nothing below is current guidance.

Status: **WITHDRAWN (historical).** Previously: PROPOSED, NOT IMPLEMENTED, NOT DEPLOYED. The server stays frozen. No migration, Edge change or grant is made by this work.
Raised by: client implementation, review of PR #665. Approver: ChatGPT (architecture). Server author: server lane.

## 1. Why a contract is needed

The deployed readiness projection reports the shelf-life support-document **state** (`MISSING`, `INACTIVE`, `BYTES_MISMATCH`, `OBJECT_MISSING`, `OBJECT_CHANGED`, `REGISTERED_UNVERIFIED`, `VERIFIED`) in
`attachment_status.shelf_life_support_document`. It does not say **which asset** is current or anything about it. The client needs the current asset id for three things the server already requires:

| Need | Server rule that requires it |
|---|---|
| Replace the document | `rpc_eaushadhi_register_supporting_document_v1(p_expected_current_asset_id)` must equal the current asset, else `STALE_ROW_VERSION` |
| Byte-check an existing registration without the original PDF | Edge `eaushadhi-support-doc-verify` takes `{product_id, asset_id}` |
| Show staff what is registered, when, by whom, and whether it is the file they think it is | none; presentation |

## 2. Existing contracts inspected (no live call was made by the client work)

| Object | Finding |
|---|---|
| `rpc_eaushadhi_product_readiness_v1`, `rpc_eaushadhi_product_inventory_v1` | state only; no asset identity (`regulatory.eaushadhi_readiness_json_v1`, migration `20261221120000`, lines 568-640) |
| `rpc_eaushadhi_product_evidence_status(integer)` | returns booleans and counts; `approved_product_copy_present` only; no supporting-document field (migration `20260902101044`) |
| `rpc_eaushadhi_document_upload_contract(integer,text,text)`, `rpc_eaushadhi_approved_product_copy_get(integer)` | scoped to the approved product copy (name, and the owner-side read-only live catalogue check recorded in the PR #665 review: restricted to approved product copies). Not callable for `SUPPORTING_DOCUMENT` |
| `rpc_eaushadhi_support_doc_byte_check_target_v1` | `service_role` only (`revoke ... authenticated`) |
| `regulatory.product_document`, `regulatory.document_asset` | no `authenticated` SELECT grant (RLS-less internal tables) |
| `rpc_eaushadhi_register_supporting_document_v1` | **mutating**. A same-path, same-digest, current-and-active registration replays and returns `document_asset_id`, but it needs the original PDF, takes an advisory lock, and writes an audit row on a first call. Using it to find out what is registered is rejected as a design: it must never be a retrieval mechanism |

Conclusion: **no existing lawful, authorised read contract returns the current supporting-document identity or metadata.**

## 3. Interim client behaviour (already implemented, needs nothing from the server)

* `MISSING` is a complete answer: the replacement expectation is `null`.
* After this browser tab registers a document for a product, the page remembers `{asset_id, file name}` for that signed-in user in `sessionStorage`. It is a hint, labelled as such. The server re-checks it on every byte check (`SUPPORT_DOCUMENT_NOT_CURRENT`) and every replacement (`STALE_ROW_VERSION`), so a wrong hint can only be refused.
* With no hint and a state other than `MISSING`, the page says it cannot tell which file is registered and switches **off** byte check and replacement. Nothing is guessed, nothing is registered to find out.

## 4. Proposed contract

`public.rpc_eaushadhi_support_document_current_v1(p_product_id integer) returns jsonb`

* `language plpgsql stable security definer set search_path to 'public','regulatory','pg_temp'`
* First statement: `perform public.rpc_eaushadhi_require_permission(false);` (view permission on `module:e-aushadhi-automation`, same as readiness).
* `revoke all ... from public, anon; grant execute ... to authenticated;` No `service_role` use from any client. No new table grant.
* Input: `p_product_id` positive integer. Not in-scope (`regulatory.product_dossier.scope_decision = 'IN_SCOPE'` missing) → `P0002 NOT_FOUND`. Non-positive → `22023 INVALID_INPUT`.
* Read-only: no insert/update/audit write, no advisory lock, no storage call.

### Output (exact keys; unknown keys must be ignored by clients, missing keys are a contract error)

```json
{
  "as_of": "timestamptz",
  "product_id": 10,
  "applies": true,
  "current": null,
  "history": []
}
```
`applies` is false for non-Proprietary products (`current` null, `history` empty). For a Proprietary product with a current document:

```json
"current": {
  "asset_id": 5001,
  "original_file_name": "shelf-life-study.pdf",
  "file_size_bytes": 24,
  "claimed_sha256": "<64 hex>",
  "state": "REGISTERED_UNVERIFIED",
  "registered_at": "timestamptz",
  "registered_by_user_id": "uuid",
  "verified_at": null,
  "verified_by_user_id": null,
  "verified_sha256": null,
  "verified_size_bytes": null
},
"history": [
  { "asset_id": 4990, "original_file_name": "older.pdf", "registered_at": "timestamptz", "superseded_at": "timestamptz", "last_state": "VERIFIED" }
]
```

* **Current-asset identity**: `current.asset_id` is the `document_asset_id` of the `product_document` row with `document_purpose = 'SUPPORTING_DOCUMENT' and is_current`. It is the optimistic-concurrency token for `p_expected_current_asset_id`.
* **`state`** must be computed by the same function the readiness view uses (`regulatory.eaushadhi_support_doc_state_v1`) so it can never disagree with `attachment_status.shelf_life_support_document`.
* **Permitted metadata**: the fields above only. **Not** returned: storage path, storage object id or version, signed URLs, idempotency key, registration reason, any document contents.
* **`history`**: at most 20 entries, newest first, only assets previously current for the same product; never deletes or hides rows; audit events remain the system of record.
* `verified_*` are filled only from the trusted byte-check record, never from the registered claim.

### Authorization matrix
| Caller | Result |
|---|---|
| anonymous | refused (`42501`), as for every `rpc_eaushadhi_*_v1` |
| authenticated without view permission | refused by `rpc_eaushadhi_require_permission` |
| viewer | allowed (read-only) |
| editor | allowed (same output; edit rights only matter for the write RPCs) |

## 5. Regression coverage required (server lane, `supabase/tests/eaushadhi/14_support_document_read.sql`)
1. anon refused; authenticated without permission refused; viewer allowed.
2. Classical product → `applies:false`, `current:null`.
3. Proprietary, nothing registered → `current:null`, state agrees with readiness (`MISSING`).
4. After `rpc_eaushadhi_register_supporting_document_v1`, `current.asset_id` equals the returned `document_asset_id`; state `REGISTERED_UNVERIFIED` equals the readiness value.
5. Replay of the same registration leaves the output unchanged.
6. Replacement: new asset becomes `current`; previous appears in `history` with `superseded_at`; `p_expected_current_asset_id = current.asset_id` succeeds and a stale value fails `STALE_ROW_VERSION`.
7. After the trusted byte check: state `VERIFIED`, `verified_*` set and equal the recorded check; a mismatch → `BYTES_MISMATCH` with `verified_*` null.
8. The response contains none of: `storage_path`, `storage_object_id`, `idempotency_key`, `reason`, a URL.
9. Read-only: row counts of `document_asset`, `product_document`, `audit_event` are unchanged after 100 calls.
10. Grants: only the two grant statements above exist; no table grant changed; `service_role`-only objects untouched.
11. Out-of-scope or unknown product → `NOT_FOUND`; non-positive → `INVALID_INPUT`.
12. `history` is bounded at 20 and ordered newest first.

## 6. Client work once approved (small, already prepared)
Replace the `sessionStorage` hint with this read; keep the `STALE_ROW_VERSION` / `SUPPORT_DOCUMENT_NOT_CURRENT` handling unchanged; show the history list; add the contract to `eaushadhi-programme-api.js` with fail-closed validation. No other client change.

## 7. What is explicitly not requested
No table grant, no Storage policy change, no change to the register RPC, the Edge verifier, the readiness projection or any existing grant.
