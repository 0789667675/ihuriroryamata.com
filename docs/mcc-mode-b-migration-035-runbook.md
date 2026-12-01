# MCC Mode B migration 035 runbook

## Status

| Item | Status | Evidence / remaining work |
|---|---|---|
| Corrected migration source | IMPLEMENTED_UNVERIFIED | Adds an explicit Kigali-local Mode B activation date, effective-dated assignments and tenant-scoped registers; no historical assignment backfill. SQL has not been executed. |
| Manager activation and assignment seeding code | IMPLEMENTED_UNVERIFIED | Explicit activation is transactional and uses the Kigali date; focused code tests pass, but persistent Supabase records have not been tested. |
| Migration 034 history reconciliation | REVIEW_REQUIRED | Production has the 034 schema but its migration ledger ends at 033. Cause is unproven; follow [migration-034-history-reconciliation.md](./migration-034-history-reconciliation.md). |
| Mode A and Collector regression | IMPLEMENTED_UNVERIFIED | MCC/Collector test suites pass; a live persistent-record regression remains part of the blocked isolated-project test. |
| Transfer occurring inside a 15-day period | REVIEW_REQUIRED | Current eligibility queries use the assignment effective on period end, so the entire period total is grouped under that Collector. Confirm this policy; the workflow stores one total and does not split it by transfer date. |
| Isolated Supabase execution and rollback test | BLOCKED | No isolated Supabase project/restored snapshot or safe test connection is available. Production is not a test target. |
| Production backup/restore readiness | BLOCKED | Backup/PITR configuration and a restore rehearsal have not been verified. |
| Production application | BLOCKED | Not approved or performed. Do not apply 035 until all gates below pass and explicit production approval is recorded. |

## Supabase backup/PITR capability findings

Supabase's current [database backup documentation](https://supabase.com/docs/guides/platform/backups)
states that Pro, Team, and Enterprise projects receive daily backups, with
documented retention of 7, 14, and up to 30 days respectively. PITR is an
add-on on those plans; the documentation describes WAL archival at up to
two-minute intervals and supports restoring to a new project. A restore into
the current project replaces its current database state and makes the project
temporarily inaccessible. Database backups do not include Storage API objects.

These are platform capabilities, **not verification of this project's
configuration**. The project plan, current backup availability, PITR enablement,
retention period, latest recovery point, and new-project restore permissions
could not be inspected from the available workspace. No backup was created,
restored, or changed.

Before approving production execution, the database owner must inspect the
project's Dashboard under **Database → Backups** and **Point in Time**, record
the active recovery mode/window and latest usable recovery point in the
restricted change record, and perform a restore to a separate isolated project.
Verify that restored project can run the read-only catalog and baseline queries
below. Do not test by restoring over production. If PITR is unavailable, confirm
the latest daily backup and use the supported restore-to-new-project path; if
neither yields an isolated usable copy, keep migration testing blocked.

## Corrected assignment behavior

Migration 035 adds nullable `mcc_organization_settings.mode_b_activated_at`.
It does not set that date for existing Mode B organizations, inspect farmer
creation dates, or insert assignments. The existing production Mode B row has
no reliable activation date in available evidence, so it remains `NULL` after
the migration. The MCC Manager must explicitly confirm activation; the
application records the current `Africa/Kigali` date and seeds only the active
roster's current collector relationships in the same transaction. Later roster
changes use effective dates and cannot predate activation. This avoids
fabricating historical assignment eligibility.

The current register eligibility query checks the assignment in effect on the
period's final date. Therefore, a transfer effective inside a completed
15-day period groups that farmer's single period-total entry under the Collector
assigned on the period end date; it does not split the total. The supplied
business requirements do not explicitly settle that edge case. The MCC owner
must approve this attribution rule, or specify an alternative, before accepting
in-period transfer cases.

The migration is intentionally one-shot. Its preflight guard stops if any
target relation, sequence, index, constraint, or activation column already
exists. `IF NOT EXISTS` is not used as a substitute for partial-state recovery.
Run the complete file through a migration runner that executes each migration
atomically. Do not retry after an error until the transaction outcome and live
catalog have been inspected.

## Required gates before any production execution

1. Reconcile 034 under the documented, owner-approved procedure. Never replay
   034 or manually insert/update the production migration ledger.
2. Obtain an isolated Supabase project or isolated restored production snapshot.
   Verify project reference, host, and database name before connecting. Do not
   use production credentials as a test target.
3. Take a recoverable production backup/snapshot immediately before any
   approved production change. Confirm the snapshot is complete and its
   retention/PITR window covers the change. Restore it to a separate project
   and prove that the restore is usable; a successful snapshot request alone
   is insufficient.
4. Record baseline counts and aggregate totals for the existing MCC daily
   milk, collector payroll, and financial tables using the queries below. Store
   the output in the restricted change record, not in public logs.
5. Apply the exact migration once to the isolated restore. Verify schema,
   owner-scoped foreign keys, RLS, ACLs, sequence access, and data invariants.
   Verify existing daily milk/payroll/financial counts and totals are unchanged.
6. In the isolated application, explicitly activate the roster. Confirm every
   initially seeded active farmer assignment starts on the recorded activation
   date; confirm no date before activation exists and the new register tables
   were empty before activation.
7. Test a future transfer, historical-period eligibility, tenant separation,
   and a deliberate failure inside a transaction followed by rollback. Check
   that a failed attempt leaves no 035 relations, constraints, or column behind.
8. Re-run the regression suites/build listed in the verification section.
   Review results with the database owner and application owner.
9. After separate explicit production approval, verify the linked project and
   migration plan contain **only 035**. If the CLI reports 034 or any other
   migration as pending, stop. Do not use `--include-all` to bypass the ledger
   discrepancy.
10. If the database owner approves Supabase CLI as the migration runner, use
    this command sequence only after the gates above and separate production
    authorization:

    ```powershell
    supabase link --project-ref $env:SUPABASE_PRODUCTION_PROJECT_REF
    supabase migration list --remote
    # Only after authoritative evidence proves 034 was applied and the owner
    # approves a supported migration-history repair:
    supabase migration repair 034 --status applied --remote
    supabase migration list --remote
    supabase db push --remote --dry-run
    # Stop unless the dry-run lists only 035_mcc_mode_b_period_register.sql.
    # Run only with explicit production approval:
    supabase db push --remote
    supabase migration list --remote
    ```

    The `migration repair` line is not a schema migration; it changes remote
    migration history and is prohibited unless the investigation proves 034
    already exists exactly as recorded in source, and the database owner
    authorizes the supported repair. Do not execute it now. If evidence remains
    inconclusive, stop without repairing the ledger. The repository's documented
    workflow is owner-managed/manual; it has no configured Supabase CLI project
    or installed CLI. Therefore, the CLI sequence is a **proposed supported
    route**, not a confirmed established production process. The database owner
    must approve the tool and configure/link it from a separate controlled
    checkout before using it. Do not expose passwords, access tokens, connection
    strings, farmer details, or production row data in command output or this
    report.
11. Preserve the runner output and transaction outcome in the restricted
    change record, then run all post-migration checks below.

No isolated Supabase project, production snapshot restore, or test database is
currently available to satisfy gates 2–8.

The repository does not currently have a Supabase CLI project configuration,
and no CLI migration execution was attempted. The command sequence above is a
conditional owner procedure, not evidence that the CLI plan or its transaction
behavior has been verified for this repository.

## Pre/post-migration data baseline

Run on the isolated restore before migration and immediately after successful
migration, before activating the Mode B roster. The outputs contain only
aggregate values. Compare each row exactly; all values must remain unchanged.

```sql
SELECT 'mcc_daily_milk_records' AS table_name,
       COUNT(*) AS row_count,
       COALESCE(SUM(total_liters), 0) AS liters,
       COALESCE(SUM(gross_amount), 0) AS gross,
       COALESCE(SUM(deductions_amount), 0) AS deductions,
       COALESCE(SUM(net_amount), 0) AS net
FROM public.mcc_daily_milk_records
UNION ALL
SELECT 'mcc_collector_payroll_records',
       COUNT(*),
       COALESCE(SUM(total_liters), 0),
       COALESCE(SUM(gross_amount), 0),
       COALESCE(SUM(deductions_amount), 0),
       COALESCE(SUM(net_amount), 0)
FROM public.mcc_collector_payroll_records
UNION ALL
SELECT 'mcc_financial_records',
       COUNT(*),
       0,
       COALESCE(SUM(amount), 0),
       0,
       0
FROM public.mcc_financial_records;
```

Keep the baseline private and compare it in the change record. Do not use
farmer names, phone numbers, national IDs, or bank details as verification
output.

## Read-only post-migration verification SQL

### Relations, column, and constraints

```sql
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    table_name IN (
      'mcc_farmer_assignments',
      'mcc_farmer_period_registers',
      'mcc_farmer_period_register_entries'
    )
    OR (table_name = 'mcc_organization_settings'
        AND column_name = 'mode_b_activated_at')
  )
ORDER BY table_name, ordinal_position;

SELECT rel.relname AS table_name,
       con.conname,
       con.contype,
       con.convalidated,
       pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_namespace ns ON ns.oid = rel.relnamespace
WHERE ns.nspname = 'public'
  AND rel.relname IN (
    'mcc_collectors',
    'mcc_farmers',
    'mcc_accounting_periods',
    'mcc_farmer_assignments',
    'mcc_farmer_period_registers',
    'mcc_farmer_period_register_entries'
  )
ORDER BY rel.relname, con.conname;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
    'mcc_farmer_assignments',
    'mcc_farmer_period_registers',
    'mcc_farmer_period_register_entries'
  )
ORDER BY tablename, indexname;
```

Confirm all expected foreign keys are validated and include `owner_user_id`
when joining assignments, registers, entries, farmers, collectors, and periods.
Confirm the unique active-assignment index and unique register-per-collector
period key exist.

### RLS, policies, table grants, and sequence grants

```sql
SELECT c.relname AS table_name,
       pg_get_userbyid(c.relowner) AS table_owner,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       p.polname AS policy_name,
       p.polpermissive AS policy_permissive,
       ARRAY(SELECT r.rolname FROM pg_roles r WHERE r.oid = ANY(p.polroles)) AS policy_roles,
       pg_get_expr(p.polqual, p.polrelid) AS using_expression,
       pg_get_expr(p.polwithcheck, p.polrelid) AS check_expression
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_policy p ON p.polrelid = c.oid
WHERE n.nspname = 'public'
  AND c.relname IN (
    'mcc_farmer_assignments',
    'mcc_farmer_period_registers',
    'mcc_farmer_period_register_entries'
  )
ORDER BY c.relname, p.polname;

SELECT c.relname AS sequence_name,
       pg_get_userbyid(c.relowner) AS sequence_owner
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'S'
  AND c.relname IN (
    'mcc_farmer_assignments_id_seq',
    'mcc_farmer_period_registers_id_seq',
    'mcc_farmer_period_register_entries_id_seq'
  )
ORDER BY c.relname;

SELECT t.tgrelid::regclass AS table_name, t.tgname AS trigger_name
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'mcc_farmer_assignments',
    'mcc_farmer_period_registers',
    'mcc_farmer_period_register_entries'
  )
  AND NOT t.tgisinternal
ORDER BY table_name, trigger_name;

SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN (
    'mcc_farmer_assignments',
    'mcc_farmer_period_registers',
    'mcc_farmer_period_register_entries'
  )
ORDER BY table_name, grantee, privilege_type;

SELECT object_name AS sequence_name, grantee, privilege_type
FROM information_schema.role_usage_grants
WHERE object_schema = 'public'
  AND object_name IN (
    'mcc_farmer_assignments_id_seq',
    'mcc_farmer_period_registers_id_seq',
    'mcc_farmer_period_register_entries_id_seq'
  )
ORDER BY sequence_name, grantee, privilege_type;

SELECT
  has_table_privilege('anon', 'public.mcc_farmer_assignments', 'SELECT') AS anon_select,
  has_table_privilege('authenticated', 'public.mcc_farmer_assignments', 'SELECT') AS authenticated_select,
  has_table_privilege('service_role', 'public.mcc_farmer_assignments', 'SELECT') AS service_role_select,
  has_sequence_privilege('anon', 'public.mcc_farmer_assignments_id_seq', 'USAGE') AS anon_sequence_usage,
  has_sequence_privilege('authenticated', 'public.mcc_farmer_assignments_id_seq', 'USAGE') AS authenticated_sequence_usage,
  has_sequence_privilege('service_role', 'public.mcc_farmer_assignments_id_seq', 'USAGE') AS service_role_sequence_usage;
```

Expected: all three Mode B tables have RLS enabled and restrictive deny policies
for `anon`/`authenticated`; no `anon`, `authenticated`, or `service_role`
table/sequence access; the database owner retains access. Repeat the privilege
check for each Mode B table and sequence.

### Empty initial state and explicit activation

Immediately after migration and before Manager activation:

```sql
SELECT
  (SELECT COUNT(*) FROM public.mcc_farmer_assignments) AS assignment_rows,
  (SELECT COUNT(*) FROM public.mcc_farmer_period_registers) AS register_rows,
  (SELECT COUNT(*) FROM public.mcc_farmer_period_register_entries) AS entry_rows,
  (SELECT COUNT(*) FROM public.mcc_organization_settings
   WHERE accounting_mode = 'MODE_B' AND mode_b_activated_at IS NULL)
    AS mode_b_rows_awaiting_explicit_activation;
```

Assignments/registers/entries must be empty in the restored fixture before
application tests. A Mode B row may have a NULL activation date; that is
expected and must not be inferred or backfilled.

After explicit activation through the MCC Manager UI, use aggregate checks:

```sql
SELECT
  COUNT(*) AS assignment_rows,
  COUNT(*) FILTER (
    WHERE a.effective_start < s.mode_b_activated_at
  ) AS assignments_before_activation,
  COUNT(*) FILTER (
    WHERE s.mode_b_activated_at IS NULL
  ) AS assignments_without_activation
FROM public.mcc_farmer_assignments a
JOIN public.mcc_organization_settings s
  ON s.owner_user_id = a.owner_user_id;
```

Both violation counts must be zero. In the isolated fixture, compare assignment
row count with the active farmer roster captured before activation. Test that a
new farmer starts on/after activation, a transfer closes the prior assignment
and starts the next on its approved future effective date, and old period
eligibility remains tied to the historical assignment rather than the current
roster. Use fixture IDs only in private test output.

After an approved production migration, confirm migration 035 is recorded
exactly once after the separately reconciled 034 entry:

```sql
SELECT version, COUNT(*) AS entries
FROM supabase_migrations.schema_migrations
WHERE version IN ('034', '035')
GROUP BY version
ORDER BY version;
```

## Failure, rollback, and recovery

- **Before commit:** the migration runner must roll the entire file back on any
  statement error. On the isolated database, deliberately inject a failure
  before commit, verify transaction rollback removed the added column,
  relations, constraints, indexes, policies, and sequences, then apply the
  unchanged migration once and verify it. Never inject a failure in production.
- **Unclear outcome:** stop. Inspect `pg_stat_activity`/runner result and the
  catalog read-only. Do not rerun. Use the one-shot guard and owner-led
  recovery review to determine whether the transaction committed or rolled
  back.
- **Committed migration with application defect:** do not drop tables or
  truncate records. Prefer a forward-compatible application fix. If a database
  restore is required, restore the verified pre-change snapshot to a separate
  project, compare post-snapshot writes, and have the database owner plan a
  controlled recovery/cutover. Preserve any Mode B records created after the
  snapshot; a blind point-in-time rollback can lose them.
- **Migration ledger:** reconcile 034 only through the approved owner-reviewed
  migration tool process. Do not manually edit production migration history.

## Regression and acceptance evidence

Before any production change, run the focused Mode B test file, all MCC and
Collector tests, the database-security checks, production build, and
`git diff --check`. In the isolated application, verify:

- Mode A and Collector flows continue unchanged.
- Mode B requires an explicit activation date and only groups farmers under
  MCC Collector records; it has no Collector login, submission, or approval
  dependency.
- Separate MCC owners cannot read or modify each other's assignments/registers.
- A completed farmer-period quantity is not imported from daily milk records or
  Collector payroll.
- Failed, stale-version, and finalized-register mutations do not silently
  overwrite financial data.
- Period PDF/Excel files represent persisted register snapshots and do not
  overwrite existing reports.

Local validation completed for this preparation:

- Focused Mode B tests: **9 passed, 0 failed**.
- MCC, Collector, and workspace-navigation regression selection:
  **61 passed, 0 failed**.
- `npm run build`: **passed**. Next.js emitted a non-fatal webpack cache
  `ENOENT` warning and skipped its built-in type validation.
- `git diff --check`: **passed** after the final changes.
- `npx tsc --noEmit`: **failed with six diagnostics** in existing farmer /
  financial UI types and the Collector E2E test. These match the six known
  baseline errors and do not touch the new activation types; resolve them in a
  separate scoped change if a clean TypeScript check is required.
- No migration execution, database-security live check, persistent-record
  workflow, backup, or restore was performed. The configured database is
  production, so it was not used for testing.

Static tests/builds are not database execution evidence. Until an isolated
Supabase restore is available and the application workflow is exercised against
persistent test records, Mode B database behavior remains
`IMPLEMENTED_UNVERIFIED`.
