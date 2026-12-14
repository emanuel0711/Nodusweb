-- Confere se o banco está igual ao repositório (supabase/migrations).
-- Só leitura: pode rodar no SQL Editor de produção quando quiser.
-- Resultado esperado: todas as linhas com status = 'ok'.
--
-- A CI aplica todas as migrações num Postgres limpo e roda esta mesma
-- consulta. Se uma migração nova mudar o schema de propósito, atualize a
-- tabela "esperado" com a consulta do comentário no fim.
-- Assinatura = md5 das colunas, restrições, índices, políticas, RLS, funções
-- (corpo incluso), permissões e gatilhos dos schemas public e private.
with x as (
with s as (select oid, nspname from pg_namespace where nspname in ('public','private'))
select kind||' | '||k||' | '||coalesce(v,'') as linha from (
 select 'col' kind, c.table_schema||'.'||c.table_name||'.'||c.column_name k, c.data_type||' null='||c.is_nullable||' def='||coalesce(c.column_default,'') v
   from information_schema.columns c where c.table_schema in ('public','private')
 union all
 select 'con', n.nspname||'.'||t.relname||'.'||co.conname, pg_get_constraintdef(co.oid)
   from pg_constraint co join pg_class t on t.oid=co.conrelid join s n on n.oid=t.relnamespace
 union all
 select 'idx', schemaname||'.'||indexname, indexdef from pg_indexes where schemaname in ('public','private')
 union all
 select 'pol', schemaname||'.'||tablename||'.'||policyname, permissive||' '||cmd||' '||roles::text||' q='||coalesce(qual,'')||' c='||coalesce(with_check,'') from pg_policies where schemaname in ('public','private')
 union all
 select 'rls', n.nspname||'.'||t.relname, t.relrowsecurity::text||'/'||t.relforcerowsecurity::text from pg_class t join s n on n.oid=t.relnamespace where t.relkind='r'
 union all
 select 'fn', n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
   'secdef='||p.prosecdef::text||' vol='||p.provolatile::text||' cfg='||coalesce(array_to_string(p.proconfig,','),'')||' ret='||pg_get_function_result(p.oid)||' src='||md5(regexp_replace(p.prosrc,'\s+',' ','g'))
   from pg_proc p join s n on n.oid=p.pronamespace
 union all
 select 'fnacl', n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
   (select string_agg(r, ',' order by r collate "C") from (select distinct g.grantee::regrole::text r from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) g where g.grantee<>0 and g.grantee::regrole::text in ('anon','authenticated','service_role') union select 'PUBLIC' from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) g where g.grantee=0) x)
   from pg_proc p join s n on n.oid=p.pronamespace
 union all
 select 'tblacl', table_schema||'.'||table_name||'.'||grantee, string_agg(privilege_type::text, ',' order by privilege_type::text collate "C") from information_schema.role_table_grants where table_schema in ('public','private') and grantee in ('anon','authenticated','service_role') group by 1,2
 union all
 select 'trg', n.nspname||'.'||t.relname||'.'||tg.tgname, pg_get_triggerdef(tg.oid) from pg_trigger tg join pg_class t on t.oid=tg.tgrelid join pg_namespace n on n.oid=t.relnamespace where not tg.tgisinternal and n.nspname in ('public','private','auth')
 union all
 select 'schemaacl', nspname, (select string_agg(r, ',' order by r collate "C") from (select distinct g.grantee::regrole::text r from aclexplode(n.nspacl) g where g.grantee<>0 and g.grantee::regrole::text in ('anon','authenticated','service_role')) y) from pg_namespace n where nspname in ('public','private')
) x
), atual as (
  select split_part(linha,' | ',1) as tipo, count(*) as itens,
         md5(string_agg(linha, E'\n' order by linha collate "C")) as assinatura
  from x group by 1
), esperado(tipo, itens, assinatura) as (
  values
    ('col', 70, '2e306224816e47a96f556612be9f6c03'),
    ('con', 25, 'adf3e969f1381ad9cf001d934526372e'),
    ('fn', 8, '21c883d2fe8e13edfb34ba06ac6092cf'),
    ('fnacl', 8, 'da90467be83202e11a4a21e29b941459'),
    ('idx', 21, '66752d224917bfdfd397772a8b7ec7ff'),
    ('pol', 12, '840324e1c05d341faeea7a99125c5127'),
    ('rls', 8, '1ac73eb3a449431ab7b745e0ca50ae33'),
    ('schemaacl', 2, 'd067198bc63cfacca19136ef3d07b246'),
    ('tblacl', 12, '49679a38c150923a5c46a15edcf3b416'),
    ('trg', 2, '293e7f1dfac6ad21dc49a026f40baf36')
)
select coalesce(e.tipo, a.tipo) as tipo,
       case when e.assinatura = a.assinatura then 'ok' else 'DIFERENTE' end as status,
       e.itens as itens_esperados, a.itens as itens_no_banco
from esperado e full join atual a on a.tipo = e.tipo
order by 1;

-- Para gerar a tabela "esperado" depois de uma migração nova, rode no banco
-- já migrado a mesma consulta trocando o select final por:
--   select tipo, itens, assinatura from atual order by tipo collate "C";
