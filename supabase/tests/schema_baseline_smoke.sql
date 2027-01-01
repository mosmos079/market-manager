-- Read-only catalog smoke test for the local Supabase baseline.
-- Run after applying migrations and local-dev/enable-rls-event-trigger.sql.
-- This file does not insert, update, or delete application data.
DO $$
DECLARE
  v_missing text[];
  v_count integer;
BEGIN
  SELECT array_agg(t.table_name ORDER BY t.table_name)
    INTO v_missing
  FROM (VALUES
    ('audit_logs'), ('bookings'), ('market_sessions'), ('markets'),
    ('payments'), ('profiles'), ('rates'), ('vendors'), ('venues')
  ) AS t(table_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables i
    WHERE i.table_schema = 'public' AND i.table_name = t.table_name
  );
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing public tables: %', v_missing;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relname IN (
      'audit_logs','bookings','market_sessions','markets','payments',
      'profiles','rates','vendors','venues'
    )
    AND c.relrowsecurity;
  IF v_count <> 9 THEN
    RAISE EXCEPTION 'Expected RLS enabled on 9 baseline tables; found %', v_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'auth.users'::regclass
      AND tgname = 'on_auth_user_created'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Auth profile bootstrap trigger is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'bookings'
  ) THEN
    RAISE EXCEPTION 'bookings is missing from supabase_realtime publication';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'market_sessions'
  ) THEN
    RAISE EXCEPTION 'market_sessions is missing from supabase_realtime publication';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'markets'
  ) THEN
    RAISE EXCEPTION 'markets is missing from supabase_realtime publication';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'rates'
  ) THEN
    RAISE EXCEPTION 'rates is missing from supabase_realtime publication';
  END IF;

  RAISE NOTICE 'Schema baseline smoke test passed: 9 tables, 9 RLS flags, Auth trigger, and core Realtime members.';
END
$$;

-- Report known booking concurrency gap; this test intentionally does not alter it.
SELECT
  EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'bookings'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%session_id%'
      AND indexdef ILIKE '%booking_date%'
      AND indexdef ILIKE '%slot_number%'
  ) AS has_unique_booking_slot_index;
