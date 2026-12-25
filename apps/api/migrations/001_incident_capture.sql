-- Run in the Supabase SQL editor before deploying the incident capture upgrade.
-- Existing incidents remain valid and are not modified.
begin;
alter table public.incidents
  add column if not exists photo_path text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

-- NOT VALID preserves legacy rows, while enforcing new writes.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'incidents_coordinates_valid' and conrelid = 'public.incidents'::regclass) then
    alter table public.incidents add constraint incidents_coordinates_valid check (
      (latitude is null and longitude is null) or
      (latitude is not null and longitude is not null and
       latitude between -90 and 90 and longitude between -180 and 180)
    ) not valid;
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('incident-photos', 'incident-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
-- No public storage policies: only the backend service role uploads/signs images.
commit;
