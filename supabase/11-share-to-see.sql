-- Sayso: "share to see". You can only filter by, and see crowd breakdowns for, the traits you've
-- answered in your own profile. No religion answer -> no religion filter and no religion breakdown.
-- Signed-out visitors see overall ratings, dishes and posts, but no demographics.
-- Run once in Supabase > SQL Editor.

-- which traits the signed-in person has shared ('school' = college or grad school)
create or replace function private.shared_dims() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_remove(array[
    case when p.age_band  is not null then 'age_band'  end,
    case when p.gender    is not null then 'gender'    end,
    case when p.politics  is not null then 'politics'  end,
    case when p.religion  is not null then 'religion'  end,
    case when p.education is not null then 'education' end,
    case when p.income    is not null then 'income'    end,
    case when coalesce(p.school, p.grad_school) is not null then 'school' end
  ], null), '{}'::text[])
  from (select 1) one
  left join public.profiles p on p.user_id = auth.uid()
$$;

-- search: refuse filters on traits you haven't shared
create or replace function public.search_places(
  p_city text,
  p_category text default null,
  p_filters jsonb default '{}'::jsonb,
  p_query text default null,
  p_limit int default 60
)
returns table (
  place_id uuid, name text, category text, neighborhood text,
  ratings int, avg_stars numeric,
  match_status text, match_share numeric, match_count numeric, crowd_avg_stars numeric
)
language plpgsql stable security definer set search_path = public as $$
declare cfg private.app_config; nf int; q text := nullif(trim(p_query), ''); blocked text[]; mine text[];
begin
  select * into cfg from private.app_config where id = 1;
  nf := private.filter_count(p_filters);
  if nf > cfg.max_filters then
    raise exception 'Use at most % crowd filters at once', cfg.max_filters;
  end if;
  if nf > 0 then
    mine := private.shared_dims();
    select array_agg(k) into blocked
    from jsonb_object_keys(p_filters) k
    where jsonb_array_length(p_filters->k) > 0 and not (k = any(mine));
    if blocked is not null then
      raise exception 'Share your % in your profile to filter by it', array_to_string(blocked, ', ');
    end if;
  end if;
  return query
  with agg as (
    select r.place_id as pid,
           count(*)::int as n,
           avg(r.stars) as a,
           (count(*) filter (where private.matches(r, p_filters)))::int as m,
           avg(r.stars) filter (where private.matches(r, p_filters)) as ma
    from private.counted_reviews() r
    join public.places pp on pp.id = r.place_id and pp.city = p_city
    group by r.place_id
  )
  select p.id, p.name, p.category, p.neighborhood,
         coalesce(g.n, 0),
         round(g.a, 1),
         case when nf = 0 then 'none'
              when coalesce(g.n,0) < cfg.k_min then 'insufficient'
              when g.m = 0 then 'zero'
              when g.m < cfg.k_min then 'few'
              else 'ok' end,
         case when nf > 0 and g.n >= cfg.k_min and (g.m = 0 or g.m >= cfg.k_min)
              then round(g.m::numeric / g.n * 20) / 20 end,
         case when nf > 0 and g.m >= cfg.k_min then round(g.m / 5.0) * 5 end,
         case when nf > 0 and g.m >= cfg.k_min then round(g.ma, 1) end
  from public.places p
  left join agg g on g.pid = p.id
  where p.city = p_city
    and (p_category is null or p.category = p_category)
    and p.status = 'open'
    and (q is not null or g.n is not null)
    and (q is null or p.name ilike '%' || q || '%')
  order by coalesce(g.n, 0) desc, p.name
  limit least(greatest(p_limit, 1), 200);
end $$;

-- crowd breakdown: only the traits you've shared (college list only if you shared a school)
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
  foreach d in array array['age_band','gender','politics','religion','education','income'] loop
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
