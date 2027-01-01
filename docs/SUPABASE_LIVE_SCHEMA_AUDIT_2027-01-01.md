# Supabase live schema audit — 2027-01-01

## Scope and provenance

This note records a read-only catalog inspection of the Supabase project `market-manager2` (project ref `shhiioaakebenkzzryse`) performed by the project owner in the Supabase SQL Editor on 2027-01-01. The findings below are based on query output supplied in the project conversation. They are observations of the inspected live project, not repository-managed migrations and not a reproducible schema baseline.

No production schema, policies, data, secrets, deployments, or project settings were changed during this inspection.

## Confirmed public tables and frontend contract

The public schema contains:

- `audit_logs`
- `bookings`
- `market_sessions`
- `markets`
- `payments`
- `profiles`
- `rates`
- `vendors`
- `venues`

The V3 frontend currently reads/writes the following principal fields:

- `profiles`: `id`, `display_name`, `role`, `is_active`
- `markets`: `id`, `name`, `sort_order`, `is_active`
- `market_sessions`: `id`, `market_id`, `name`, `capacity`, `sort_order`, `is_active`
- `bookings`: `id`, `session_id`, `booking_date`, `slot_number`, `rent_amount`, `payment_status`, `notes`, `vendor_name_snapshot`, `version`, `color_override`, `created_by`, `updated_by`
- `rates`: `id`, `session_id`, `weekday_price`, `holiday_price`

The live schema retains legacy `venue_id` columns in `bookings` and `rates`, and retains the `venues` table. The supplied preflight results reported zero current bookings with null `session_id`, but this does not remove the need to define and test a legacy-data policy.

## Constraints and indexes

Observed constraints include:

- Primary keys on all nine public tables.
- `bookings.session_id` references `market_sessions(id)` with `ON DELETE RESTRICT`.
- `bookings.venue_id` references `venues(id)`; `rates.venue_id` references `venues(id)`.
- `market_sessions.market_id` references `markets(id)` with `ON DELETE RESTRICT`.
- `rates.session_id` references `market_sessions(id)` with `ON DELETE RESTRICT`.
- `market_sessions.capacity > 0` and `venues.capacity > 0`.
- `bookings.payment_status` is constrained to `paid`, `unpaid`, or `special`.
- `profiles.role` is constrained to `owner` or `manager`.
- A partial unique index exists on `rates(session_id)` where `session_id IS NOT NULL`; `rates(venue_id)` is also unique.

The supplied index list did not include a unique index on `bookings(session_id, booking_date, slot_number)`. It also did not show a database constraint or trigger that compares `bookings.slot_number` with the related session's `capacity`. The ordinary booking indexes are not substitutes for these invariants.

The user-provided preflight queries reported zero duplicate occupied slots, zero slot numbers outside current session capacities, zero null-session bookings, and zero bookings referencing inactive sessions at the time of inspection. These are clean-data observations only; they do not prove concurrent-write protection.

## Triggers and functions

Observed booking triggers:

- `booking_version_trigger` runs BEFORE UPDATE and calls `bump_booking_version()`, which sets `NEW.version = OLD.version + 1`.
- `guard_active_booking_session_trigger` runs BEFORE INSERT and BEFORE UPDATE. It locks the target session row and rejects missing or inactive sessions when `NEW.session_id` is non-null. It returns early for a null `session_id`, so legacy venue-only writes would bypass this session check.
- `set_updated_at` updates `updated_at` on relevant tables.

Observed market-session triggers include `guard_active_market_session_parent_trigger` on INSERT and UPDATE, which locks the parent market and rejects activating a session under a missing or inactive market.

The live RPC `deactivate_market_session(p_session_id uuid)` exists. Its inspected implementation locks the parent market and session, refuses to deactivate a session while any booking references it, deactivates the session, and deactivates the parent market only when no active sessions remain. It is not declared SECURITY DEFINER. Its ACL output included EXECUTE for `authenticated` and `postgres`. The function body contains no explicit `is_owner()` check. Because it is SECURITY INVOKER by default, effective write access still depends on the caller's table privileges and RLS policies; this must be tested, not inferred from EXECUTE alone.

## RLS and role model

RLS was enabled on all nine public tables in the supplied inspection. Policies are scoped to `authenticated`. Most business-table policies use `is_active_admin()`; profile management uses `is_owner()`, while profile read permits self or owner.

The inspected `is_active_admin()` function accepts active profiles with either role `owner` or `manager`. The inspected `is_owner()` accepts only active `owner` profiles. The user-approved V3 product plan says there should be one active Owner account and no Manager role or manager invitation workflow. This is a role-model mismatch requiring a reviewed migration and role test plan. Do not change live roles or policies based only on this observation.

The inspected `handle_new_user()` trigger function creates new profiles with role `manager` and `is_active = false`. This default should be reconciled with the single-Owner onboarding model. Do not automatically promote new Auth users to Owner.

## Realtime publication

The `supabase_realtime` publication currently includes:

- `bookings`
- `market_sessions`
- `markets`
- `payments`
- `profiles`
- `rates`

The four principal V3 subscriptions (`bookings`, `market_sessions`, `markets`, and `rates`) are present. `vendors`, `venues`, and `audit_logs` are not in the publication. Publication membership alone does not prove that client subscriptions, event handling, reconnect recovery, or cross-device synchronization work end-to-end.

## Required next steps before schema changes

1. Establish a reproducible, repository-managed baseline from an authoritative schema-only export and reconcile it with reviewed migration files. The current repository tree contains no SQL migration files; the existing first-migration document is a data migration specification, not a schema migration.
2. Resolve the single-Owner role model across `is_active_admin()`, RLS policies, `handle_new_user()`, and `deactivate_market_session()`. Verify effective access with active Owner, inactive Owner, active Manager, inactive Manager, and unauthenticated test identities in an isolated environment.
3. Design transaction-safe booking invariants: uniqueness for active occupied slots and capacity enforcement. First define how historical/inactive sessions and nullable legacy `session_id` rows should behave. Test concurrent inserts in isolation before considering a migration.
4. Review `deactivate_market_session()` authorization and locking behavior under RLS. Keep its history-preserving behavior unless a separately reviewed product decision changes it.
5. Build or verify a truly isolated Supabase test project. The previously started local Supabase instance had an empty public schema; do not run destructive reset/push commands against production.
6. Run mobile/desktop synchronization, conflict, delete retry, Realtime reconnect, and permission tests in the isolated environment. CI syntax/type checks are not substitutes for these tests.

## Safety boundary

This audit is documentation only. No SQL migration is proposed as ready to apply. No production write, schema change, role change, policy change, function replacement, deployment, PR merge, or branch rebase was performed.
