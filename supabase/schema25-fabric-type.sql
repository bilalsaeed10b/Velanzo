alter table public.products add column if not exists fabric_type text;
notify pgrst, 'reload schema';
