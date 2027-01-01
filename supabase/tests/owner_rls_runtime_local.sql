-- Local-only runtime RLS checks using PostgreSQL role impersonation and Supabase JWT claims.
-- No Auth users or persistent rows are created; all checks run inside a rolled-back transaction.

BEGIN;

DO $$
DECLARE
  v_count bigint;
  v_blocked boolean := false;
BEGIN
  -- anon may have a table-level SELECT grant; RLS must still expose zero rows.
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    EXECUTE 'SELECT count(*) FROM public.bookings' INTO v_count;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_blocked := true;
  END;
  EXECUTE 'RESET ROLE';

  IF NOT v_blocked AND v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: anon unexpectedly read booking rows';
  END IF;
  RAISE NOTICE 'PASS: anon cannot read booking rows (privilege denied or RLS returned zero rows)';

  -- Authenticated user with no active Owner profile must see no schedule rows
  -- and must not be able to insert a market through the RLS policy.
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', gen_random_uuid()::text, 'role', 'authenticated')::text,
    true
  );

  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE 'SELECT count(*) FROM public.bookings' INTO v_count;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: unapproved authenticated user can read booking rows';
  END IF;

  v_blocked := false;
  BEGIN
    EXECUTE $sql$
      INSERT INTO public.markets (name, is_active)
      VALUES ('__LOCAL_RLS_DENIED_MARKET__', true)
    $sql$;
  EXCEPTION
    WHEN insufficient_privilege THEN
      v_blocked := true;
  END;
  EXECUTE 'RESET ROLE';

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL: authenticated user without an active Owner profile inserted a market';
  END IF;

  RAISE NOTICE 'PASS: authenticated user without an active Owner profile cannot read bookings or insert markets';
END
$$;

ROLLBACK;
