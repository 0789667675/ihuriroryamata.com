-- Migration 034: MCC Accounting System
-- Dedicated, isolated tables for MCC / Collection Center organization accounting,
-- supporting Mode A (Collector-Only Payroll) and Mode B (Collector Payroll with Optional Farmer Accounting).

-- 1. MCC Organization Settings
CREATE TABLE IF NOT EXISTS public.mcc_organization_settings (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  accounting_mode VARCHAR(20) NOT NULL DEFAULT 'MODE_A', -- 'MODE_A' or 'MODE_B'
  farmer_accounting_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  org_name VARCHAR(255),
  org_code VARCHAR(100),
  district VARCHAR(100),
  sector VARCHAR(100),
  phone VARCHAR(50),
  email VARCHAR(255),
  bank_name VARCHAR(100),
  bank_account VARCHAR(100),
  manager_name VARCHAR(255),
  base_milk_price NUMERIC(10,2) NOT NULL DEFAULT 400.00,
  additional_rate NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  transport_rate NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  deduction_categories JSONB NOT NULL DEFAULT '["Veti", "Ibyatsi/Feed", "Advance", "Umugabane", "Mituelle", "Other"]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mcc_settings_owner ON public.mcc_organization_settings(owner_user_id);

-- 2. MCC Collectors (Independent roster for MCC organization)
CREATE TABLE IF NOT EXISTS public.mcc_collectors (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  collector_code VARCHAR(50) NOT NULL,
  name VARCHAR(255) NOT NULL,
  national_id VARCHAR(50),
  phone VARCHAR(50),
  bank_name VARCHAR(100),
  account_number VARCHAR(100),
  location VARCHAR(255),
  custom_price_per_liter NUMERIC(10,2),
  custom_additional_rate NUMERIC(10,2),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_mcc_collector_code UNIQUE (owner_user_id, collector_code)
);

CREATE INDEX IF NOT EXISTS idx_mcc_collectors_owner ON public.mcc_collectors(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_mcc_collectors_status ON public.mcc_collectors(owner_user_id, status);

-- 3. MCC Farmers (Optional farmers registered under MCC collectors)
CREATE TABLE IF NOT EXISTS public.mcc_farmers (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mcc_collector_id BIGINT NOT NULL REFERENCES public.mcc_collectors(id) ON DELETE CASCADE,
  farmer_code VARCHAR(50),
  name VARCHAR(255) NOT NULL,
  national_id VARCHAR(50),
  phone VARCHAR(50),
  bank_name VARCHAR(100),
  account_number VARCHAR(100),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_mcc_farmer_name UNIQUE (owner_user_id, mcc_collector_id, name)
);

CREATE INDEX IF NOT EXISTS idx_mcc_farmers_owner ON public.mcc_farmers(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_mcc_farmers_collector ON public.mcc_farmers(mcc_collector_id);

-- 4. MCC Daily Milk Records
CREATE TABLE IF NOT EXISTS public.mcc_daily_milk_records (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mcc_collector_id BIGINT NOT NULL REFERENCES public.mcc_collectors(id) ON DELETE CASCADE,
  mcc_farmer_id BIGINT REFERENCES public.mcc_farmers(id) ON DELETE SET NULL,
  record_date DATE NOT NULL,
  morning_liters NUMERIC(12,2) NOT NULL DEFAULT 0,
  evening_liters NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_liters NUMERIC(12,2) NOT NULL DEFAULT 0,
  price_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0,
  additional_rate NUMERIC(10,2) NOT NULL DEFAULT 0,
  gross_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  deductions_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  adjustments_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'valid',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mcc_milk_owner_date ON public.mcc_daily_milk_records(owner_user_id, record_date);
CREATE INDEX IF NOT EXISTS idx_mcc_milk_collector ON public.mcc_daily_milk_records(mcc_collector_id, record_date);
CREATE INDEX IF NOT EXISTS idx_mcc_milk_farmer ON public.mcc_daily_milk_records(mcc_farmer_id, record_date);

-- 5. MCC Financial Records (Deductions, inputs, advances, shares)
CREATE TABLE IF NOT EXISTS public.mcc_financial_records (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mcc_collector_id BIGINT NOT NULL REFERENCES public.mcc_collectors(id) ON DELETE CASCADE,
  mcc_farmer_id BIGINT REFERENCES public.mcc_farmers(id) ON DELETE SET NULL,
  record_date DATE NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  category VARCHAR(100) NOT NULL,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mcc_fin_owner_date ON public.mcc_financial_records(owner_user_id, record_date);
CREATE INDEX IF NOT EXISTS idx_mcc_fin_collector ON public.mcc_financial_records(mcc_collector_id, period_start, period_end);

-- 6. MCC Accounting Periods (15-Day Ukwezi & Monthly Consolidations)
CREATE TABLE IF NOT EXISTS public.mcc_accounting_periods (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  period_type VARCHAR(20) NOT NULL, -- 'first-half', 'second-half', 'monthly'
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Draft', -- 'Draft', 'Under review', 'Approved', 'Partially paid', 'Paid'
  approved_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  snapshot_data JSONB,
  total_volume NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_gross NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_deductions NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_net NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_mcc_period UNIQUE (owner_user_id, period_type, year, month, start_date)
);

CREATE INDEX IF NOT EXISTS idx_mcc_periods_owner ON public.mcc_accounting_periods(owner_user_id, year, month);

-- 7. MCC Collector Payroll Records (Individual payroll statements per collector)
CREATE TABLE IF NOT EXISTS public.mcc_collector_payroll_records (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  period_id BIGINT NOT NULL REFERENCES public.mcc_accounting_periods(id) ON DELETE CASCADE,
  mcc_collector_id BIGINT NOT NULL REFERENCES public.mcc_collectors(id) ON DELETE CASCADE,
  morning_liters NUMERIC(12,2) NOT NULL DEFAULT 0,
  evening_liters NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_liters NUMERIC(12,2) NOT NULL DEFAULT 0,
  price_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0,
  additional_rate NUMERIC(10,2) NOT NULL DEFAULT 0,
  gross_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  deductions_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
  remaining_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'Draft',
  payment_method VARCHAR(50),
  payment_reference VARCHAR(100),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_mcc_payroll_collector UNIQUE (period_id, mcc_collector_id)
);

CREATE INDEX IF NOT EXISTS idx_mcc_payroll_owner ON public.mcc_collector_payroll_records(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_mcc_payroll_collector ON public.mcc_collector_payroll_records(mcc_collector_id);

-- 8. MCC Audit Logs
CREATE TABLE IF NOT EXISTS public.mcc_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  actor_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  entity_type VARCHAR(50) NOT NULL,
  entity_id BIGINT NOT NULL,
  action VARCHAR(50) NOT NULL,
  reason TEXT,
  previous_data JSONB,
  new_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mcc_audit_owner ON public.mcc_audit_logs(owner_user_id, created_at DESC);

-- Enable RLS on all MCC tables
ALTER TABLE public.mcc_organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcc_collectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcc_farmers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcc_daily_milk_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcc_financial_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcc_accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcc_collector_payroll_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcc_audit_logs ENABLE ROW LEVEL SECURITY;

-- Deny all direct anon/authenticated access (access strictly through secure backend API)
DROP POLICY IF EXISTS mcc_settings_deny ON public.mcc_organization_settings;
CREATE POLICY mcc_settings_deny ON public.mcc_organization_settings AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS mcc_collectors_deny ON public.mcc_collectors;
CREATE POLICY mcc_collectors_deny ON public.mcc_collectors AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS mcc_farmers_deny ON public.mcc_farmers;
CREATE POLICY mcc_farmers_deny ON public.mcc_farmers AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS mcc_milk_deny ON public.mcc_daily_milk_records;
CREATE POLICY mcc_milk_deny ON public.mcc_daily_milk_records AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS mcc_financials_deny ON public.mcc_financial_records;
CREATE POLICY mcc_financials_deny ON public.mcc_financial_records AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS mcc_periods_deny ON public.mcc_accounting_periods;
CREATE POLICY mcc_periods_deny ON public.mcc_accounting_periods AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS mcc_payroll_deny ON public.mcc_collector_payroll_records;
CREATE POLICY mcc_payroll_deny ON public.mcc_collector_payroll_records AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS mcc_audit_deny ON public.mcc_audit_logs;
CREATE POLICY mcc_audit_deny ON public.mcc_audit_logs AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Revoke permissions from public roles
REVOKE ALL ON public.mcc_organization_settings FROM anon, authenticated;
REVOKE ALL ON public.mcc_collectors FROM anon, authenticated;
REVOKE ALL ON public.mcc_farmers FROM anon, authenticated;
REVOKE ALL ON public.mcc_daily_milk_records FROM anon, authenticated;
REVOKE ALL ON public.mcc_financial_records FROM anon, authenticated;
REVOKE ALL ON public.mcc_accounting_periods FROM anon, authenticated;
REVOKE ALL ON public.mcc_collector_payroll_records FROM anon, authenticated;
REVOKE ALL ON public.mcc_audit_logs FROM anon, authenticated;

-- Grant least-privilege server access to service_role
GRANT ALL ON public.mcc_organization_settings TO service_role;
GRANT ALL ON public.mcc_collectors TO service_role;
GRANT ALL ON public.mcc_farmers TO service_role;
GRANT ALL ON public.mcc_daily_milk_records TO service_role;
GRANT ALL ON public.mcc_financial_records TO service_role;
GRANT ALL ON public.mcc_accounting_periods TO service_role;
GRANT ALL ON public.mcc_collector_payroll_records TO service_role;
GRANT ALL ON public.mcc_audit_logs TO service_role;
