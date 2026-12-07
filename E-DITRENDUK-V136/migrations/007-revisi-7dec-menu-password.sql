-- Migrasi penambahan saja; tidak mengubah atau menghapus baris yang ada.
ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS temporary_password_expires_at timestamptz;
CREATE TABLE IF NOT EXISTS public.workspace_menu_settings (
 id text PRIMARY KEY,
 hidden_modules jsonb NOT NULL DEFAULT '["arsip"]'::jsonb,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by text REFERENCES public.accounts(id)
);
INSERT INTO public.workspace_menu_settings(id,hidden_modules) VALUES('global','["arsip"]'::jsonb)
ON CONFLICT(id) DO NOTHING;
ALTER TABLE public.workspace_menu_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_menu_settings FROM anon, authenticated;
