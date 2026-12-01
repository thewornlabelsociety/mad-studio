-- campaign_takeaways was first made by an older version of
-- 20261008_phase4_autonomy_metrics_claim.sql, before it had program_id, so
-- CREATE TABLE IF NOT EXISTS skipped the column. Adds it where it's missing.
-- Applied to the Mad Studio project on 2026-12-01.
alter table public.campaign_takeaways
  add column if not exists program_id uuid
  references public.campaign_programs(id) on delete set null;

notify pgrst, 'reload schema';
