# Migration 034 history reconciliation

## Status

**Unresolved schema/ledger drift. Do not rerun migration 034 or apply migration
035 until the database owner reconciles this discrepancy.**

Read-only production inspection found all eight tables defined by
`034_mcc_accounting_system.sql`, while `supabase_migrations.schema_migrations`
contains 33 rows and ends at version `033`. It has no `034` or `035` entry.
The three 034 tables directly referenced by migration 035 have the expected
columns, keys, indexes, RLS, and grants. This establishes that the schema exists,
but does not establish how or when it was created.

Repository evidence:

- Git records the addition of migration 034 in commit `05a1361` on 2026-11-26.
  A source commit is not evidence that the file was applied.
- The migration README says migrations use a manually managed approved process
  and that this repository has no Supabase CLI configuration or automated
  migration-generation script.
- No repository deployment workflow or GitHub Actions workflow/run was found.
- No available deployment ticket, SQL Editor history, or platform operation
  record was available for inspection.

Therefore the exact mechanism—manual SQL, another deployment process, or an
incomplete ledger—cannot be proven from available records. The production
ledger is incomplete relative to the live schema.

## Reconciliation procedure

1. Preserve the current read-only catalog evidence, migration ledger output,
   034 source, and the change-control reference. Do not alter production while
   investigating.
2. Ask the production database owner to search Supabase SQL Editor history,
   platform operation/audit logs, DBA change tickets, backup/restore records,
   and any external deployment system for an execution record for migration
   034. Compare the recorded SQL/checksum with the repository file.
3. Have the owner compare the complete live 034 schema against the source:
   relations, columns, constraints, indexes, RLS policies, ACLs, and sequences.
   Record any drift. Do not use a rerun of 034 as a schema repair.
4. If authoritative evidence confirms 034 was applied but the ledger entry was
   omitted, use the organization’s approved migration-tool reconciliation or
   repair operation, with database-owner approval and an auditable change
   record. Supabase CLI supports `supabase migration repair 034 --status applied
   --remote` for this supported reconciliation, but the CLI is not installed or
   configured in this repository and is not established by its manual runbook.
   Use that command only if the database owner approves the CLI process from a
   separately controlled checkout. Do not issue an ad-hoc `INSERT` or otherwise
   manually edit the production ledger.
5. If execution cannot be established, stop and escalate to the production
   database owner/Supabase administrator to define an approved reconciliation.
   Do not guess, replay 034, or mark it applied without evidence and approval.
6. After approved reconciliation, use read-only verification to confirm the
   ledger records 034 exactly once and the live schema matches the migration.
   Save the evidence with the change record.
7. Only then resume migration 035 readiness review using
   [mcc-mode-b-migration-035-runbook.md](./mcc-mode-b-migration-035-runbook.md),
   including isolated backup/restore rehearsal. The corrected migration does
   not backfill farmer assignments; the MCC Manager must explicitly activate
   the Mode B roster, and no farmer-creation date may be treated as assignment
   history.

This procedure does not authorize a production ledger change or any migration.
