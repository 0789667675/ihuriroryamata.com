-- Migration 035: MCC Mode B effective farmer assignments and period registers
-- Apply the complete file once in a single transaction using the approved
-- Supabase migration process. It intentionally fails closed on partial state.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'mcc_farmer_assignments',
        'mcc_farmer_period_registers',
        'mcc_farmer_period_register_entries',
        'uq_mcc_farmer_assignment_active',
        'idx_mcc_farmer_assignments_farmer',
        'idx_mcc_farmer_assignments_collector_period',
        'idx_mcc_farmer_register_entries_owner',
        'idx_mcc_farmer_register_entries_farmer',
        'mcc_farmer_assignments_id_seq',
        'mcc_farmer_period_registers_id_seq',
        'mcc_farmer_period_register_entries_id_seq'
      )
  ) OR EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class tbl ON tbl.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = tbl.relnamespace
    WHERE n.nspname = 'public'
      AND con.conname IN (
      'uq_mcc_collectors_owner_id',
      'uq_mcc_farmers_owner_id',
      'uq_mcc_accounting_periods_owner_id',
      'fk_mcc_farmer_assignments_collector_owner',
      'fk_mcc_farmer_assignments_farmer_owner',
      'uq_mcc_farmer_register_period_collector',
      'chk_mcc_farmer_register_period',
      'uq_mcc_farmer_register_owner_id',
      'uq_mcc_farmer_register_owner_id_collector',
      'fk_mcc_farmer_register_collector_owner',
      'fk_mcc_farmer_register_period_owner',
      'uq_mcc_farmer_register_entry',
      'fk_mcc_farmer_entry_register_owner',
      'fk_mcc_farmer_entry_collector_owner',
      'fk_mcc_farmer_entry_farmer_owner'
    )
  ) OR EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'mcc_organization_settings'
      AND column_name = 'mode_b_activated_at'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'Migration 035 objects already exist or are partially applied; inspect and recover before proceeding. Do not rerun this migration.';
  END IF;
END;
$$;

ALTER TABLE public.mcc_organization_settings
  ADD COLUMN mode_b_activated_at DATE;

COMMENT ON COLUMN public.mcc_organization_settings.mode_b_activated_at IS
  'Kigali-local date when the MCC Manager explicitly activates the Mode B farmer roster. NULL means activation is not recorded; never infer it from farmer creation dates.';

ALTER TABLE public.mcc_collectors
  ADD CONSTRAINT uq_mcc_collectors_owner_id UNIQUE (owner_user_id, id);

ALTER TABLE public.mcc_farmers
  ADD CONSTRAINT uq_mcc_farmers_owner_id UNIQUE (owner_user_id, id);

ALTER TABLE public.mcc_accounting_periods
  ADD CONSTRAINT uq_mcc_accounting_periods_owner_id UNIQUE (owner_user_id, id);

CREATE TABLE public.mcc_farmer_assignments (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mcc_collector_id BIGINT NOT NULL REFERENCES public.mcc_collectors(id) ON DELETE RESTRICT,
  mcc_farmer_id BIGINT NOT NULL REFERENCES public.mcc_farmers(id) ON DELETE RESTRICT,
  effective_start DATE NOT NULL,
  effective_end DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (effective_end IS NULL OR effective_end >= effective_start)
);

ALTER TABLE public.mcc_farmer_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY mcc_farmer_assignments_deny
  ON public.mcc_farmer_assignments AS RESTRICTIVE FOR ALL
  TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON public.mcc_farmer_assignments FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.mcc_farmer_assignments_id_seq FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.mcc_farmer_assignments
  ADD CONSTRAINT fk_mcc_farmer_assignments_collector_owner
    FOREIGN KEY (owner_user_id, mcc_collector_id)
      REFERENCES public.mcc_collectors(owner_user_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_mcc_farmer_assignments_farmer_owner
    FOREIGN KEY (owner_user_id, mcc_farmer_id)
      REFERENCES public.mcc_farmers(owner_user_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX uq_mcc_farmer_assignment_active
  ON public.mcc_farmer_assignments(owner_user_id, mcc_farmer_id)
  WHERE status = 'active' AND effective_end IS NULL;

CREATE INDEX idx_mcc_farmer_assignments_farmer
  ON public.mcc_farmer_assignments(owner_user_id, mcc_farmer_id, effective_start DESC);
CREATE INDEX idx_mcc_farmer_assignments_collector_period
  ON public.mcc_farmer_assignments(owner_user_id, mcc_collector_id, effective_start, effective_end);

-- Assignments are created by the MCC Manager activation transaction using
-- mode_b_activated_at. Migration-time farmer.created_at backfill is prohibited.
CREATE TABLE public.mcc_farmer_period_registers (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  period_id BIGINT REFERENCES public.mcc_accounting_periods(id) ON DELETE RESTRICT,
  mcc_collector_id BIGINT NOT NULL REFERENCES public.mcc_collectors(id) ON DELETE RESTRICT,
  period_type VARCHAR(20) NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'Draft',
  version INTEGER NOT NULL DEFAULT 1,
  finalized_at TIMESTAMPTZ,
  finalized_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  snapshot_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_mcc_farmer_register_period_collector
    UNIQUE (owner_user_id, mcc_collector_id, period_type, year, month),
  CONSTRAINT chk_mcc_farmer_register_period
    CHECK (period_type IN ('first-half', 'second-half')),
  CHECK (month BETWEEN 1 AND 12),
  CHECK (start_date <= end_date),
  CHECK (EXTRACT(YEAR FROM start_date) = year AND EXTRACT(MONTH FROM start_date) = month),
  CHECK (EXTRACT(YEAR FROM end_date) = year AND EXTRACT(MONTH FROM end_date) = month),
  CHECK (
    (period_type = 'first-half' AND EXTRACT(DAY FROM start_date) = 1 AND EXTRACT(DAY FROM end_date) = 15)
    OR
    (period_type = 'second-half' AND EXTRACT(DAY FROM start_date) = 16
      AND end_date = (date_trunc('month', start_date) + INTERVAL '1 month' - INTERVAL '1 day')::date)
  ),
  CHECK (status IN ('Draft', 'Finalized'))
);

ALTER TABLE public.mcc_farmer_period_registers ENABLE ROW LEVEL SECURITY;
CREATE POLICY mcc_farmer_registers_deny
  ON public.mcc_farmer_period_registers AS RESTRICTIVE FOR ALL
  TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON public.mcc_farmer_period_registers FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.mcc_farmer_period_registers_id_seq FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.mcc_farmer_period_registers
  ADD CONSTRAINT uq_mcc_farmer_register_owner_id UNIQUE (owner_user_id, id),
  ADD CONSTRAINT uq_mcc_farmer_register_owner_id_collector UNIQUE (owner_user_id, id, mcc_collector_id),
  ADD CONSTRAINT fk_mcc_farmer_register_collector_owner
    FOREIGN KEY (owner_user_id, mcc_collector_id)
    REFERENCES public.mcc_collectors(owner_user_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_mcc_farmer_register_period_owner
    FOREIGN KEY (owner_user_id, period_id)
    REFERENCES public.mcc_accounting_periods(owner_user_id, id) ON DELETE RESTRICT;

CREATE TABLE public.mcc_farmer_period_register_entries (
  id BIGSERIAL PRIMARY KEY,
  register_id BIGINT NOT NULL REFERENCES public.mcc_farmer_period_registers(id) ON DELETE RESTRICT,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mcc_collector_id BIGINT NOT NULL REFERENCES public.mcc_collectors(id) ON DELETE RESTRICT,
  mcc_farmer_id BIGINT NOT NULL REFERENCES public.mcc_farmers(id) ON DELETE RESTRICT,
  farmer_code VARCHAR(50),
  farmer_name VARCHAR(255) NOT NULL,
  national_id VARCHAR(50),
  phone VARCHAR(50),
  bank_name VARCHAR(100),
  account_number VARCHAR(100),
  milk_quantity NUMERIC(12,2) NOT NULL DEFAULT 0,
  milk_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  gross_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  adjustments NUMERIC(12,2) NOT NULL DEFAULT 0,
  igipande NUMERIC(12,2) NOT NULL DEFAULT 0,
  avance NUMERIC(12,2) NOT NULL DEFAULT 0,
  ibindi NUMERIC(12,2) NOT NULL DEFAULT 0,
  opening_debt NUMERIC(12,2) NOT NULL DEFAULT 0,
  new_debt NUMERIC(12,2) NOT NULL DEFAULT 0,
  carry_forward_unpaid NUMERIC(12,2) NOT NULL DEFAULT 0,
  debt_repayment NUMERIC(12,2) NOT NULL DEFAULT 0,
  remaining_debt NUMERIC(12,2) NOT NULL DEFAULT 0,
  ejoheza NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_payable NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(50),
  payment_reference VARCHAR(100),
  remarks TEXT,
  eligibility_status VARCHAR(20) NOT NULL DEFAULT 'eligible',
  exclusion_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_mcc_farmer_register_entry UNIQUE (register_id, mcc_farmer_id),
  CHECK (milk_quantity >= 0),
  CHECK (milk_price >= 0),
  CHECK (gross_amount >= 0),
  CHECK (adjustments >= 0),
  CHECK (igipande >= 0 AND avance >= 0 AND ibindi >= 0),
  CHECK (opening_debt >= 0 AND new_debt >= 0 AND carry_forward_unpaid >= 0),
  CHECK (debt_repayment >= 0 AND remaining_debt >= 0 AND ejoheza >= 0),
  CHECK (eligibility_status = 'eligible')
);

ALTER TABLE public.mcc_farmer_period_register_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY mcc_farmer_register_entries_deny
  ON public.mcc_farmer_period_register_entries AS RESTRICTIVE FOR ALL
  TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON public.mcc_farmer_period_register_entries FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.mcc_farmer_period_register_entries_id_seq FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE public.mcc_farmer_period_register_entries
  ADD CONSTRAINT fk_mcc_farmer_entry_register_owner
    FOREIGN KEY (owner_user_id, register_id, mcc_collector_id)
    REFERENCES public.mcc_farmer_period_registers(owner_user_id, id, mcc_collector_id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_mcc_farmer_entry_collector_owner
    FOREIGN KEY (owner_user_id, mcc_collector_id)
    REFERENCES public.mcc_collectors(owner_user_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_mcc_farmer_entry_farmer_owner
    FOREIGN KEY (owner_user_id, mcc_farmer_id)
    REFERENCES public.mcc_farmers(owner_user_id, id) ON DELETE RESTRICT;

CREATE INDEX idx_mcc_farmer_register_entries_owner
  ON public.mcc_farmer_period_register_entries(owner_user_id, register_id);
CREATE INDEX idx_mcc_farmer_register_entries_farmer
  ON public.mcc_farmer_period_register_entries(mcc_farmer_id, register_id);
