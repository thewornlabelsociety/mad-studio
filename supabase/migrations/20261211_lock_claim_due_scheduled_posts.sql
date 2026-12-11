-- claim_due_scheduled_posts marks due posts as "processing". It runs with
-- owner rights, so only the scheduler (service role) may call it. Recreating it
-- in 20261202_posting_pauses.sql left it open to anon and signed-in users,
-- who could stall the posting queue. Lock it back down and pin search_path.

revoke all on function public.claim_due_scheduled_posts(integer) from public;
revoke execute on function public.claim_due_scheduled_posts(integer) from anon, authenticated;
grant execute on function public.claim_due_scheduled_posts(integer) to service_role;
alter function public.claim_due_scheduled_posts(integer) set search_path = public;

-- Undo (if ever needed):
--   grant execute on function public.claim_due_scheduled_posts(integer) to anon, authenticated;
--   alter function public.claim_due_scheduled_posts(integer) reset search_path;
