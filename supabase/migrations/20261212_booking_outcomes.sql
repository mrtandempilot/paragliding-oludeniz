-- Booking outcomes: record WHY a booking ended (flown / weather / no-show /
-- customer cancel / rescheduled) and keep a full change history.
-- Additive only: existing rows and the existing status values
-- (pending, confirmed, completed, cancelled) keep working unchanged.

alter table public.bookings
  add column if not exists outcome text
    check (outcome in ('flown', 'weather', 'no_show', 'customer_cancel', 'rescheduled', 'other')),
  add column if not exists outcome_note text,
  add column if not exists closed_at timestamptz,
  add column if not exists rescheduled_from date;

-- Existing completed bookings were flights that happened.
update public.bookings set outcome = 'flown' where status = 'completed' and outcome is null;

create table if not exists public.booking_events (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  at timestamptz not null default now(),
  actor text not null default 'admin',          -- admin | telegram | system
  from_status text,
  to_status text,
  outcome text,
  note text,
  old_date date,
  new_date date
);

create index if not exists booking_events_booking_id_idx on public.booking_events (booking_id, at desc);

-- Only the server (service role) touches the history table.
alter table public.booking_events enable row level security;
