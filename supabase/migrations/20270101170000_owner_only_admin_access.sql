-- V3 single-owner authorization policy.
-- This migration is for the isolated V3 database first; do not apply to production
-- until the owner-only behavior has been verified and explicitly approved.
CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles
     WHERE id = (SELECT auth.uid())
       AND is_active = true
       AND role = 'owner'
  );
$$;

ALTER FUNCTION public.is_active_admin() OWNER TO postgres;
