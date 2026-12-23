-- Per-member exception: the included hour of turf resets every day instead of
-- every week. Set by staff for individual accounts; customers can only read
-- their own profile, so they can't change it.
alter table public.profiles add column if not exists turf_included_daily boolean not null default false;
comment on column public.profiles.turf_included_daily is
  'Member exception: 1 included hour of turf per day instead of per week (Monday to Sunday).';
