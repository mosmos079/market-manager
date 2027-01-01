-- Local-only transactional tests for booking slot uniqueness and capacity.
-- Safe to run against the isolated local Supabase database. All rows are rolled back.

BEGIN;

DO $$
DECLARE
  v_market_id uuid := gen_random_uuid();
  v_session_id uuid := gen_random_uuid();
  v_booking_date date := DATE '2099-01-01';
  v_count integer;
  v_duplicate_blocked boolean := false;
  v_capacity_blocked boolean := false;
BEGIN
  INSERT INTO public.markets (id, name, is_active)
  VALUES (v_market_id, '__LOCAL_SLOT_TEST_MARKET__', true);

  INSERT INTO public.market_sessions (id, market_id, name, capacity, is_active)
  VALUES (v_session_id, v_market_id, '__LOCAL_SLOT_TEST_SESSION__', 2, true);

  -- A valid slot inside capacity must be accepted.
  INSERT INTO public.bookings (
    session_id, booking_date, slot_number, vendor_name_snapshot, payment_status
  ) VALUES (
    v_session_id, v_booking_date, 1, '__LOCAL_SLOT_TEST_VENDOR_A__', 'unpaid'
  );

  -- The same session/date/slot must be rejected by the unique index.
  BEGIN
    INSERT INTO public.bookings (
      session_id, booking_date, slot_number, vendor_name_snapshot, payment_status
    ) VALUES (
      v_session_id, v_booking_date, 1, '__LOCAL_SLOT_TEST_VENDOR_DUPLICATE__', 'unpaid'
    );
  EXCEPTION
    WHEN unique_violation THEN
      v_duplicate_blocked := true;
  END;

  IF NOT v_duplicate_blocked THEN
    RAISE EXCEPTION 'FAIL: duplicate booking slot was not blocked';
  END IF;

  -- Slot 2 is within capacity and must be accepted.
  INSERT INTO public.bookings (
    session_id, booking_date, slot_number, vendor_name_snapshot, payment_status
  ) VALUES (
    v_session_id, v_booking_date, 2, '__LOCAL_SLOT_TEST_VENDOR_B__', 'paid'
  );

  -- Slot 3 exceeds capacity 2 and must be rejected by the trigger.
  BEGIN
    INSERT INTO public.bookings (
      session_id, booking_date, slot_number, vendor_name_snapshot, payment_status
    ) VALUES (
      v_session_id, v_booking_date, 3, '__LOCAL_SLOT_TEST_VENDOR_OVER_CAPACITY__', 'unpaid'
    );
  EXCEPTION
    WHEN raise_exception THEN
      v_capacity_blocked := true;
  END;

  IF NOT v_capacity_blocked THEN
    RAISE EXCEPTION 'FAIL: over-capacity booking was not blocked';
  END IF;

  SELECT count(*) INTO v_count
    FROM public.bookings
   WHERE session_id = v_session_id
     AND booking_date = v_booking_date;

  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL: expected 2 valid bookings, found %', v_count;
  END IF;

  RAISE NOTICE 'PASS: valid slots accepted; duplicate slot blocked; over-capacity slot blocked.';
END
$$;

ROLLBACK;
