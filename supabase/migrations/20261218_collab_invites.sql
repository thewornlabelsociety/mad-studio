-- Instagram collab invites.
--
-- collab_venues: venues that have said yes to being invited as a collaborator
-- on this brand's Instagram posts about them. Rows come from FÜDI onboarding
-- (source 'fudi', synced from FÜDI's eatery_social_collab) or are added by hand
-- in Mad Studio when a venue says yes in person (source 'manual').
--
-- collab_invites: every collaborator invite sent with a published post, and
-- whether the venue has accepted it yet.
create table if not exists public.collab_venues (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities(id) on delete cascade,
  instagram_handle text not null check (instagram_handle ~ '^[a-z0-9._]{1,30}$'),
  venue_name text,
  collab_ok boolean not null default true,
  source text not null default 'manual' check (source in ('manual', 'fudi')),
  fudi_eatery_id uuid,
  contact_phone text,
  contact_email text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (entity_id, instagram_handle)
);

create table if not exists public.collab_invites (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities(id) on delete cascade,
  marketing_entity_id uuid,
  media_id text not null,
  permalink text,
  instagram_handle text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'unknown')),
  invited_at timestamptz not null default now(),
  checked_at timestamptz,
  nudged_at timestamptz,
  unique (media_id, instagram_handle)
);

create index if not exists idx_collab_invites_entity on public.collab_invites(entity_id, invited_at desc);

alter table public.collab_venues enable row level security;
alter table public.collab_invites enable row level security;

do $$
declare t text;
begin
  foreach t in array array['collab_venues', 'collab_invites'] loop
    execute format('drop policy if exists "Entity members can view %1$s" on public.%1$I', t);
    execute format(
      'create policy "Entity members can view %1$s" on public.%1$I for select to authenticated
         using (public.has_entity_access(entity_id, array[''entity_manager''::text, ''creator''::text, ''viewer''::text]))', t);
    execute format('drop policy if exists "Entity editors can insert %1$s" on public.%1$I', t);
    execute format(
      'create policy "Entity editors can insert %1$s" on public.%1$I for insert to authenticated
         with check (public.has_entity_access(entity_id, array[''entity_manager''::text, ''creator''::text]))', t);
    execute format('drop policy if exists "Entity editors can update %1$s" on public.%1$I', t);
    execute format(
      'create policy "Entity editors can update %1$s" on public.%1$I for update to authenticated
         using (public.has_entity_access(entity_id, array[''entity_manager''::text, ''creator''::text]))', t);
    execute format('drop policy if exists "Entity editors can delete %1$s" on public.%1$I', t);
    execute format(
      'create policy "Entity editors can delete %1$s" on public.%1$I for delete to authenticated
         using (public.has_entity_access(entity_id, array[''entity_manager''::text, ''creator''::text]))', t);
  end loop;
end $$;
