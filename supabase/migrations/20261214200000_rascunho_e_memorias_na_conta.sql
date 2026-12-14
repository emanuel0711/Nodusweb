-- Rascunho de ofertas e memórias de revisão na conta (passo 5 da revisão de
-- 14/12/2026). Antes ficavam só no localStorage de um navegador; agora
-- acompanham a conta em qualquer computador. O navegador continua com uma
-- cópia local (cache e uso sem internet).
--
-- - offer_drafts: um rascunho por usuário, com número de revisão para um
--   computador não sobrescrever sem aviso o que o outro salvou.
-- - offer_memories: imagem escolhida, marca de revisão e custo conferido por
--   nome de oferta, com o último dia de uso. Sem uso há 150 dias, saem.
--   A memória de códigos continua em offer_match_memory (não muda).
--
-- Cabe no plano gratuito: o rascunho tem teto de 2 MB por usuário e as
-- memórias guardam só textos curtos (nenhum arquivo de imagem).
-- Pode rodar mais de uma vez.

create table if not exists public.offer_drafts (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  payload jsonb not null
    check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 2097152),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.offer_memories (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('imagem', 'revisao', 'custo')),
  offer_key text not null check (char_length(offer_key) between 1 and 300),
  value jsonb not null check (octet_length(value::text) <= 4096),
  last_used_on date not null default current_date,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, offer_key)
);

-- Só a hora do servidor vale para updated_at (mesma função de products).
drop trigger if exists offer_drafts_updated_at on public.offer_drafts;
create trigger offer_drafts_updated_at
  before update on public.offer_drafts
  for each row execute function public.update_updated_at_column();

drop trigger if exists offer_memories_updated_at on public.offer_memories;
create trigger offer_memories_updated_at
  before update on public.offer_memories
  for each row execute function public.update_updated_at_column();

alter table public.offer_drafts enable row level security;
alter table public.offer_memories enable row level security;
grant select, insert, update, delete on public.offer_drafts to authenticated;
grant select, insert, update, delete on public.offer_memories to authenticated;

drop policy if exists "Users manage own offer drafts" on public.offer_drafts;
create policy "Users manage own offer drafts" on public.offer_drafts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own offer memories" on public.offer_memories;
create policy "Users manage own offer memories" on public.offer_memories
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Tabelas novas não entram no laço da migração da conta única: cada uma
-- recebe aqui a mesma política restritiva.
drop policy if exists "Somente conta autorizada" on public.offer_drafts;
create policy "Somente conta autorizada" on public.offer_drafts
  as restrictive for all to authenticated
  using ((select public.nodus_usuario_autorizado()))
  with check ((select public.nodus_usuario_autorizado()));

drop policy if exists "Somente conta autorizada" on public.offer_memories;
create policy "Somente conta autorizada" on public.offer_memories
  as restrictive for all to authenticated
  using ((select public.nodus_usuario_autorizado()))
  with check ((select public.nodus_usuario_autorizado()));

-- Marca como usadas hoje as memórias das ofertas que estão na tela.
create or replace function public.marcar_uso_memorias_ofertas(p_chaves text[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  usuario uuid := (select auth.uid());
  marcadas integer;
begin
  if usuario is null then
    raise exception 'Sessão expirada';
  end if;

  update public.offer_memories m
  set last_used_on = current_date
  where m.user_id = usuario
    and m.offer_key = any (p_chaves)
    and m.last_used_on < current_date;
  get diagnostics marcadas = row_count;
  return marcadas;
end;
$$;

-- Remove memórias sem uso há p_dias e, acima do teto, as de uso mais antigo
-- (contando nomes de oferta, somando os três tipos).
create or replace function public.podar_memorias_ofertas(
  p_dias integer default 150,
  p_limite integer default 5000
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  usuario uuid := (select auth.uid());
  vencidas integer;
  excedentes integer;
begin
  if usuario is null then
    raise exception 'Sessão expirada';
  end if;

  delete from public.offer_memories m
  where m.user_id = usuario
    and m.last_used_on < current_date - greatest(p_dias, 1);
  get diagnostics vencidas = row_count;

  delete from public.offer_memories m
  where m.user_id = usuario
    and m.offer_key not in (
      select r.offer_key
      from public.offer_memories r
      where r.user_id = usuario
      group by r.offer_key
      order by max(r.last_used_on) desc, r.offer_key
      limit greatest(p_limite, 1)
    );
  get diagnostics excedentes = row_count;

  return vencidas + excedentes;
end;
$$;

revoke all on function public.marcar_uso_memorias_ofertas(text[]) from public;
revoke all on function public.podar_memorias_ofertas(integer, integer) from public;
revoke execute on function public.marcar_uso_memorias_ofertas(text[]) from anon;
revoke execute on function public.podar_memorias_ofertas(integer, integer) from anon;
grant execute on function public.marcar_uso_memorias_ofertas(text[]) to authenticated;
grant execute on function public.podar_memorias_ofertas(integer, integer) to authenticated;

notify pgrst, 'reload schema';
