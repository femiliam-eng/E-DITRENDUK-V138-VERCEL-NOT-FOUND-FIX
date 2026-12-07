-- Revisi 7 Desember 2026. Migrasi PostgreSQL aditif; data existing tidak diubah.
BEGIN;
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS temporary_password_expires_at timestamptz;
CREATE TABLE IF NOT EXISTS public.workspace_menu_settings (
 id text PRIMARY KEY,
 hidden_modules jsonb NOT NULL DEFAULT '["arsip"]'::jsonb,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by text REFERENCES public.accounts(id)
);
INSERT INTO public.workspace_menu_settings(id, hidden_modules)
VALUES('global','["arsip"]'::jsonb)
ON CONFLICT(id) DO NOTHING;
ALTER TABLE public.workspace_menu_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_menu_settings FROM anon,authenticated;
CREATE TABLE IF NOT EXISTS public.notulen_links (
 id text PRIMARY KEY,
 topic varchar(160) NOT NULL,
 meeting_date date NOT NULL,
 link_url text NOT NULL,
 uploaded_by text NOT NULL REFERENCES public.accounts(id),
 uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notulen_links_uploaded_at ON public.notulen_links(uploaded_at DESC);
ALTER TABLE public.notulen_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notulen_links FROM anon,authenticated;
COMMIT;
