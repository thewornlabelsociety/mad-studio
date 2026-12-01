-- Pause posting for a brand. While a row exists, nothing for that brand is
-- published: due posts stay scheduled and go out once it's resumed (or can be
-- moved in the planner). Checked by claim_due_scheduled_posts and, as a guard,
-- by the dispatcher.
create table if not exists public.posting_pauses (
  entity_id uuid primary key references public.entities(id) on delete cascade,
  paused_at timestamptz not null default now(),
  paused_by uuid references auth.users(id) on delete set null
);

alter table public.posting_pauses enable row level security;

drop policy if exists "Entity members can view posting_pauses" on public.posting_pauses;
create policy "Entity members can view posting_pauses" on public.posting_pauses
  for select using (has_entity_access(entity_id, array['entity_manager', 'creator', 'viewer']));
drop policy if exists "Entity editors can pause posting" on public.posting_pauses;
create policy "Entity editors can pause posting" on public.posting_pauses
  for insert with check (has_entity_access(entity_id, array['entity_manager', 'creator']));
drop policy if exists "Entity editors can resume posting" on public.posting_pauses;
create policy "Entity editors can resume posting" on public.posting_pauses
  for delete using (has_entity_access(entity_id, array['entity_manager', 'creator']));

create or replace function public.claim_due_scheduled_posts(batch_size integer default 10)
returns setof scheduled_posts
language plpgsql
security definer
as $function$
begin
  return query
  with due as (
    select id
    from scheduled_posts
    where status = 'scheduled'
      and scheduled_time <= now()
      and attempts < max_retries
      and not exists (select 1 from posting_pauses p where p.entity_id = scheduled_posts.entity_id)
    order by scheduled_time asc
    limit batch_size
    for update skip locked
  )
  update scheduled_posts sp
  set status = 'processing',
      attempts = sp.attempts + 1,
      updated_at = now()
  from due
  where sp.id = due.id
  returning sp.*;
end;
$function$;

notify pgrst, 'reload schema';
