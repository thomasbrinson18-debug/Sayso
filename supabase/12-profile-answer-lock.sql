-- Sayso: profile answers lock for 60 days, so nobody can switch traits to peek at other crowds.
--  * Setting or changing an answer locks that answer for 60 days.
--  * Removing an answer ("Prefer not to say") is always allowed (people can withdraw sensitive info anytime),
--    but a removed answer can't be added back for 60 days.
--  * Answers never set before can be added anytime.
-- Edits made in the Supabase dashboard (no signed-in user) are not limited.
-- Run once in Supabase > SQL Editor.

alter table private.app_config add column if not exists trait_lock interval not null default interval '60 days';
alter table public.profiles add column if not exists trait_changed_at jsonb not null default '{}'::jsonb;

create or replace function private.enforce_trait_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f text; o text; n text; last timestamptz; lock interval;
  fields text[] := array['age_band','gender','politics','religion','education','income','school','grad_school'];
  labels jsonb := '{"age_band":"age","gender":"gender","politics":"politics","religion":"religion","education":"education","income":"income","school":"college","grad_school":"grad school"}';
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

  new.trait_changed_at := coalesce(old.trait_changed_at, '{}'::jsonb);   -- people can't rewrite their own timestamps
  foreach f in array fields loop
    o := to_jsonb(old) ->> f;
    n := to_jsonb(new) ->> f;
    continue when o is not distinct from n;
    last := (new.trait_changed_at ->> f)::timestamptz;
    -- removing (n is null) is always allowed; setting or changing waits out the lock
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

drop trigger if exists profiles_trait_lock on public.profiles;
create trigger profiles_trait_lock before insert or update on public.profiles
  for each row execute function private.enforce_trait_lock();
