-- Rollback for 20261130090100_orders_external_ref_idx.sql
-- NOTE: DROP INDEX CONCURRENTLY cannot run inside a transaction block.
DROP INDEX CONCURRENTLY IF EXISTS public.orders_external_ref_uidx;
