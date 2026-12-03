# MCC Mode B Farmer Period Register

## Status

**IMPLEMENTED_UNVERIFIED.** Mode B is an MCC Manager workflow. It has no
Collector login, approval, confirmation, or accounting dependency. The Collector
name is used only to group the MCC farmer register.

The migration has not been applied because the configured database is hosted and
has not been verified as an isolated test database. The requested two-page
DocScanner PDF is not present in the workspace or current session attachments,
so the official report layout cannot yet be compared to its source. Live
persistent-record workflows, roster acceptance, API authorization checks, and
desktop/mobile screenshots remain unverified.

## MCC-only workflow

- The MCC Manager selects a month, one of the two completed 15-day periods, and
  an MCC Collector grouping.
- The register contains one period-total litres value per eligible farmer.
  New entries start at zero and do not import daily milk or existing financial
  records.
- Draft changes are version-checked and saved to the MCC register tables.
- After the Collector reviews and physically signs the paper register, the MCC
  Manager records that signature against the saved register version. This is an
  MCC-only attestation; it does not require a Collector account or link.
- The Manager can finalize only a saved version with a recorded signature.
  Finalization checks the period-end roster, records the Manager identity and
  timestamp, and stores an immutable snapshot. Editing the draft advances its
  version, so the signature must be recorded again; finalized registers remain
  immutable.
- PDF and Excel register exports read the saved register only; they do not
  include Collector personal payroll or daily milk entries. Export filenames
  include the register version.
- The periodic-accounting route and navigation remain limited to
  `COLLECTION_CENTER`. Collector personal accounting, registration, daily milk,
  deductions, payments, and reports are not part of this workflow.

## Financial rules

The existing MCC farmer calculation rules are retained: gross is period litres
times the configured MCC base milk price; Ejoheza is independently calculated at
50 RWF per entered valid litre; and net payable is gross less the applicable
Igipande, Avance, Ibindi, and Ejoheza deductions. Unsupported adjustment, debt,
repayment, and carry-forward values are not accepted as accounting inputs and
are stored as zero. The DocScanner reference is still needed to verify the
required columns and whether additional source-defined categories or formulas
apply.

### Ukwezi parity comparison

| Rule | Normal Collector Ukwezi | MCC Mode B register |
|---|---|---|
| Quantity | Sum of valid daily litres; cancelled/invalid volume is excluded. | Manager-entered completed-period total; daily eligibility cannot be reconstructed from this aggregate, so the entered total is treated as eligible and is not split into invented exclusions. |
| Price | Uses the daily milk record's saved price, then the effective historical price for that date; unavailable positive-volume prices block complete payable totals. | Uses the register's saved price, an approved accounting-period snapshot price, or the configured MCC base price only when the settings row predates the period. If no unambiguous source exists, register loading/saving is rejected instead of falling back to today's/default price. |
| Ejoheza | 50 RWF per eligible litre, subject to historical closure/snapshot rules; manual Ejoheza rows are not added a second time. | 50 RWF per entered eligible litre, independently rounded to two decimals; it is calculated from litres and manual Ejoheza input is ignored. The period-total workflow cannot recreate daily closure history. |
| Deductions | Active `Advance`, `Umwenda`, `Other`, and `Igipande` farmer deductions; Collector transport uses its saved per-day rate. | Existing MCC register fields `Igipande`, `Avance`, and `Ibindi` are deducted once. Debt, carry-forward, adjustments, and transport remain zero because no approved Mode B policy for those fields is present; Collector rules are not imported. |
| Payment routing | The 3,000 RWF minimum and valid SACCO account are used by the standalone Collector payout-eligibility route. | No Collector payout threshold or Collector login/account requirement is imposed on the MCC Manager's farmer register. |

These are intentional policy boundaries, not claims that Mode B can recreate
normal Collector daily eligibility from a single period total. Finalized Mode B
register snapshots remain the source of historical farmer values and are never
re-priced or recalculated by current settings.

## Persistence and security

Migration `035_mcc_mode_b_period_register.sql` defines effective-dated farmer
assignments, MCC-owned registers, and farmer entries. Composite owner-scoped
foreign keys enforce MCC ownership; direct deletion of roster entities or
registers with historical references is restricted. RLS is enabled with
deny-by-default policies for `anon` and `authenticated`, and table privileges
are granted to `service_role`.

The register and entry tables in migration 035 do not contain Collector-review
stamp columns. The application stores the Manager's physical-signature
attestation in the existing MCC audit log and verifies it against the current
draft version during finalization. Register reads/writes require a
`COLLECTION_CENTER` account and are scoped by the authenticated MCC owner.
Finalization verifies that persisted entries match the roster effective on the
period end date. The code review and mocked tests are not substitutes for
PostgreSQL execution or live cross-tenant API tests.

The pre-existing migration 036 was not run or changed. It adds review stamp
columns and `linked_collector_user_id`; the current application does not depend
on either. Reconcile that migration against the deployed schema and workflow
before applying it; do not use it to mask missing-column query errors.

## Verification still required

- Latest focused Mode B run: 28 passed, 0 failed. It covers period-end
  assignments, A–Z ordering, empty rosters, stale requests, draft saving,
  Ukwezi/Ejoheza values, payroll isolation, version/signature checks,
  immutable history, monthly totals, and PDF/Excel exports.
- Latest focused Ukwezi, settlement, period-close, MCC PDF/Excel, and reporting
  run: 132 passed, 0 failed.
- Latest full `npm test`: 790 tests; 785 passed, 5 skipped, 0 failed.
- `npm run build` passed. Next.js reported a webpack cache warning and skips
  type validation. PDF.js emitted standard-font-data warnings in tests; they
  did not fail.
- `git diff --check` passed. `npx tsc --noEmit` reports six diagnostics:
  `ejohezaAmount` is missing from `MCCFarmer` (two uses),
  `collectorCode` is missing from `MCCFinancial` (two uses), and
  `disabled` is not present on `HTMLElement | SVGElement` (two uses) in the
  Collector E2E test. These files were not changed here; a clean baseline
  typecheck was not available, so these diagnostics are not classified as
  pre-existing.
- No production database was accessed and no migration was applied. Persistent
  PostgreSQL behavior, actual deployed schema, API authorization, and
  cross-MCC integration remain unverified.
- Apply migration 035 only to an isolated test database; verify migration 034
  compatibility, constraints/indexes/RLS, execution, and a documented recovery
  path. Do not apply it to production without approval.
- Exercise Manager draft/save/reopen/finalize using persistent rows and API
  responses; verify farmer add/edit/deactivate/reactivate/transfer behavior and
  old-period assignment snapshots.
- Test unauthorized account types and cross-MCC requests against the live API.
- Verify persisted PDF/Excel files, monthly consolidation, and reports against
  the supplied DocScanner PDF. Current exports are register-specific but are not
  certified as matching the missing reference layout.
- Capture Manager desktop/mobile, farmer entry/edit, roster, finalized-register,
  and export-action screenshots.
- Resolve the six TypeScript diagnostics and rerun `npx tsc --noEmit`.
- Verify test-generated MCC report fixture changes before accepting them.
