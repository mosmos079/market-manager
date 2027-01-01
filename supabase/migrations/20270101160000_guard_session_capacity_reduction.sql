-- Prevent reducing a session capacity below an already assigned slot.
-- This migration is intended for the isolated V3 development database first.

CREATE OR REPLACE FUNCTION public.guard_market_session_capacity_reduction()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.capacity < OLD.capacity
     AND EXISTS (
       SELECT 1
         FROM public.bookings b
        WHERE b.session_id = OLD.id
          AND b.slot_number > NEW.capacity
     ) THEN
    RAISE EXCEPTION
      'Cannot reduce session capacity: existing bookings use slots above the new capacity.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_market_session_capacity_reduction_trigger
  ON public.market_sessions;

CREATE TRIGGER guard_market_session_capacity_reduction_trigger
  BEFORE UPDATE OF capacity
  ON public.market_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_market_session_capacity_reduction();
