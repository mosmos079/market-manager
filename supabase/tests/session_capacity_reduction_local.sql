-- Local-only rollback test for session capacity reduction protection.
BEGIN;

DO $$
DECLARE
  v_market_id uuid := gen_random_uuid();
  v_session_id uuid := gen_random_uuid();
  v_reduction_blocked boolean := false;
  v_capacity integer;
BEGIN
  INSERT INTO public.markets (id, name, is_active)
  VALUES (v_market_id, '__LOCAL_CAPACITY_SHRINK_TEST_MARKET__', true);

  INSERT INTO public.market_sessions (id, market_id, name, capacity, is_active)
  VALUES (v_session_id, v_market_id, '__LOCAL_CAPACITY_SHRINK_TEST_SESSION__', 2, true);

  INSERT INTO public.bookings (
    session_id, booking_date, slot_number, vendor_name_snapshot, payment_status
  ) VALUES (
    v_session_id, DATE '2099-01-02', 2, '__LOCAL_CAPACITY_SHRINK_TEST_VENDOR__', 'unpaid'
  );

  BEGIN
    UPDATE public.market_sessions
       SET capacity = 1
     WHERE id = v_session_id;
  EXCEPTION
    WHEN raise_exception THEN
      v_reduction_blocked := true;
  END;

  IF NOT v_reduction_blocked THEN
    RAISE EXCEPTION 'FAIL: capacity reduction below an occupied slot was not blocked';
  END IF;

  SELECT capacity INTO v_capacity
    FROM public.market_sessions
   WHERE id = v_session_id;

  IF v_capacity <> 2 THEN
    RAISE EXCEPTION 'FAIL: capacity changed unexpectedly to %', v_capacity;
  END IF;

  RAISE NOTICE 'PASS: capacity reduction below an occupied slot was blocked.';
END
$$;

ROLLBACK;
