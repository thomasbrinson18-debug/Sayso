-- Sayso: one-time cleanup. Replace the typed-in "LSU" with the official college name on profiles and
-- past ratings, so logos show and LSU alumni are counted together.
-- Dashboard edits aren't limited by the 60-day lock, and this doesn't restart anyone's lock clock.
-- Run once in Supabase > SQL Editor.

update public.profiles
set school = 'Louisiana State University and Agricultural & Mechanical College'
where lower(trim(school)) = 'lsu';

update public.profiles
set grad_school = 'Louisiana State University and Agricultural & Mechanical College'
where lower(trim(grad_school)) = 'lsu';

-- past ratings keep a copy of the school; fix those too without touching anything else on them
alter table public.reviews disable trigger reviews_snapshot;
update public.reviews
set school = 'Louisiana State University and Agricultural & Mechanical College'
where lower(trim(school)) = 'lsu';
update public.reviews
set grad_school = 'Louisiana State University and Agricultural & Mechanical College'
where lower(trim(grad_school)) = 'lsu';
alter table public.reviews enable trigger reviews_snapshot;

-- what's left that isn't an official name (should be empty or only true write-ins)
select 'profile' as source, school, grad_school from public.profiles
where school is not null and school !~ ' ' or grad_school is not null and grad_school !~ ' ';
