-- Sayso: let a signed-in person permanently delete their own account.
-- Run once in Supabase > SQL Editor.
--
-- The app first deletes the person's photos through the Storage API (so the files are really removed),
-- then calls delete_my_account(), which removes their ratings, profile and sign-in.
-- Places they added stay as business listings, with the link to them removed.

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'You need to be signed in to delete your account';
  end if;
  delete from public.reviews  where user_id = uid;
  delete from public.profiles where user_id = uid;
  update public.places set created_by = null where created_by = uid;
  delete from auth.users where id = uid;   -- also removes their sessions and Google/email sign-in links
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
