-- Sayso: separate college (picked from a list) and high school (typed) on profiles and ratings.
-- Run once in Supabase > SQL Editor.

-- college names from the official list can be longer than 80 characters
alter table public.profiles drop constraint if exists profiles_school_check;
alter table public.profiles add constraint profiles_school_check check (char_length(school) <= 160);

alter table public.profiles add column if not exists high_school text check (char_length(high_school) <= 80);
alter table public.reviews  add column if not exists high_school text;

-- copy high school onto each rating too (school = college)
create or replace function private.snapshot_demographics() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  select * into p from public.profiles where user_id = new.user_id;
  new.age_band := p.age_band;  new.gender := p.gender;      new.politics := p.politics;
  new.religion := p.religion;  new.education := p.education; new.income := p.income;
  new.school      := nullif(trim(p.school), '');
  new.high_school := nullif(trim(p.high_school), '');
  new.updated_at := now();
  if tg_op = 'INSERT' then new.created_at := now(); end if;
  return new;
end $$;

-- crowd filters: add "high_school"
create or replace function private.matches(r public.reviews, f jsonb) returns boolean
language sql immutable as $$
  select coalesce(
        (coalesce(jsonb_array_length(f->'age_band'),0)  = 0 or (f->'age_band')  ? r.age_band)
    and (coalesce(jsonb_array_length(f->'gender'),0)    = 0 or (f->'gender')    ? r.gender)
    and (coalesce(jsonb_array_length(f->'politics'),0)  = 0 or (f->'politics')  ? r.politics)
    and (coalesce(jsonb_array_length(f->'religion'),0)  = 0 or (f->'religion')  ? r.religion)
    and (coalesce(jsonb_array_length(f->'education'),0) = 0 or (f->'education') ? r.education)
    and (coalesce(jsonb_array_length(f->'income'),0)    = 0 or (f->'income')    ? r.income)
    and (coalesce(jsonb_array_length(f->'school'),0)    = 0 or exists (
          select 1 from jsonb_array_elements_text(f->'school') s where lower(trim(s)) = lower(r.school)))
    and (coalesce(jsonb_array_length(f->'high_school'),0) = 0 or exists (
          select 1 from jsonb_array_elements_text(f->'high_school') s where lower(trim(s)) = lower(r.high_school)))
  , false)
$$;

create or replace function private.filter_count(f jsonb) returns int
language plpgsql immutable as $$
declare k text; n int := 0;
begin
  if f is null or jsonb_typeof(f) <> 'object' then return 0; end if;
  for k in select jsonb_object_keys(f) loop
    if k not in ('age_band','gender','politics','religion','education','income','school','high_school') then
      raise exception 'Unknown filter: %', k;
    end if;
    if jsonb_typeof(f->k) <> 'array' then raise exception 'Filter % must be a list', k; end if;
    if jsonb_array_length(f->k) > 0 then n := n + 1; end if;
  end loop;
  return n;
end $$;
