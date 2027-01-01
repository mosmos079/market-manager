-- Local-only catalog assertion for V3's single-Owner authorization policy.
DO $$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.is_active_admin()'::regprocedure)
    INTO v_definition;

  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'FAIL: public.is_active_admin() is missing';
  END IF;

  IF position("role = 'owner'" in v_definition) = 0 THEN
    RAISE EXCEPTION 'FAIL: is_active_admin() does not require owner role';
  END IF;

  IF position("role in ('owner', 'manager')" in v_definition) > 0
     OR position("role IN ('owner', 'manager')" in v_definition) > 0 THEN
    RAISE EXCEPTION 'FAIL: is_active_admin() still allows manager role';
  END IF;

  RAISE NOTICE 'PASS: is_active_admin() requires an active Owner only.';
END
$$;
