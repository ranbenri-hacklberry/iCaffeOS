-- Rollback for 20261129060000_pin_security_qr_and_elevation.sql
-- Do not run unless rolling back an applied migration (not applied in this change).

DROP FUNCTION IF EXISTS public.consume_manager_approval_challenge(text, text);
DROP FUNCTION IF EXISTS public.approve_manager_approval_challenge(text, text, text);
DROP FUNCTION IF EXISTS public.get_manager_approval_challenge_status(text, text);
DROP FUNCTION IF EXISTS public.get_manager_approval_challenge(text);
DROP FUNCTION IF EXISTS public.create_manager_approval_challenge(text, text, text, text, uuid);
DROP FUNCTION IF EXISTS public.end_manager_elevation(text, text, text);
DROP FUNCTION IF EXISTS public.validate_manager_elevation(text, text);
DROP FUNCTION IF EXISTS public.verify_employee_pin_secure(text, text, uuid);
DROP FUNCTION IF EXISTS public.verify_manager_pin_secure(text, text, uuid);
DROP FUNCTION IF EXISTS public._expire_challenge(uuid);
DROP FUNCTION IF EXISTS public._issue_manager_elevation(uuid, uuid, text);
DROP FUNCTION IF EXISTS public._new_auth_token();
DROP FUNCTION IF EXISTS public._employee_pin_matches(text, text, text);
DROP FUNCTION IF EXISTS public._is_manager_access_level(text);
DROP FUNCTION IF EXISTS public._pin_auth_register(text, text, uuid, boolean);
DROP FUNCTION IF EXISTS public._pin_auth_is_locked(text, text, uuid);
DROP FUNCTION IF EXISTS public._pin_auth_lock_key(text, text, uuid);

DROP TABLE IF EXISTS public.manager_approval_challenges;
DROP TABLE IF EXISTS public.manager_elevation_sessions;
DROP TABLE IF EXISTS public.pin_auth_lockouts;
DROP TABLE IF EXISTS public.pin_auth_attempts;
