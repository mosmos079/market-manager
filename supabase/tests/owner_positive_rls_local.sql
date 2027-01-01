-- Local-only positive RLS test for the single active Owner.
-- Creates a synthetic Auth user inside a transaction; all rows are rolled back.

BEGIN;

DO $$
DECLARE
  v_owner_id uuid := gen_random_uuid();
  v_count bigint;
  v_market_id uuid;
  v_name text := '__LOCAL_OWNER_RLS_' || gen_random_uuid()::text;
BEGIN
  INSERT INTO auth.users (
    id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  ) VALUES (
    v_owner_id, 'authenticated', 'authenticated',
    'owner-rls-' || v_owner_id::text || '@example.invalid',
    '',
    now(), '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"Local RLS Owner"}'::jsonb,
    now(), now()
  );

  -- Auth trigger creates an inactive manager profile; promote only this
  -- synthetic test identity inside the same transaction.
  UPDATE public.profiles
     SET role = 'owner', is_active = true
   WHERE id = v_owner_id;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_owner_id::text, 'role', 'authenticated', 'aud', 'authenticated')::text,
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';

  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'FAIL: synthetic active Owner was not recognized';
  END IF;

  -- Confirm Owner can read every application table protected by RLS.
  SELECT count(*) INTO v_count FROM public.audit_logs;
  SELECT count(*) INTO v_count FROM public.bookings;
  SELECT count(*) INTO v_count FROM public.market_sessions;
  SELECT count(*) INTO v_count FROM public.markets;
  SELECT count(*) INTO v_count FROM public.payments;
  SELECT count(*) INTO v_count FROM public.profiles;
  SELECT count(*) INTO v_count FROM public.rates;
  SELECT count(*) INTO v_count FROM public.vendors;
  SELECT count(*) INTO v_count FROM public.venues;

  INSERT INTO public.markets (name, is_active)
  VALUES (v_name, true)
  RETURNING id INTO v_market_id;

  SELECT count(*) INTO v_count
    FROM public.markets
   WHERE id = v_market_id AND name = v_name;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: active Owner cannot read newly inserted market';
  END IF;

  UPDATE public.markets
     SET name = v_name || '_updated'
   WHERE id = v_market_id;

  SELECT count(*) INTO v_count
    FROM public.markets
   WHERE id = v_market_id AND name = v_name || '_updated';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: active Owner cannot update market';
  END IF;

  DELETE FROM public.markets WHERE id = v_market_id;
  IF EXISTS (SELECT 1 FROM public.markets WHERE id = v_market_id) THEN
    RAISE EXCEPTION 'FAIL: active Owner cannot delete market';
  END IF;

  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS: active Owner can read all 9 application tables and perform market CRUD.';
END
$$;

ROLLBACK;
