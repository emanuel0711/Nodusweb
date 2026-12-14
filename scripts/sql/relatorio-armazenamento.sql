-- Relatório de armazenamento (só leitura). Pode rodar no SQL Editor quando
-- quiser acompanhar o uso do plano gratuito (500 MB de banco).

-- 1. Tamanho do banco e das maiores tabelas.
select pg_size_pretty(pg_database_size(current_database())) as banco;

select n.nspname || '.' || c.relname as tabela,
       pg_size_pretty(pg_total_relation_size(c.oid)) as tamanho,
       c.reltuples::bigint as linhas_aprox
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema')
order by pg_total_relation_size(c.oid) desc
limit 10;

-- 2. Memória de códigos das ofertas (offer_match_memory): uso e idade.
--    Escolhas validadas; o relatório não apaga nada.
with codigos_do_catalogo as (
  select internal_code as codigo from public.products where internal_code is not null
  union
  select ean from public.products where ean is not null
  union
  select unnest(additional_eans) from public.products
)
select count(*) as escolhas,
       pg_size_pretty(pg_total_relation_size('public.offer_match_memory')) as tamanho,
       min(updated_at)::date as mais_antiga,
       count(*) filter (where updated_at < now() - interval '150 days') as sem_mudanca_ha_150_dias,
       count(*) filter (where cardinality(codes) = 0) as sem_codigos,
       count(*) filter (
         where cardinality(codes) > 0
           and not exists (
             select 1 from unnest(codes) c join codigos_do_catalogo k on k.codigo = c
           )
       ) as todos_os_codigos_fora_do_catalogo
from public.offer_match_memory;

-- 3. Histórico do pg_cron (limpo todo dia pelo job "limpar-logs-do-cron").
select count(*) as execucoes_guardadas,
       min(start_time)::date as mais_antiga,
       pg_size_pretty(pg_total_relation_size('cron.job_run_details')) as tamanho
from cron.job_run_details;

select jobname, schedule, command from cron.job order by jobname;
