-- Enforce booking slot uniqueness and session capacity in the database.
-- Apply only after reviewing the preflight checks in an isolated Supabase database.
-- This migration intentionally preserves legacy rows with NULL session_id.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.bookings
    WHERE session_id IS NOT NULL
    GROUP BY session_id, booking_date, slot_number
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot add booking slot uniqueness: duplicate session/date/slot rows exist.';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_session_date_slot_unique_idx
  ON public.bookings (session_id, booking_date, slot_number)
  WHERE session_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_active_booking_session()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_active boolean;
  v_capacity integer;
BEGIN
  -- Keep legacy rows without a session_id compatible with the existing schema.
  IF NEW.session_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Serialize writes for a session. The unique index below independently
  -- protects the exact slot, while this lock makes the capacity check stable.
  SELECT is_active, capacity
    INTO v_active, v_capacity
    FROM public.market_sessions
   WHERE id = NEW.session_id
   FOR UPDATE;

  IF NOT FOUND OR v_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION
      'Booking session is missing or inactive.';
  END IF;

  IF NEW.slot_number IS NULL
     OR NEW.slot_number < 1
     OR NEW.slot_number > v_capacity THEN
    RAISE EXCEPTION
      'Slot number is outside session capacity (1..%).', v_capacity;
  END IF;

  RETURN NEW;
END;
$$;

-- Date and slot changes must also pass the capacity/session guard.
DROP TRIGGER IF EXISTS guard_active_booking_session_trigger
  ON public.bookings;

CREATE TRIGGER guard_active_booking_session_trigger
  BEFORE INSERT OR UPDATE OF session_id, booking_date, slot_number
  ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_active_booking_session();
