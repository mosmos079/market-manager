-- Tighten table privileges so RLS is not undermined by TRUNCATE or DDL-adjacent grants.
-- RLS does not apply to TRUNCATE. Keep authenticated CRUD only; anon gets no table access.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'audit_logs', 'bookings', 'market_sessions', 'markets',
    'payments', 'profiles', 'rates', 'vendors', 'venues'
  ]
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon',
      v_table
    );
    EXECUTE format(
      'REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.%I FROM authenticated',
      v_table
    );
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated',
      v_table
    );
  END LOOP;
END
$$;

-- Future tables must not inherit broad anon/authenticated table privileges.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM authenticated;
