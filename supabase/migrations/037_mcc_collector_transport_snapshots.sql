BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'mcc_collectors' AND column_name = 'transport_rate_per_liter')
        OR (table_name = 'mcc_farmer_period_registers' AND column_name IN (
          'milk_price_snapshot', 'transport_rate_per_liter_snapshot'
        ))
        OR (table_name = 'mcc_farmer_period_register_entries' AND column_name IN (
          'transport_rate_per_liter', 'transport_amount'
        ))
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'Migration 037 transport snapshot columns already exist or are partially applied; inspect before proceeding.';
  END IF;
END;
$$;

ALTER TABLE public.mcc_collectors
  ADD COLUMN transport_rate_per_liter NUMERIC(10,2)
    CHECK (transport_rate_per_liter IS NULL OR transport_rate_per_liter >= 0);

ALTER TABLE public.mcc_farmer_period_registers
  ADD COLUMN milk_price_snapshot NUMERIC(10,2)
    CHECK (milk_price_snapshot IS NULL OR milk_price_snapshot > 0),
  ADD COLUMN transport_rate_per_liter_snapshot NUMERIC(10,2)
    CHECK (transport_rate_per_liter_snapshot IS NULL OR transport_rate_per_liter_snapshot >= 0);

ALTER TABLE public.mcc_farmer_period_register_entries
  ADD COLUMN transport_rate_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0
    CHECK (transport_rate_per_liter >= 0),
  ADD COLUMN transport_amount NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (transport_amount >= 0);

COMMENT ON COLUMN public.mcc_collectors.transport_rate_per_liter IS
  'MCC Manager configured RWF/L transport charge rate for this Collector. NULL means not configured; zero is an explicit no-charge rate.';
COMMENT ON COLUMN public.mcc_farmer_period_registers.milk_price_snapshot IS
  'Milk price in RWF/L explicitly saved for this Collector and period; immutable after finalization.';
COMMENT ON COLUMN public.mcc_farmer_period_registers.transport_rate_per_liter_snapshot IS
  'Transport rate in RWF/L explicitly saved for this Collector and period; immutable after finalization.';
COMMENT ON COLUMN public.mcc_farmer_period_register_entries.transport_amount IS
  'Per-farmer transport charge calculated from this entry quantity and the period register transport snapshot.';

COMMIT;
