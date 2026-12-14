-- O mínimo do Supabase para aplicar supabase/migrations num Postgres limpo
-- (job "Migrações num Postgres limpo" da CI). Não é usado em produção.
--
-- - Papéis anon, authenticated e service_role, com os mesmos privilégios
--   padrão que o Supabase dá no schema public.
-- - auth.users e auth.uid(), usados pelas tabelas, políticas e funções.
-- - Sem pg_cron: a migração de 14/12/2026 só cria o job onde a extensão existe.
do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
  end if;
end;
$$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  created_at timestamptz default now()
);
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
