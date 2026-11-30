-- Sayso: remove high school everywhere, add private usernames.
-- Run once in Supabase > SQL Editor.

-- ---------- 1. High school: stop using it, then delete the stored answers ----------
create or replace function private.snapshot_demographics() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  select * into p from public.profiles where user_id = new.user_id;
  new.age_band := p.age_band;  new.gender := p.gender;      new.politics := p.politics;
  new.religion := p.religion;  new.education := p.education; new.income := p.income;
  new.school := nullif(trim(p.school), '');
  new.updated_at := now();
  if tg_op = 'INSERT' then new.created_at := now(); end if;
  return new;
end $$;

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
  , false)
$$;

create or replace function private.filter_count(f jsonb) returns int
language plpgsql immutable as $$
declare k text; n int := 0;
begin
  if f is null or jsonb_typeof(f) <> 'object' then return 0; end if;
  for k in select jsonb_object_keys(f) loop
    if k not in ('age_band','gender','politics','religion','education','income','school') then
      raise exception 'Unknown filter: %', k;
    end if;
    if jsonb_typeof(f->k) <> 'array' then raise exception 'Filter % must be a list', k; end if;
    if jsonb_array_length(f->k) > 0 then n := n + 1; end if;
  end loop;
  return n;
end $$;

alter table public.reviews  drop column if exists high_school;
alter table public.profiles drop column if exists high_school;

-- ---------- 2. Usernames (private: shown only to the account owner) ----------
alter table public.profiles add column if not exists username text;
alter table public.profiles drop constraint if exists profiles_username_check;
alter table public.profiles add constraint profiles_username_check check (
  username ~ '^[A-Za-z0-9_.]{3,20}$'
  and lower(username) not in ('admin','administrator','sayso','support','team','privacy','help','root','moderator','mod','official','staff','security','info')
);
create unique index if not exists profiles_username_unique on public.profiles (lower(username));

-- lets the profile form say "available" / "taken" without exposing anyone's profile
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_username ~ '^[A-Za-z0-9_.]{3,20}$'
     and lower(p_username) not in ('admin','administrator','sayso','support','team','privacy','help','root','moderator','mod','official','staff','security','info')
     and not exists (
       select 1 from public.profiles
       where lower(username) = lower(p_username) and user_id is distinct from auth.uid())
$$;
revoke execute on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated;
