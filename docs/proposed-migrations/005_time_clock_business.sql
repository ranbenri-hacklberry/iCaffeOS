-- 005_time_clock_business.sql
-- PROPOSED, NOT APPLIED. Requires 001. See README.md.
--
-- Time-clock rows did not reliably carry the right business:
--   * handle_clock_event() inserts time_clock_events without business_id, so those shifts are
--     missing from per-business reports and from the business_id-based policies;
--   * clock_in_employee(p_business_id, p_employee_id, ...) and create_clock_event(...) store
--     whatever business the caller passes, even one the employee does not belong to.
-- A BEFORE INSERT/UPDATE trigger on time_clock_events and clock_events now takes business_id
-- from the employee: it fills it when missing and rejects a different one (42501). This covers
-- every insert path without editing the functions. Existing rows with a NULL business_id are
-- backfilled from the employee; their ids are saved so the rollback can clear them again.
-- Idempotent. Rollback: 005_time_clock_business.rollback.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.clock_event_business_from_employee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_business uuid;
BEGIN
    SELECT e.business_id INTO v_business FROM public.employees e WHERE e.id = NEW.employee_id;
    IF v_business IS NULL THEN
        RETURN NEW;
    END IF;
    IF NEW.business_id IS NULL THEN
        NEW.business_id := v_business;
    ELSIF NEW.business_id <> v_business THEN
        RAISE EXCEPTION 'Employee % does not belong to business %', NEW.employee_id, NEW.business_id
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.security_backfill_clock_events (
    table_name text NOT NULL,
    row_id uuid NOT NULL,
    PRIMARY KEY (table_name, row_id)
);
ALTER TABLE public.security_backfill_clock_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_backfill_clock_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.security_backfill_clock_events TO service_role;

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['time_clock_events', 'clock_events'] LOOP
        IF to_regclass('public.' || t) IS NULL THEN
            RAISE NOTICE '% not found; skipped', t;
            CONTINUE;
        END IF;

        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_business_from_employee', t);
        EXECUTE format(
            'CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF employee_id, business_id ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.clock_event_business_from_employee()',
            t || '_business_from_employee', t
        );

        EXECUTE format(
            'WITH filled AS (
                 UPDATE public.%I ev
                 SET business_id = e.business_id
                 FROM public.employees e
                 WHERE ev.employee_id = e.id AND ev.business_id IS NULL AND e.business_id IS NOT NULL
                 RETURNING ev.id
             )
             INSERT INTO public.security_backfill_clock_events (table_name, row_id)
             SELECT %L, id FROM filled
             ON CONFLICT DO NOTHING',
            t, t
        );
    END LOOP;
END $$;

COMMIT;
