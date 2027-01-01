-- Local-only optimistic concurrency test for booking version compare-and-swap.
-- Uses a transaction and rolls back all temporary rows.

BEGIN;

DO $$
DECLARE
  v_market_id uuid := gen_random_uuid();
  v_session_id uuid := gen_random_uuid();
  v_booking_id uuid := gen_random_uuid();
  v_first_version integer;
  v_stale_update_count integer;
  v_vendor text;
BEGIN
  INSERT INTO public.markets (id, name, is_active)
  VALUES (v_market_id, '__LOCAL_VERSION_CAS_MARKET__', true);

  INSERT INTO public.market_sessions (id, market_id, name, capacity, is_active)
  VALUES (v_session_id, v_market_id, '__LOCAL_VERSION_CAS_SESSION__', 2, true);

  INSERT INTO public.bookings (
    id, session_id, booking_date, slot_number,
    vendor_name_snapshot, payment_status, version
  ) VALUES (
    v_booking_id, v_session_id, DATE '2099-01-05', 1,
    '__LOCAL_VERSION_CAS_ORIGINAL__', 'unpaid', 1
  );

  -- Simulate manager A updating from version 1.
  UPDATE public.bookings
     SET vendor_name_snapshot = '__LOCAL_VERSION_CAS_MANAGER_A__'
   WHERE id = v_booking_id
     AND version = 1;

  SELECT version INTO v_first_version
    FROM public.bookings
   WHERE id = v_booking_id;

  IF v_first_version <> 2 THEN
    RAISE EXCEPTION 'FAIL: expected trigger to advance version to 2, got %', v_first_version;
  END IF;

  -- Simulate manager B submitting a stale write based on version 1.
  UPDATE public.bookings
     SET vendor_name_snapshot = '__LOCAL_VERSION_CAS_MANAGER_B__'
   WHERE id = v_booking_id
     AND version = 1;

  GET DIAGNOSTICS v_stale_update_count = ROW_COUNT;

  SELECT vendor_name_snapshot INTO v_vendor
    FROM public.bookings
   WHERE id = v_booking_id;

  IF v_stale_update_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: stale compare-and-swap update unexpectedly changed a row';
  END IF;

  IF v_vendor <> '__LOCAL_VERSION_CAS_MANAGER_A__' THEN
    RAISE EXCEPTION 'FAIL: stale update overwrote the winning manager value';
  END IF;

  -- A stale delete using the old version must also affect zero rows.
  DELETE FROM public.bookings
   WHERE id = v_booking_id
     AND version = 1;

  GET DIAGNOSTICS v_stale_update_count = ROW_COUNT;

  IF v_stale_update_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: stale version delete unexpectedly removed the booking';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.bookings
     WHERE id = v_booking_id
       AND version = 2
       AND vendor_name_snapshot = '__LOCAL_VERSION_CAS_MANAGER_A__'
  ) THEN
    RAISE EXCEPTION 'FAIL: stale delete removed or altered the winning booking';
  END IF;

  RAISE NOTICE 'PASS: version advanced; stale update/delete affected zero rows; winning value preserved.';
END
$$;

ROLLBACK;
