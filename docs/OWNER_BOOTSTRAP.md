# One-time Owner bootstrap (local development)

Updated: 2027-01-01

## Purpose

V3 uses a single active Owner. A newly created Supabase Auth user must **not** receive Owner access automatically.

The current Auth profile trigger creates a profile with:

- `role = 'manager'`
- `is_active = false`

The frontend permits entry only when the profile is active and its role is `owner`. Therefore, a newly created account remains unable to enter until an operator explicitly authorizes the correct Auth identity.

## Scope and safety

This procedure is for the isolated local Docker database only:

- Container: `supabase_db_market-manager-v3`
- Local Postgres: `127.0.0.1:54322`
- Database: `postgres`

Do not run these steps against a hosted or production Supabase project. Do not put a production project URL, database password, or `service_role` key into local commands or repository files.

## Local bootstrap procedure

1. Start the local Supabase stack and open the local Studio at `http://127.0.0.1:54323`.
2. Create the intended test user through local Studio's Authentication user management. Do not enable automatic Owner assignment in the Auth trigger.
3. In local Postgres, inspect the Auth user and its generated profile. Use the exact UUID shown by the local Auth record; never guess or select an identity by email alone.

   Read-only preflight:

   ```sql
   SELECT
     u.id AS auth_user_id,
     u.email,
     p.role,
     p.is_active
   FROM auth.users AS u
   LEFT JOIN public.profiles AS p ON p.id = u.id
   WHERE u.id = '<PASTE_VERIFIED_LOCAL_AUTH_UUID>'::uuid;
   ```

   Stop if this returns anything other than exactly one row, if the email is not the intended local test account, or if the profile is missing. A newly created profile is expected to show `manager` and `false`.

4. Only after confirming the exact local Auth UUID and email, perform the one-time update in a transaction. Replace both placeholders with values copied from the preflight result:

   ```sql
   BEGIN;

   UPDATE public.profiles AS p
   SET role = 'owner',
       is_active = true
   WHERE p.id = '<PASTE_VERIFIED_LOCAL_AUTH_UUID>'::uuid
     AND p.role = 'manager'
     AND p.is_active = false
     AND EXISTS (
       SELECT 1
       FROM auth.users AS u
       WHERE u.id = p.id
         AND u.email = '<PASTE_VERIFIED_LOCAL_EMAIL>'
     );

   -- Must report UPDATE 1. If it reports UPDATE 0, do not commit.
   SELECT p.id, u.email, p.role, p.is_active
   FROM public.profiles AS p
   JOIN auth.users AS u ON u.id = p.id
   WHERE p.id = '<PASTE_VERIFIED_LOCAL_AUTH_UUID>'::uuid;

   -- COMMIT only after verifying exactly the intended row is owner/true.
   -- Otherwise run ROLLBACK.
   ```

5. If the update count is not exactly one, or the verification row is not the intended identity with `role = 'owner'` and `is_active = true`, execute `ROLLBACK;`. Otherwise execute `COMMIT;`.
6. Sign in through the local V3 frontend with that test account and verify that the Owner-only gate permits entry.

## Invariants

- Never change `handle_new_user()` to auto-promote a signup.
- Never grant Owner based on an unverified email or a guessed UUID.
- Never promote multiple identities; V3's product model is single Owner.
- New accounts remain inactive by default.
- Do not commit real user UUIDs, emails, passwords, tokens, or keys to Git.
- This document does not authorize a production bootstrap. Any hosted Owner initialization requires a separate review of the target project, verified identity, and controlled database access. No production change is part of this procedure.

## Related implementation

- `supabase/migrations/20270101140000_remote_public_schema_baseline.sql`: Auth profile trigger and inactive-manager defaults.
- `supabase/migrations/20270101170000_owner_only_admin_access.sql`: active-Owner authorization.
- `docs/LOCAL_SUPABASE_BASELINE.md`: local schema and RLS verification record.
