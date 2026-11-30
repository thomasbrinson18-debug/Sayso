-- Sayso: college only for Bachelor's/Graduate, a separate grad school, and a "colleges here" breakdown.
-- Each school a person went to counts as one full vote for that school (an LSU undergrad with a
-- Tulane grad degree counts fully toward both). Run once in Supabase > SQL Editor.

alter table public.profiles add column if not exists grad_school text check (char_length(grad_school) <= 160);
alter table public.reviews  add column if not exists grad_school text;

-- copy schools onto each rating, but only when the education answer says they apply
create or replace function private.snapshot_demographics() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  select * into p from public.profiles where user_id = new.user_id;
  new.age_band := p.age_band;  new.gender := p.gender;      new.politics := p.politics;
  new.religion := p.religion;  new.education := p.education; new.income := p.income;
  new.school      := case when p.education in ('Bachelor''s', 'Graduate') then nullif(trim(p.school), '') end;
  new.grad_school := case when p.education = 'Graduate' then nullif(trim(p.grad_school), '') end;
  new.updated_at := now();
  if tg_op = 'INSERT' then new.created_at := now(); end if;
  return new;
end $$;

-- "Went to my school" matches either school on a rating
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
          select 1 from jsonb_array_elements_text(f->'school') s
          where lower(trim(s)) in (lower(r.school), lower(r.grad_school))))
  , false)
$$;

-- crowd breakdown, now with "college": share of raters who went to each school (top 8, 5+ people each)
create or replace function public.place_crowd(p_place_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg private.app_config; n int; dims jsonb := '{}'::jsonb; d text; part jsonb;
begin
  select * into cfg from private.app_config where id = 1;
  select count(*) into n from private.counted_reviews() r where r.place_id = p_place_id;
  if n < cfg.k_min then
    return jsonb_build_object('ratings', n, 'hidden', true);
  end if;
  foreach d in array array['age_band','gender','politics','religion','education','income'] loop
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

  -- colleges: each rating counts once per distinct school it lists (undergrad and grad = two full votes)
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

  return jsonb_build_object('ratings', n, 'hidden', false, 'dims', dims);
end $$;
