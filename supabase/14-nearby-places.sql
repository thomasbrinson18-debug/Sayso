-- Sayso: "near me" search. Returns the nearest places to a point (rated or not), nearest first,
-- widening the search area automatically (a few blocks in Manhattan, a few miles in Baton Rouge).
-- Same crowd rules as search_places: max 3 filters, share-to-see, small groups hidden.
-- The location is only used for this query; nothing is stored. Run once in Supabase > SQL Editor.

create index if not exists places_lat on public.places (lat);

create or replace function public.nearby_places(
  p_lat double precision,
  p_lng double precision,
  p_category text default null,
  p_filters jsonb default '{}'::jsonb,
  p_limit int default 60
)
returns table (
  place_id uuid, name text, category text, neighborhood text, city text, distance_m int,
  ratings int, avg_stars numeric,
  match_status text, match_share numeric, match_count numeric, crowd_avg_stars numeric
)
language plpgsql stable security definer set search_path = public as $$
declare
  cfg private.app_config; nf int; blocked text[]; mine text[];
  lim int := least(greatest(coalesce(p_limit, 60), 1), 100);
  box double precision; lngbox double precision; ids uuid[];
begin
  if p_lat is null or p_lng is null or abs(p_lat) > 90 or abs(p_lng) > 180 then
    raise exception 'Invalid location';
  end if;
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

  -- widen the box until there are enough places (about 1 km, 3 km, 11 km, 33 km)
  foreach box in array array[0.01, 0.03, 0.1, 0.3]::double precision[] loop
    lngbox := box / greatest(cos(radians(p_lat)), 0.2);
    select array_agg(p.id) into ids
    from public.places p
    where p.status = 'open'
      and p.lat between p_lat - box and p_lat + box
      and p.lng between p_lng - lngbox and p_lng + lngbox
      and (p_category is null or p.category = p_category);
    exit when coalesce(array_length(ids, 1), 0) >= lim;
  end loop;

  return query
  with near as (
    select p.id as nid, p.name as nname, p.category as ncat, p.neighborhood as nhood, p.city as ncity,
           (6371000 * 2 * asin(sqrt(
              power(sin(radians(p.lat - p_lat) / 2), 2) +
              cos(radians(p_lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - p_lng) / 2), 2)
           )))::int as dist
    from public.places p
    where p.id = any(coalesce(ids, '{}'::uuid[]))
    order by 6
    limit lim
  ), agg as (
    select r.place_id as pid,
           count(*)::int as n,
           avg(r.stars) as a,
           (count(*) filter (where private.matches(r, p_filters)))::int as m,
           avg(r.stars) filter (where private.matches(r, p_filters)) as ma
    from private.counted_reviews() r
    where r.place_id in (select nid from near)
    group by r.place_id
  )
  select n.nid, n.nname, n.ncat, n.nhood, n.ncity, n.dist,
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
  from near n
  left join agg g on g.pid = n.nid
  order by n.dist;
end $$;

revoke execute on function public.nearby_places(double precision, double precision, text, jsonb, int) from public;
grant execute on function public.nearby_places(double precision, double precision, text, jsonb, int) to anon, authenticated;
