-- LOCAL DEVELOPMENT ONLY.
-- This event trigger is intentionally not part of the portable baseline migration:
-- hosted Supabase projects may restrict CREATE EVENT TRIGGER to privileged roles.
-- Run against the local Docker database after applying migrations.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_event_trigger
    WHERE evtname = 'rls_auto_enable_event_trigger'
  ) THEN
    EXECUTE $ddl$
      CREATE EVENT TRIGGER rls_auto_enable_event_trigger
      ON ddl_command_end
      WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      EXECUTE FUNCTION public.rls_auto_enable()
    $ddl$;
  END IF;
END
$$;
