-- Sayso: half-star ratings, one-tap rating, and a rating chart for each place.
--  * Stars go from 0.5 to 5 in half steps (existing whole-star ratings stay as they are).
--  * "How often do you go?" becomes optional, so a rating can be just stars.
--  * place_rating_chart(): how ratings are spread, for everyone and (when allowed) for your crowd.
-- Safe with the current site: run this first, then the site update goes out.
-- Run once in Supabase > SQL Editor.

-- ---------- 1. Half stars ----------
alter table public.reviews drop constraint if exists reviews_stars_check;
alter table public.reviews drop constraint if exists reviews_stars_half_steps;
alter table public.reviews alter column stars type numeric(2,1);
alter table public.reviews add constraint reviews_stars_half_steps
  check (stars between 0.5 and 5 and stars * 2 = trunc(stars * 2));

-- ---------- 2. Frequency is optional ----------
alter table public.reviews alter column freq drop not null;

-- ---------- 3. Recent posts return half stars ----------
drop function if exists public.place_posts(uuid, int);
create function public.place_posts(p_place_id uuid, p_limit int default 12)
returns table (stars numeric, freq text, note text, items jsonb, photos text[], posted_on date)
language sql stable security definer set search_path = public as $$
  select r.stars, r.freq, nullif(trim(r.note), ''), r.items, r.photos, r.created_at::date
  from private.counted_reviews() r
  where r.place_id = p_place_id
    and (coalesce(trim(r.note), '') <> '' or jsonb_array_length(r.items) > 0 or cardinality(r.photos) > 0)
  order by r.created_at desc
  limit least(greatest(p_limit, 1), 50)
$$;
revoke execute on function public.place_posts(uuid, int) from public;
grant execute on function public.place_posts(uuid, int) to anon, authenticated;

-- ---------- 4. Rating chart ----------
-- Everyone: exact counts per star value (no demographics involved).
-- Your crowd: only with 5+ matching ratings, as shares rounded to 5%, under the same filter rules as search.
create or replace function public.place_rating_chart(p_place_id uuid, p_filters jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  cfg private.app_config; nf int; blocked text[]; mine text[];
  n int; a numeric; m int; ma numeric; all_dist jsonb; crowd jsonb := null;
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

  select count(*)::int, round(avg(r.stars), 1) into n, a
  from private.counted_reviews() r where r.place_id = p_place_id;

  select coalesce(jsonb_object_agg(t.s::text, t.c), '{}'::jsonb) into all_dist
  from (select r.stars as s, count(*)::int as c
        from private.counted_reviews() r where r.place_id = p_place_id group by r.stars) t;

  if nf > 0 and n >= cfg.k_min then
    select count(*)::int, round(avg(r.stars), 1) into m, ma
    from private.counted_reviews() r
    where r.place_id = p_place_id and private.matches(r, p_filters);
    if m >= cfg.k_min then
      select jsonb_build_object('avg', ma, 'dist', coalesce(jsonb_object_agg(t.s::text, t.share), '{}'::jsonb)) into crowd
      from (select r.stars as s, round(count(*)::numeric / m * 20) / 20 as share
            from private.counted_reviews() r
            where r.place_id = p_place_id and private.matches(r, p_filters)
            group by r.stars) t;
    end if;
  end if;

  return jsonb_build_object('ratings', n, 'avg', a, 'dist', all_dist, 'crowd', crowd);
end $$;
revoke execute on function public.place_rating_chart(uuid, jsonb) from public;
grant execute on function public.place_rating_chart(uuid, jsonb) to anon, authenticated;
