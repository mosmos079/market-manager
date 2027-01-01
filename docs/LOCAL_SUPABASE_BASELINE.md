# Local Supabase baseline and verification

Updated: 2027-01-01

## Reproducible schema baseline

- `supabase/migrations/20270101140000_remote_public_schema_baseline.sql` is derived from the 2027-01-01 schema-only export of the `market-manager2` public schema.
- The migration contains schema definitions only; no production table rows or credentials.
- It restores the `auth.users` -> `public.handle_new_user()` trigger and the six observed `supabase_realtime` publication members (`bookings`, `market_sessions`, `markets`, `payments`, `profiles`, `rates`).
- The live `handle_new_user()` behavior is preserved exactly: new profiles default to role `manager` and `is_active = false`. This is a known mismatch with the single-Owner product direction and must be resolved in a separately reviewed change; do not auto-promote new users.
- The dump did not contain the auth trigger or publication membership, so they are explicitly restored in the migration.

## Local-only RLS event trigger

The local Docker database has a verified `public.rls_auto_enable()` event trigger. Its bootstrap SQL is kept separate at `supabase/local-dev/enable-rls-event-trigger.sql` because hosted Supabase may not grant the privileges needed to create PostgreSQL event triggers. Do not apply this local-only script to production.

The event trigger was verified enabled (`evtenabled = 'O'`). A transactional test created a temporary table in `public`, observed `relrowsecurity = true`, and rolled the transaction back.

## Verification performed on local Docker database

- 9 public tables present; all 9 have RLS enabled.
- 12 public trigger event rows observed.
- 9 public functions observed.
- 13 foreign keys and 17 indexes observed.
- `auth.users` trigger `on_auth_user_created` created and queried successfully.
- `rls_auto_enable_event_trigger` created and queried successfully.
- RLS auto-enable behavior tested with a temporary table and rollback.

These checks establish catalog presence and the RLS DDL hook behavior. They do not yet prove that a real Auth signup creates a profile, that RLS policies behave correctly for each role, or that V3 CRUD, Realtime reconnect, and cross-device synchronization pass end-to-end.

## Safety boundary

All hands-on DDL after the schema export was executed against the local Docker container `supabase_db_market-manager-v3` at `127.0.0.1:54322`. No production data was copied. No production schema or data was changed, no deployment was performed, and PR #1 remains unmerged.


## Catalog smoke test

A read-only SQL assertion script is available at `supabase/tests/schema_baseline_smoke.sql`. Run it only against the local Docker database after applying the baseline migration and local-only event trigger:

```powershell
docker exec -i supabase_db_market-manager-v3 psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/schema_baseline_smoke.sql
```

The script asserts the nine expected public tables, RLS on all nine, the Auth profile trigger, and the four core Realtime publication members used by the V3 frontend. It also reports whether a unique booking-slot index exists; the current baseline is expected to report `false`. That result is a known concurrency-safety gap, not a passing booking-invariant test. The script is a catalog smoke test only: it does not test real Auth signup, role-specific RLS behavior, concurrent booking inserts, or cross-device synchronization.

## Owner-only RLS runtime verification (2027-01-01)

The following checks were executed against the isolated local Docker database and reported successful:

- Anon cannot read booking rows.
- An authenticated identity without an active Owner profile cannot read bookings or insert markets.
- The active-Owner authorization function requires an active profile with role `owner`.
- All nine public application tables have RLS enabled and an authenticated Owner-gated policy.
- Anon has no application-table privileges; authenticated table grants exclude `TRUNCATE`, `REFERENCES`, `TRIGGER`, and `MAINTAIN`.
- A synthetic active Owner could read all nine application tables and perform market create, read, update, and delete.

The positive Owner test used a synthetic Auth identity inside a transaction and ended with `ROLLBACK`; it did not create a persistent user or business row. These local checks do not replace a real Supabase Auth login test, nor do they authorize applying the owner-only migration to production.
