-- Creative director (Phase 1): content themes with schedules, and the
-- morning drafts made from them. Additive only: two new tables.

CREATE TABLE IF NOT EXISTS public.content_themes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  goal text NOT NULL CHECK (goal IN ('sell', 'talk', 'inspire')),
  about text NOT NULL DEFAULT '',
  format text NOT NULL DEFAULT 'carousel'
    CHECK (format IN ('carousel', 'story', 'reel', 'single')),
  -- An existing template the draft should use (e.g. 'wls-specials'); null = Studio.
  template_slug text,
  -- How often, in days. 0 = off.
  every_days integer NOT NULL DEFAULT 7 CHECK (every_days BETWEEN 0 AND 90),
  -- 0 = Sunday … 6 = Saturday. Empty = any day.
  preferred_weekdays integer[] NOT NULL DEFAULT '{}',
  -- NZ hour, 0–23. Null = the planner picks.
  preferred_hour integer CHECK (preferred_hour BETWEEN 0 AND 23),
  autopilot text NOT NULL DEFAULT 'approve'
    CHECK (autopilot IN ('auto', 'approve', 'finish')),
  enabled boolean NOT NULL DEFAULT true,
  last_posted_at timestamptz,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_themes_entity_key_unique UNIQUE (entity_id, key)
);

CREATE INDEX IF NOT EXISTS idx_content_themes_entity
  ON public.content_themes(entity_id, sort_order);

CREATE TABLE IF NOT EXISTS public.director_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL REFERENCES public.entities(id) ON DELETE CASCADE,
  theme_id uuid REFERENCES public.content_themes(id) ON DELETE SET NULL,
  run_date date NOT NULL,
  status text NOT NULL DEFAULT 'ready'
    CHECK (status IN ('ready', 'approved', 'skipped', 'replaced')),
  format text NOT NULL DEFAULT 'carousel',
  title text NOT NULL DEFAULT '',
  hook text NOT NULL DEFAULT '',
  reason text NOT NULL DEFAULT '',
  -- [{ "headline": "...", "subhead": "...", "item_id": "<marketing_entities.id>" | null }]
  slides jsonb NOT NULL DEFAULT '[]'::jsonb,
  caption text NOT NULL DEFAULT '',
  hashtags text[] NOT NULL DEFAULT '{}',
  post_at timestamptz,
  item_ids uuid[] NOT NULL DEFAULT '{}',
  -- [{ "title": "...", "hook": "..." }] other angles for the same slot
  alternatives jsonb NOT NULL DEFAULT '[]'::jsonb,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_director_drafts_entity_day
  ON public.director_drafts(entity_id, run_date DESC, status);

ALTER TABLE public.content_themes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.director_drafts ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['content_themes', 'director_drafts'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Entity members can view %1$s" ON public.%1$I', t);
    EXECUTE format(
      'CREATE POLICY "Entity members can view %1$s" ON public.%1$I FOR SELECT TO authenticated
         USING (public.has_entity_access(entity_id, ARRAY[''entity_manager''::text, ''creator''::text, ''viewer''::text]))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Entity editors can insert %1$s" ON public.%1$I', t);
    EXECUTE format(
      'CREATE POLICY "Entity editors can insert %1$s" ON public.%1$I FOR INSERT TO authenticated
         WITH CHECK (public.has_entity_access(entity_id, ARRAY[''entity_manager''::text, ''creator''::text]))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Entity editors can update %1$s" ON public.%1$I', t);
    EXECUTE format(
      'CREATE POLICY "Entity editors can update %1$s" ON public.%1$I FOR UPDATE TO authenticated
         USING (public.has_entity_access(entity_id, ARRAY[''entity_manager''::text, ''creator''::text]))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Entity editors can delete %1$s" ON public.%1$I', t);
    EXECUTE format(
      'CREATE POLICY "Entity editors can delete %1$s" ON public.%1$I FOR DELETE TO authenticated
         USING (public.has_entity_access(entity_id, ARRAY[''entity_manager''::text, ''creator''::text]))', t);
  END LOOP;
END $$;
