-- Sayso: remove usernames (Sayso stays fully anonymous). Undoes the username half of 07.
-- Run once in Supabase > SQL Editor. Deletes any usernames that were saved.

drop function if exists public.username_available(text);
drop index if exists public.profiles_username_unique;
alter table public.profiles drop constraint if exists profiles_username_check;
alter table public.profiles drop column if exists username;
