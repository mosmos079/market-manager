-- Local-only assertions for least-privilege grants on public application tables.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'audit_logs', 'bookings', 'market_sessions', 'markets',
    'payments', 'profiles', 'rates', 'vendors', 'venues'
  ]
  LOOP
    IF has_table_privilege('anon', format('public.%I', v_table), 'SELECT')
       OR has_table_privilege('anon', format('public.%I', v_table), 'INSERT')
       OR has_table_privilege('anon', format('public.%I', v_table), 'UPDATE')
       OR has_table_privilege('anon', format('public.%I', v_table), 'DELETE')
       OR has_table_privilege('anon', format('public.%I', v_table), 'TRUNCATE')
       OR has_table_privilege('anon', format('public.%I', v_table), 'TRIGGER') THEN
      RAISE EXCEPTION 'FAIL: anon retains application table privileges on %', v_table;
    END IF;

    IF has_table_privilege('authenticated', format('public.%I', v_table), 'TRUNCATE')
       OR has_table_privilege('authenticated', format('public.%I', v_table), 'REFERENCES')
       OR has_table_privilege('authenticated', format('public.%I', v_table), 'TRIGGER')
       OR has_table_privilege('authenticated', format('public.%I', v_table), 'MAINTAIN') THEN
      RAISE EXCEPTION 'FAIL: authenticated retains elevated table privileges on %', v_table;
    END IF;

    IF NOT has_table_privilege('authenticated', format('public.%I', v_table), 'SELECT')
       OR NOT has_table_privilege('authenticated', format('public.%I', v_table), 'INSERT')
       OR NOT has_table_privilege('authenticated', format('public.%I', v_table), 'UPDATE')
       OR NOT has_table_privilege('authenticated', format('public.%I', v_table), 'DELETE') THEN
      RAISE EXCEPTION 'FAIL: authenticated CRUD grants incomplete on %', v_table;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS: anon has no application table privileges; authenticated has CRUD only, without TRUNCATE/REFERENCES/TRIGGER/MAINTAIN.';
END
$$;
