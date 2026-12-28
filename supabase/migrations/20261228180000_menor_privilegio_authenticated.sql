-- Menor privilégio para `authenticated` (auditoria de 28/12/2026, item L7).
--
-- As migrações concedem só SELECT, INSERT, UPDATE e DELETE, mas os privilégios
-- padrão do Supabase também deram TRUNCATE, TRIGGER, REFERENCES e MAINTAIN em
-- cada tabela criada. O app não usa nenhum dos quatro, e o RLS não vale para
-- TRUNCATE: uma função futura que o executasse com os direitos do usuário
-- apagaria a tabela sem passar pelas políticas.
--
-- SELECT, INSERT, UPDATE, DELETE, políticas e dados não mudam.
-- MAINTAIN existe a partir do Postgres 17 (versão de produção e da CI).
-- Pode rodar mais de uma vez.

revoke truncate, trigger, references, maintain on table
  public.catalog_imports,
  public.club_carousels,
  public.image_candidates,
  public.offer_drafts,
  public.offer_match_memory,
  public.offer_memories,
  public.offer_runs,
  public.products
from authenticated;

-- Tabelas novas criadas por `postgres` (SQL Editor e migrações) já nascem sem
-- os quatro. Os padrões de `supabase_admin` são da plataforma e não podem ser
-- alterados por aqui.
alter default privileges for role postgres in schema public
  revoke truncate, trigger, references, maintain on tables from authenticated;
