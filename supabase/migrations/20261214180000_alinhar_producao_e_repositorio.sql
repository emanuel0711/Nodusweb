-- Alinha o banco de produção e o repositório (auditoria de 14/12/2026).
--
-- Comparação feita só com leitura: as 26 migrações do repositório aplicadas
-- num Postgres limpo x o banco de produção. Funções, políticas, grants,
-- colunas, restrições e gatilhos já eram idênticos. Sobraram 4 diferenças:
--
-- 1. RLS desligado em private.usuarios_autorizados e private.cadastros_permitidos
--    em produção (a migração de acesso restrito liga). Não era explorável: o
--    schema private não tem USAGE nem grants para anon/authenticated.
-- 2. Três índices que só existem no repositório: products_promotion_code_idx
--    (duplicado de products_user_promotion_code_idx; produção já o tinha
--    apagado) e os índices de coluna única image_status/image_search_version,
--    que produção nunca criou e nenhuma consulta usa sozinha.
-- 3. Padrão de products.image_search_version: 2 em produção, 1 no repositório.
--    O app sempre grava a versão explicitamente (VERSAO_BUSCA = 4).
-- 4. Produção tem private.requeue_stale_image_processing() e um job do pg_cron
--    a cada 5 minutos que nenhum arquivo do repositório cria.
--
-- Tudo aqui é idempotente: em produção só o item 1 muda alguma coisa; num
-- banco novo criado pelo repositório, os itens 2 a 4 o deixam igual a produção.

-- 1. RLS nas tabelas privadas (defesa extra; sem políticas = ninguém além do
--    dono e das funções SECURITY DEFINER lê ou escreve).
alter table private.usuarios_autorizados enable row level security;
alter table private.cadastros_permitidos enable row level security;

-- 2. Índices que produção não tem.
drop index if exists public.products_promotion_code_idx;
drop index if exists public.idx_products_image_status;
drop index if exists public.idx_products_image_search_version;

-- 3. Mesmo padrão de produção.
alter table public.products alter column image_search_version set default 2;

-- 4. Devolve à fila imagens presas em "processing" há mais de 30 minutos.
--    Mesmo corpo, byte a byte, da versão em produção.
create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create or replace function private.requeue_stale_image_processing()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
DECLARE
  affected integer;
BEGIN
  UPDATE public.products
  SET image_status = 'pending'
  WHERE image_status = 'processing'
    AND image_url IS NULL
    AND image_last_checked_at < now() - interval '30 minutes';

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

revoke all on function private.requeue_stale_image_processing() from public;
revoke all on function private.requeue_stale_image_processing() from anon, authenticated;

-- O job só é criado onde o pg_cron existe (produção já tem o job; um banco
-- local sem a extensão segue sem ele).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- SQL dinâmico: sem a extensão, cron.job nem existe para ser compilado.
    execute $sql$
      select cron.schedule(
        'requeue-stale-image-processing',
        '*/5 * * * *',
        'select private.requeue_stale_image_processing();'
      )
      where not exists (
        select 1 from cron.job where jobname = 'requeue-stale-image-processing'
      )
    $sql$;
  end if;
end;
$$;
