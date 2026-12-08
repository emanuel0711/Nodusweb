-- Acesso restrito a uma única conta interna (08/12/2026).
--
-- 1. Lista de contas autorizadas em um schema que a API (PostgREST) não expõe.
-- 2. RPC `nodus_usuario_autorizado()` que o app consulta no login, nas rotas
--    protegidas e nas server functions.
-- 3. Políticas RLS RESTRICTIVE em todas as tabelas do schema `public` com RLS:
--    somam-se às políticas por usuário existentes, então mesmo uma conta criada
--    por engano não lê nem grava nada.
-- 4. Gatilho em `auth.users` que recusa novas contas (cadastro público desligado
--    também no banco, além do painel do Supabase).
--
-- IMPORTANTE: esta migração NÃO cadastra a sua conta (o repositório é público e
-- não guarda e-mail). Rode, na mesma execução, o passo "Liberar a conta" de
-- docs/seguranca/ACESSO-RESTRITO.md. Até lá, ninguém vê dados no app.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.usuarios_autorizados (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  criado_em timestamptz not null default now()
);
revoke all on table private.usuarios_autorizados from public, anon, authenticated;
-- Defesa extra: as funções SECURITY DEFINER rodam como dono da tabela e ignoram o RLS.
alter table private.usuarios_autorizados enable row level security;

-- E-mails que o gatilho deixa criar conta. Vazia = ninguém cria conta.
create table if not exists private.cadastros_permitidos (
  email text primary key check (email = lower(email)),
  criado_em timestamptz not null default now()
);
revoke all on table private.cadastros_permitidos from public, anon, authenticated;
alter table private.cadastros_permitidos enable row level security;

create or replace function public.nodus_usuario_autorizado()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.usuarios_autorizados a
    where a.user_id = (select auth.uid())
  );
$$;
revoke all on function public.nodus_usuario_autorizado() from public, anon;
revoke execute on function public.nodus_usuario_autorizado() from anon;
grant execute on function public.nodus_usuario_autorizado() to authenticated;

-- Política restritiva em toda tabela de `public` que já usa RLS.
do $$
declare
  tabela record;
begin
  for tabela in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    execute format('drop policy if exists "Somente conta autorizada" on public.%I', tabela.relname);
    execute format(
      'create policy "Somente conta autorizada" on public.%I as restrictive for all to authenticated '
      'using ((select public.nodus_usuario_autorizado())) '
      'with check ((select public.nodus_usuario_autorizado()))',
      tabela.relname
    );
  end loop;

  for tabela in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  loop
    raise warning 'Tabela public.% está sem RLS: revise antes de usar o app.', tabela.relname;
  end loop;
end
$$;

-- Nenhuma tabela de `public` fica legível pelo papel anônimo.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon;

-- Cadastro bloqueado no banco: vale para /auth/v1/signup, login social e
-- login anônimo, mesmo se a opção do painel for religada por engano.
create or replace function private.bloquear_novas_contas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is not null
    and exists (select 1 from private.cadastros_permitidos p where p.email = lower(new.email))
  then
    return new;
  end if;
  raise exception 'Cadastro desativado no Nódus' using errcode = '42501';
end;
$$;
revoke all on function private.bloquear_novas_contas() from public, anon, authenticated;

drop trigger if exists nodus_bloquear_novas_contas on auth.users;
create trigger nodus_bloquear_novas_contas
  before insert on auth.users
  for each row execute function private.bloquear_novas_contas();
