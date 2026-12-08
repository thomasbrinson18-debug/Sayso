-- Sayso: simpler profile.
--  * Birthday replaces the age-range question; Sayso works out the age range (18+ only).
--  * New "where you were born" next to "where you live now"; both are copied onto each rating
--    so a "locals" filter can be added later.
--  * Politics, religion and income are removed: the answers and their copies on past ratings are deleted.
-- Run once in Supabase > SQL Editor.

-- ---------- 1. New columns ----------
alter table public.profiles add column if not exists birth_date date;
alter table public.profiles add column if not exists born_city text check (char_length(born_city) <= 60);
alter table public.reviews  add column if not exists home_city text;
alter table public.reviews  add column if not exists born_city text;

-- age range from a birthday
create or replace function private.age_band_for(b date) returns text
language sql stable as $$
  select case
    when b is null then null
    when extract(year from age(current_date, b)) < 25 then '18-24'
    when extract(year from age(current_date, b)) < 35 then '25-34'
    when extract(year from age(current_date, b)) < 45 then '35-44'
    when extract(year from age(current_date, b)) < 55 then '45-54'
    when extract(year from age(current_date, b)) < 65 then '55-64'
    else '65+' end
$$;

-- keep age_band in step with the birthday; refuse under-18s and impossible dates
create or replace function private.derive_age() returns trigger
language plpgsql as $$
begin
  if new.birth_date is not null then
    if new.birth_date > current_date - interval '18 years' then
      raise exception 'Sayso is for people 18 and older';
    end if;
    if new.birth_date < date '1900-01-01' then
      raise exception 'Please check your birthday';
    end if;
    new.age_band := private.age_band_for(new.birth_date);
  elsif tg_op = 'UPDATE' and old.birth_date is not null then
    new.age_band := null;                       -- birthday removed
  end if;
  return new;
end $$;
drop trigger if exists profiles_a_derive_age on public.profiles;
create trigger profiles_a_derive_age before insert or update on public.profiles
  for each row execute function private.derive_age();

-- ---------- 2. Rating snapshot: age at the time of posting, plus where you live / were born ----------
create or replace function private.snapshot_demographics() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  select * into p from public.profiles where user_id = new.user_id;
  new.age_band    := coalesce(private.age_band_for(p.birth_date), p.age_band);
  new.gender      := p.gender;
  new.education   := p.education;
  new.school      := case when p.education in ('Bachelor''s', 'Graduate') then nullif(trim(p.school), '') end;
  new.grad_school := case when p.education = 'Graduate' then nullif(trim(p.grad_school), '') end;
  new.home_city   := nullif(trim(p.home_city), '');
  new.born_city   := nullif(trim(p.born_city), '');
  new.updated_at := now();
  if tg_op = 'INSERT' then new.created_at := now(); end if;
  return new;
end $$;

-- ---------- 3. Crowd functions without politics, religion, income ----------
create or replace function private.matches(r public.reviews, f jsonb) returns boolean
language sql immutable as $$
  select coalesce(
        (coalesce(jsonb_array_length(f->'age_band'),0)  = 0 or (f->'age_band')  ? r.age_band)
    and (coalesce(jsonb_array_length(f->'gender'),0)    = 0 or (f->'gender')    ? r.gender)
    and (coalesce(jsonb_array_length(f->'education'),0) = 0 or (f->'education') ? r.education)
    and (coalesce(jsonb_array_length(f->'school'),0)    = 0 or exists (
          select 1 from jsonb_array_elements_text(f->'school') s
          where lower(trim(s)) in (lower(r.school), lower(r.grad_school))))
  , false)
$$;

create or replace function private.filter_count(f jsonb) returns int
language plpgsql immutable as $$
declare k text; n int := 0;
begin
  if f is null or jsonb_typeof(f) <> 'object' then return 0; end if;
  for k in select jsonb_object_keys(f) loop
    if k not in ('age_band','gender','education','school') then
      raise exception 'Unknown filter: %', k;
    end if;
    if jsonb_typeof(f->k) <> 'array' then raise exception 'Filter % must be a list', k; end if;
    if jsonb_array_length(f->k) > 0 then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function private.shared_dims() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_remove(array[
    case when coalesce(p.birth_date::text, p.age_band) is not null then 'age_band' end,
    case when p.gender    is not null then 'gender'    end,
    case when p.education is not null then 'education' end,
    case when coalesce(p.school, p.grad_school) is not null then 'school' end
  ], null), '{}'::text[])
  from (select 1) one
  left join public.profiles p on p.user_id = auth.uid()
$$;

create or replace function public.place_crowd(p_place_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg private.app_config; n int; dims jsonb := '{}'::jsonb; d text; part jsonb; mine text[];
begin
  select * into cfg from private.app_config where id = 1;
  select count(*) into n from private.counted_reviews() r where r.place_id = p_place_id;
  mine := private.shared_dims();
  if n < cfg.k_min then
    return jsonb_build_object('ratings', n, 'hidden', true, 'shared', to_jsonb(mine));
  end if;
  foreach d in array array['age_band','gender','education'] loop
    continue when not (d = any(mine));
    execute format($q$
      with c as (
        select %1$I as v, count(*) as cnt from private.counted_reviews() r
        where r.place_id = $1 group by 1
      ), l as (
        select case when v is null then 'Not shared'
                    when cnt < $2 then 'Smaller groups'
                    else v end as label, cnt
        from c
      )
      select coalesce(jsonb_agg(jsonb_build_object('label', label, 'share', round(s::numeric / $3 * 20) / 20)), '[]'::jsonb)
      from (select label, sum(cnt) as s from l group by label) x
    $q$, d) into part using p_place_id, cfg.k_min, n;
    dims := dims || jsonb_build_object(d, part);
  end loop;

  if 'school' = any(mine) then
    select coalesce(jsonb_agg(jsonb_build_object('label', label, 'share', round(cnt::numeric / n * 20) / 20) order by cnt desc), '[]'::jsonb)
    into part
    from (
      select min(u.s) as label, count(*) as cnt
      from private.counted_reviews() r
      cross join lateral (
        select distinct on (lower(x)) x as s
        from unnest(array[r.school, r.grad_school]) x
        where x is not null and trim(x) <> ''
      ) u
      where r.place_id = p_place_id
      group by lower(u.s)
      having count(*) >= cfg.k_min
      order by count(*) desc
      limit 8
    ) t;
    dims := dims || jsonb_build_object('college', part);
  end if;

  return jsonb_build_object('ratings', n, 'hidden', false, 'dims', dims, 'shared', to_jsonb(mine));
end $$;

-- ---------- 4. 60-day lock covers the new fields ----------
create or replace function private.enforce_trait_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f text; o text; n text; last timestamptz; lock interval;
  fields text[] := array['birth_date','gender','education','school','grad_school','home_city','born_city'];
  labels jsonb := '{"birth_date":"birthday","gender":"gender","education":"education","school":"college","grad_school":"grad school","home_city":"home city","born_city":"birthplace"}';
begin
  if auth.uid() is null then return new; end if;              -- dashboard / admin edits
  select trait_lock into lock from private.app_config where id = 1;

  if tg_op = 'INSERT' then
    new.trait_changed_at := '{}'::jsonb;
    foreach f in array fields loop
      if (to_jsonb(new) ->> f) is not null then
        new.trait_changed_at := new.trait_changed_at || jsonb_build_object(f, now());
      end if;
    end loop;
    return new;
  end if;

  new.trait_changed_at := coalesce(old.trait_changed_at, '{}'::jsonb);
  foreach f in array fields loop
    o := to_jsonb(old) ->> f;
    n := to_jsonb(new) ->> f;
    continue when o is not distinct from n;
    last := (new.trait_changed_at ->> f)::timestamptz;
    if n is not null and last is not null and last > now() - lock then
      raise exception 'You can % your % again on %',
        case when o is null then 'add' else 'change' end,
        labels ->> f,
        to_char(last + lock, 'FMMonth FMDD, YYYY')
        using hint = 'trait_locked';
    end if;
    new.trait_changed_at := new.trait_changed_at || jsonb_build_object(f, now());
  end loop;
  return new;
end $$;

-- ---------- 5. Delete politics, religion and income (answers and copies on ratings) ----------
alter table public.profiles drop column if exists politics;
alter table public.profiles drop column if exists religion;
alter table public.profiles drop column if exists income;
alter table public.profiles drop column if exists sensitive_consent_at;
alter table public.reviews  drop column if exists politics;
alter table public.reviews  drop column if exists religion;
alter table public.reviews  drop column if exists income;
