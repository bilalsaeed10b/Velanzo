alter table public.products add column if not exists gsm text;
notify pgrst, 'reload schema';
