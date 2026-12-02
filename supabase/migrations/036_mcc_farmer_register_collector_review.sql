BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'mcc_collectors' AND column_name = 'linked_collector_user_id')
        OR (table_name = 'mcc_farmer_period_registers' AND column_name IN (
          'submitted_at', 'submitted_by', 'submitted_version',
          'collector_confirmed_at', 'collector_confirmed_by', 'collector_confirmed_version'
        ))
      )
  ) OR to_regprocedure('public.enforce_mcc_collector_review_link_036()') IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'Migration 036 review objects already exist or are partially applied; inspect before proceeding.';
  END IF;
END;
$$;

ALTER TABLE public.mcc_collectors
  ADD COLUMN linked_collector_user_id BIGINT
    REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX idx_mcc_collectors_linked_collector
  ON public.mcc_collectors(owner_user_id, linked_collector_user_id)
  WHERE linked_collector_user_id IS NOT NULL;

CREATE FUNCTION public.enforce_mcc_collector_review_link_036()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.linked_collector_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.collector_assignments ca
    JOIN public.users u ON u.id = ca.collector_user_id
    WHERE ca.dairy_user_id = NEW.owner_user_id
      AND ca.collector_user_id = NEW.linked_collector_user_id
      AND ca.revoked_at IS NULL
      AND u.account_type = 'COLLECTOR'
      AND COALESCE(u.account_status, 'active') <> 'suspended'
  ) THEN
    RAISE EXCEPTION 'Linked Collector must have an active assignment to this MCC.'
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_mcc_collector_review_link_036
  BEFORE INSERT OR UPDATE OF owner_user_id, linked_collector_user_id
  ON public.mcc_collectors
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_mcc_collector_review_link_036();

ALTER TABLE public.mcc_farmer_period_registers
  ADD COLUMN submitted_at TIMESTAMPTZ,
  ADD COLUMN submitted_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN submitted_version INTEGER,
  ADD COLUMN collector_confirmed_at TIMESTAMPTZ,
  ADD COLUMN collector_confirmed_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN collector_confirmed_version INTEGER;

DO $$
DECLARE
  status_constraint RECORD;
BEGIN
  FOR status_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.mcc_farmer_period_registers'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.mcc_farmer_period_registers DROP CONSTRAINT %I',
      status_constraint.conname
    );
  END LOOP;
END;
$$;

ALTER TABLE public.mcc_farmer_period_registers
  ADD CONSTRAINT chk_mcc_farmer_register_workflow_status
    CHECK (status IN ('Draft', 'Submitted', 'CollectorConfirmed', 'Finalized'));

COMMENT ON COLUMN public.mcc_collectors.linked_collector_user_id IS
  'Explicit Collector login linked to this MCC grouping for register review; must also have an active collector_assignments row for this MCC owner.';

COMMENT ON COLUMN public.mcc_farmer_period_registers.submitted_version IS
  'Register version reviewed by the assigned Collector; any material edit returns the register to Draft and clears review stamps.';

COMMIT;
