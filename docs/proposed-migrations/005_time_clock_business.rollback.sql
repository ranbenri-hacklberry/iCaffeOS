-- Rollback for 005_time_clock_business.sql: drops the triggers and clears business_id again on
-- the rows 005 backfilled.

BEGIN;

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['time_clock_events', 'clock_events'] LOOP
        IF to_regclass('public.' || t) IS NULL THEN
            CONTINUE;
        END IF;
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_business_from_employee', t);
        IF to_regclass('public.security_backfill_clock_events') IS NOT NULL THEN
            EXECUTE format(
                'UPDATE public.%I ev SET business_id = NULL
                 FROM public.security_backfill_clock_events b
                 WHERE b.table_name = %L AND b.row_id = ev.id',
                t, t
            );
        END IF;
    END LOOP;
END $$;

DROP TABLE IF EXISTS public.security_backfill_clock_events;
DROP FUNCTION IF EXISTS public.clock_event_business_from_employee();

COMMIT;
