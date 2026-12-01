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
- The Manager can finalize a saved, complete draft. Finalization checks the
  period-end roster, records the Manager identity and timestamp, and stores an
  immutable snapshot. Ordinary edits to finalized registers are rejected.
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

## Persistence and security

Migration `035_mcc_mode_b_period_register.sql` defines effective-dated farmer
assignments, MCC-owned registers, and farmer entries. Composite owner-scoped
foreign keys enforce MCC ownership; direct deletion of roster entities or
registers with historical references is restricted. RLS is enabled with
deny-by-default policies for `anon` and `authenticated`, and table privileges
are granted to `service_role`.

The application routes require a `COLLECTION_CENTER` account and scope register
reads/writes by the authenticated MCC owner. Draft saves and finalization
require an expected version. Finalization verifies that persisted entries match
the roster effective on the period end date. The code review and mocked tests
are not substitutes for PostgreSQL execution or live cross-tenant API tests.

## Verification still required

- Latest local regression run: 63 tests passed across Mode B, MCC system,
  large-reporting, Collector, database-security, and migration-smoke suites.
- `npm run build` passed, and `git diff --check` passed. `npx tsc --noEmit`
  remains blocked by six errors in existing farmer/financial types and the
  Collector E2E test; the production build skips type validation.
- The Mode B monthly PDF test confirms the finalized/not-finalized period
  status is rendered. The PDF.js font-data warnings do not fail the test.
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
- Run existing Mode A and Collector regression suites, the production build,
  and `git diff --check`.
