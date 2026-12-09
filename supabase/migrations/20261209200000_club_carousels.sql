-- Carrosséis do Clube criados no modal "Configurar arquivo do Clube".
-- Os carrosséis fixos continuam no código; aqui ficam só os personalizados.
create table if not exists public.club_carousels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null check (code ~ '^[1-9][0-9]{0,8}$'),
  name text not null check (char_length(name) between 2 and 60 and name = btrim(name)),
  created_at timestamptz not null default now(),
  unique (user_id, code)
);

alter table public.club_carousels enable row level security;
grant select, insert, update, delete on public.club_carousels to authenticated;

drop policy if exists "Users manage own club carousels" on public.club_carousels;
create policy "Users manage own club carousels" on public.club_carousels
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- A migração da conta única (20261208190000) aplicou a política restritiva
-- só às tabelas que já existiam. Esta tabela recebe a mesma regra aqui.
drop policy if exists "Somente conta autorizada" on public.club_carousels;
create policy "Somente conta autorizada" on public.club_carousels
  as restrictive for all to authenticated
  using ((select public.nodus_usuario_autorizado()))
  with check ((select public.nodus_usuario_autorizado()));

notify pgrst, 'reload schema';
