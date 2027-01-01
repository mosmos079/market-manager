-- Local-only RLS policy coverage assertion for the single-Owner V3 model.
-- This checks catalog configuration; role behavior is tested separately with Auth JWT fixtures.

DO $$
DECLARE
  v_table text;
  v_missing text[] := ARRAY[]::text[];
  v_expected text[] := ARRAY[
    'audit_logs', 'bookings', 'market_sessions', 'markets',
    'payments', 'profiles', 'rates', 'vendors', 'venues'
  ];
  v_rls boolean;
  v_admin_policy_count integer;
BEGIN
  FOREACH v_table IN ARRAY v_expected LOOP
    SELECT c.relrowsecurity
      INTO v_rls
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = v_table;

    IF v_rls IS DISTINCT FROM true THEN
      v_missing := array_append(v_missing, v_table || ':RLS-disabled-or-missing');
      CONTINUE;
    END IF;

    IF v_table = 'profiles' THEN
      SELECT count(*)
        INTO v_admin_policy_count
        FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = v_table
         AND policyname = 'owner_manage_profiles'
         AND roles @> ARRAY['authenticated']::name[]
         AND coalesce(qual, '') LIKE '%is_owner%'
         AND coalesce(with_check, '') LIKE '%is_owner%';
    ELSE
      SELECT count(*)
        INTO v_admin_policy_count
        FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = v_table
         AND roles @> ARRAY['authenticated']::name[]
         AND coalesce(qual, '') LIKE '%is_active_admin%'
         AND coalesce(with_check, '') LIKE '%is_active_admin%';
    END IF;

    IF v_admin_policy_count = 0 THEN
      v_missing := array_append(v_missing, v_table || ':owner-policy-missing');
    END IF;
  END LOOP;

  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'FAIL: RLS policy coverage gaps: %', array_to_string(v_missing, ', ');
  END IF;

  RAISE NOTICE 'PASS: all 9 public tables have RLS enabled and an authenticated Owner-gated policy.';
END
$$;
