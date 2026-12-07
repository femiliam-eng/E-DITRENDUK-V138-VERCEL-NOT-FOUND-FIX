-- Revisi 7 Desember: penambahan penyimpanan tautan notulensi.
-- Adder saja: tidak menghapus atau mengubah notulen_submissions lama.
CREATE TABLE IF NOT EXISTS public.notulen_links (
 id text PRIMARY KEY,
 topic varchar(160) NOT NULL,
 meeting_date date NOT NULL,
 link_url text NOT NULL,
 uploaded_by text NOT NULL REFERENCES public.accounts(id),
 uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notulen_links_uploaded_at_idx ON public.notulen_links(uploaded_at DESC);
ALTER TABLE public.notulen_links ENABLE ROW LEVEL SECURITY;
-- API menggunakan koneksi backend; tidak memberi akses langsung ke anon/authenticated.
REVOKE ALL ON public.notulen_links FROM anon, authenticated;
