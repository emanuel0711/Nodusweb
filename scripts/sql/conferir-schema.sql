-- Confere se o banco está igual ao repositório (supabase/migrations).
-- Só leitura: pode rodar no SQL Editor de produção quando quiser.
-- Resultado esperado: todas as linhas com status = 'ok'.
--
-- A CI aplica todas as migrações num Postgres limpo e roda esta mesma
-- consulta. Se uma migração nova mudar o schema de propósito, atualize a
-- tabela "esperado" com a consulta do comentário no fim.
-- Assinatura = md5 das colunas, restrições, índices, políticas, RLS, funções
-- (corpo incluso), permissões (e as padrão de tabelas novas, 'defacl') e
-- gatilhos dos schemas public e private. As permissões saem do catálogo do
-- Postgres porque information_schema não mostra MAINTAIN.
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
 select 'tblacl', n.nspname||'.'||t.relname||'.'||g.grantee::regrole::text, string_agg(g.privilege_type, ',' order by g.privilege_type collate "C")
   from pg_class t join s n on n.oid=t.relnamespace cross join lateral aclexplode(t.relacl) g
   where t.relkind='r' and g.grantee<>0 and g.grantee::regrole::text in ('anon','authenticated','service_role') group by n.nspname, t.relname, g.grantee
 union all
 select 'defacl', d.defaclrole::regrole::text||'.'||n.nspname||'.'||g.grantee::regrole::text, string_agg(g.privilege_type, ',' order by g.privilege_type collate "C")
   from pg_default_acl d join s n on n.oid=d.defaclnamespace cross join lateral aclexplode(d.defaclacl) g
   where d.defaclobjtype='r' and d.defaclrole::regrole::text='postgres' and g.grantee<>0 and g.grantee::regrole::text in ('anon','authenticated','service_role') group by d.defaclrole, n.nspname, g.grantee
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
    ('col', 81, 'd09e4f1e160901cda2a29359bda33d53'),
    ('con', 35, '5b643ded38f4014b8a4b36d35f221944'),
    ('defacl', 2, '6032ffe0367746c78963d83626c7b3cd'),
    ('fn', 12, 'f71f9354b97e5d70e03a498373f95050'),
    ('fnacl', 12, '050dbd4ab10a497a28b0122c463dc111'),
    ('idx', 23, '1d062c48196ec2d8cec0eae84e6801ac'),
    ('pol', 16, '596268cc1acce7ba524ad86d7496a387'),
    ('rls', 10, '80a90c50ee93bbc59079d9fad93a37d3'),
    ('schemaacl', 2, 'd067198bc63cfacca19136ef3d07b246'),
    ('tblacl', 16, '65d661bc29c1f1ee4953d10f6c2227a4'),
    ('trg', 4, '907ba79c8909cb044b9c1d8f04176f05')
)
select coalesce(e.tipo, a.tipo) as tipo,
       case when e.assinatura = a.assinatura then 'ok' else 'DIFERENTE' end as status,
       e.itens as itens_esperados, a.itens as itens_no_banco
from esperado e full join atual a on a.tipo = e.tipo
order by 1;

-- Para gerar a tabela "esperado" depois de uma migração nova, rode no banco
-- já migrado a mesma consulta trocando o select final por:
--   select tipo, itens, assinatura from atual order by tipo collate "C";
