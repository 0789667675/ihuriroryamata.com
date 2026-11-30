# MCC MODE B Farmer Period Register - Backend Blocker

## Status

BLOCKED for actual Mode B finalization.

The organization setting for `MODE_B` exists and is scoped per MCC owner. The legacy
MCC period approval endpoint currently freezes collector-period accounting and is
therefore unsafe for Mode B because it represents only a single approval.

## Implemented Safety Guard

`mccService.approvePeriod` now rejects a Mode B period with
`MCC_MODE_B_DUAL_APPROVAL_REQUIRED` (HTTP 409). The MCC Ukwezi interface hides the
legacy approve action in Mode B and displays a backend-workflow warning instead.

This prevents a single MCC action from falsely finalizing a Mode B farmer schedule.
It does not claim that the missing register workflow is implemented.

## Missing Backend Data

A backward-compatible implementation requires these records:

- `mcc_farmer_period_register`
  - `period_id`
  - `owner_user_id`
  - `mcc_collector_id`
  - `mcc_farmer_id`
  - eligibility and exclusion status
  - period milk quantity and applicable price
  - gross amount and supported adjustments
  - Igipande, Avance, Ibindi, opening debt, new debt, debt repayment,
    remaining debt, and remaining balance
  - Ejoheza amount using the existing 50 RWF per valid litre rule
  - net payable and payment routing details
  - remarks
  - draft, reviewed, and finalized status
  - created and updated timestamps
- `mcc_farmer_period_register_approvals`
  - `register_id`
  - `approval_role` (`COLLECTOR` or `MANAGER`)
  - `approver_user_id`
  - `approved_at`
  - invalidation timestamp and reason
- An approval snapshot or immutable finalized snapshot for every successful report.

The existing `mcc_accounting_periods` table does not record the two required
approvals, the complete farmer schedule, or per-row approval invalidation.

## Required API Contracts

The smallest compatible implementation should add, not replace, existing routes:

- `GET /api/mcc/farmer-period-register`
- `PUT /api/mcc/farmer-period-register`
- `POST /api/mcc/farmer-period-register/collector-confirm`
- `POST /api/mcc/farmer-period-register/manager-confirm`
- `POST /api/mcc/farmer-period-register/finalize`

The existing period summary and PDF/Excel routes must accept the finalized
register snapshot and use the same authoritative eligibility function for all
printed schedules.

## Authorization and Edit Rules

- Only the Manager may create and edit the MCC-managed register.
- Only the Collector assigned to the period may submit the Collector confirmation.
- Only the MCC Manager may submit the Manager confirmation.
- Finalization requires both confirmations and a valid complete eligible-farmer
  list.
- Editing any row or eligibility data after confirmation invalidates only the
  affected approval and requires reconfirmation.
- Historical finalized snapshots must remain unchanged when current settings or
  eligibility rules change.

## Eligibility

Eligibility must continue to come from authoritative backend rules, not a
frontend-only filter. Eligible farmers with zero litres must remain in the
schedule. Ineligible and excluded farmers must not print. Same-MCC, same-period,
and same-Collector scopes must be enforced on every read and write.
