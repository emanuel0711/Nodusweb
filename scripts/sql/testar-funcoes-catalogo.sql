-- Testa resumo_categorias_catalogo e conflitos_catalogo (CI, banco limpo já
-- migrado). Cada falha interrompe com erro. Roda numa transação desfeita no
-- fim: não deixa dados.
begin;

insert into private.cadastros_permitidos(email)
  values ('a@teste.invalid'), ('b@teste.invalid'), ('c@teste.invalid');
insert into auth.users(id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@teste.invalid'),
  ('22222222-2222-4222-8222-222222222222', 'b@teste.invalid'),
  ('33333333-3333-4333-8333-333333333333', 'c@teste.invalid');
-- A e B autorizadas (cada uma só vê o próprio catálogo); C não.
insert into private.usuarios_autorizados(user_id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@teste.invalid'),
  ('22222222-2222-4222-8222-222222222222', 'b@teste.invalid');

-- Sem o gatilho, updated_at só muda quando o teste manda. Com ele, qualquer
-- mudança alteraria a assinatura e esconderia uma coluna esquecida.
alter table public.products disable trigger update_products_updated_at;

insert into public.products(
  id, user_id, internal_code, promotion_code, ean, additional_eans, description, unit,
  unit_price, category, image_url, cost, stock_quantity, stock_updated_at, updated_at
)
select
  ('a0000000-0000-4000-8000-00000000000' || n)::uuid,
  '11111111-1111-4111-8111-111111111111',
  '10' || n, 'P' || n, '789' || n, array['1', '2'], 'PRODUTO ' || n, 'UN',
  n, case when n <= 3 then 'BEBIDAS' when n <= 5 then 'LIMPEZA' end,
  'https://exemplo.invalid/' || n || '.jpg', n, n,
  '2026-01-02 03:04:05.000006+00', '2026-01-02 03:04:05.000006+00'
from generate_series(1, 6) n;
insert into public.products(user_id, description, category) values
  ('22222222-2222-4222-8222-222222222222', 'PRODUTO DE B', 'BEBIDAS'),
  ('33333333-3333-4333-8333-333333333333', 'PRODUTO DE C', 'BEBIDAS');

-- {"BEBIDAS": "total/assinatura", ...}; categoria nula vira "(nula)".
create function pg_temp.resumo() returns jsonb language sql as $$
  select coalesce(
    jsonb_object_agg(coalesce(categoria, '(nula)'), total || '/' || assinatura), '{}'
  )
  from public.resumo_categorias_catalogo();
$$;
create temporary table copia as
  select * from public.products where user_id = '11111111-1111-4111-8111-111111111111';
grant select on copia to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true) \g /dev/null

-- Uma linha por categoria, em ordem, com a nula no fim.
do $$
begin
  if (select array_agg(coalesce(categoria, '(nula)') || total::text order by ordem)
      from public.resumo_categorias_catalogo() with ordinality r(categoria, total, assinatura, ordem))
     is distinct from array['BEBIDAS3', 'LIMPEZA2', '(nula)1'] then
    raise exception 'resumo com categorias, totais ou ordem errados';
  end if;
end;
$$;

-- Cada mudança altera BEBIDAS e não altera LIMPEZA. Cada uma é desfeita antes
-- da próxima.
do $$
declare
  antes jsonb := pg_temp.resumo();
  depois jsonb;
  comando text;
  mudancas text[] := array[
    $c$ set id = 'a0000000-0000-4000-8000-0000000000ff' $c$,
    $c$ set updated_at = updated_at + interval '1 microsecond' $c$,
    $c$ set internal_code = '0101' $c$,
    $c$ set internal_code = null $c$,
    $c$ set promotion_code = 'P9' $c$,
    $c$ set ean = '7890' $c$,
    $c$ set additional_eans = array['2', '1'] $c$,
    $c$ set additional_eans = array['1,2'] $c$,
    $c$ set additional_eans = '{}' $c$,
    $c$ set description = 'produto 1' $c$,
    $c$ set unit = 'KG' $c$,
    $c$ set unit_price = 1.01 $c$,
    $c$ set image_url = null $c$,
    $c$ set cost = null $c$,
    $c$ set stock_quantity = 1.001 $c$,
    $c$ set stock_updated_at = stock_updated_at + interval '1 microsecond' $c$,
    $c$ set stock_updated_at = null $c$,
    $c$ set category = null $c$,
    $c$ set category = 'NOVA' $c$,
    -- Mesmos textos em colunas vizinhas trocadas.
    $c$ set internal_code = promotion_code, promotion_code = internal_code $c$
  ];
begin
  foreach comando in array mudancas loop
    begin
      execute 'update public.products' || comando
        || $c$ where id = 'a0000000-0000-4000-8000-000000000001' $c$;
      depois := pg_temp.resumo();
      if depois->'BEBIDAS' is not distinct from antes->'BEBIDAS' then
        raise exception 'assinatura não mudou com: %', comando;
      end if;
      if depois->'LIMPEZA' is distinct from antes->'LIMPEZA' then
        raise exception 'outra categoria mudou com: %', comando;
      end if;
      raise exception 'desfazer' using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
    if pg_temp.resumo() is distinct from antes then
      raise exception 'assinatura não voltou depois de: %', comando;
    end if;
  end loop;

  -- Nulo e vazio são valores diferentes.
  begin
    update public.products set unit = null where id = 'a0000000-0000-4000-8000-000000000001';
    depois := pg_temp.resumo();
    update public.products set unit = '' where id = 'a0000000-0000-4000-8000-000000000001';
    if pg_temp.resumo()->'BEBIDAS' is not distinct from depois->'BEBIDAS' then
      raise exception 'nulo e vazio deram a mesma assinatura';
    end if;
    raise exception 'desfazer' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- Mover para outra categoria muda as duas; coluna que o app não carrega, nenhuma.
  begin
    update public.products set category = 'LIMPEZA'
      where id = 'a0000000-0000-4000-8000-000000000001';
    depois := pg_temp.resumo();
    if depois->'BEBIDAS' is not distinct from antes->'BEBIDAS'
       or depois->'LIMPEZA' is not distinct from antes->'LIMPEZA'
       or depois->'(nula)' is distinct from antes->'(nula)' then
      raise exception 'mover de categoria deveria mudar só a origem e o destino';
    end if;
    raise exception 'desfazer' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  begin
    update public.products set image_search_version = 9;
    if pg_temp.resumo() is distinct from antes then
      raise exception 'coluna não carregada pelo app não deveria mudar a assinatura';
    end if;
    raise exception 'desfazer' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
end;
$$;

-- Entrar, sair e voltar: a assinatura acompanha o conteúdo, não a ordem física
-- nem a maior data.
do $$
declare
  antes jsonb := pg_temp.resumo();
begin
  insert into public.products(id, user_id, description, category, updated_at) values (
    'a0000000-0000-4000-8000-000000000009', '11111111-1111-4111-8111-111111111111',
    'NOVO', 'BEBIDAS', '2020-01-01 00:00:00+00'
  );
  if pg_temp.resumo()->'BEBIDAS' is not distinct from antes->'BEBIDAS' then
    raise exception 'inserir com data antiga deveria mudar a assinatura';
  end if;
  delete from public.products where id = 'a0000000-0000-4000-8000-000000000009';
  if pg_temp.resumo() is distinct from antes then
    raise exception 'apagar a linha inserida deveria devolver a assinatura';
  end if;

  delete from public.products where id = 'a0000000-0000-4000-8000-000000000002';
  if pg_temp.resumo()->'BEBIDAS' is not distinct from antes->'BEBIDAS' then
    raise exception 'apagar deveria mudar a assinatura';
  end if;
  delete from public.products;
  if pg_temp.resumo() <> '{}' then
    raise exception 'catálogo vazio não tem categorias';
  end if;
  insert into public.products select * from copia order by id desc;
  if pg_temp.resumo() is distinct from antes then
    raise exception 'as mesmas linhas em outra ordem deveriam dar a mesma assinatura';
  end if;
end;
$$;

-- Configurações da sessão que mudam o texto de datas e números.
do $$
declare
  antes jsonb := pg_temp.resumo();
begin
  perform set_config('timezone', 'America/Sao_Paulo', true);
  if pg_temp.resumo() is distinct from antes then raise exception 'mudou com o fuso'; end if;
  perform set_config('timezone', 'Asia/Kolkata', true);
  perform set_config('datestyle', 'SQL, DMY', true);
  perform set_config('extra_float_digits', '-15', true);
  if pg_temp.resumo() is distinct from antes then raise exception 'mudou com a sessão'; end if;
end;
$$;

-- Importar e desfazer pelas funções do app, com o gatilho de updated_at ligado.
reset role;
alter table public.products enable trigger update_products_updated_at;
set local role authenticated;
do $$
declare
  antes jsonb := pg_temp.resumo();
  importado jsonb;
  desfeito jsonb;
begin
  perform public.import_catalog(
    'bebidas.xlsx', 'BEBIDAS',
    '[{"description": "PRODUTO 1", "category": "BEBIDAS", "unit_price": 50, "match_key": "x",
       "existing_id": "a0000000-0000-4000-8000-000000000001"},
      {"description": "RECEM CHEGADO", "category": "BEBIDAS", "match_key": "y"}]'
  );
  importado := pg_temp.resumo();
  perform public.undo_catalog_import((select id from public.catalog_imports));
  desfeito := pg_temp.resumo();
  if importado->'BEBIDAS' is not distinct from antes->'BEBIDAS'
     or desfeito->'BEBIDAS' is not distinct from importado->'BEBIDAS' then
    raise exception 'importar e desfazer deveriam mudar a assinatura';
  end if;
  if importado - 'BEBIDAS' is distinct from antes - 'BEBIDAS'
     or desfeito - 'BEBIDAS' is distinct from antes - 'BEBIDAS' then
    raise exception 'importar uma categoria não deveria mudar as outras';
  end if;
end;
$$;

-- Conflitos: o começo do id diz o que se espera (c = conflito, d = sem conflito).
delete from public.products;
insert into public.products(
  id, user_id, category, description, internal_code, unit, unit_price, cost, stock_quantity
)
select v.id::uuid, '11111111-1111-4111-8111-111111111111', v.category, v.description,
  v.internal_code, v.unit, v.unit_price, v.cost, v.stock_quantity
from (values
  -- Categoria nula e vazia são a mesma; acento, caixa e pontuação não contam.
  ('c0000000-0000-4000-8000-000000000001', null, 'AÇÚCAR 1KG', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-000000000002', '', 'acucar - 1kg.', null, 'UN', 2, 1, 1),
  -- Acento separado da letra e espaço rígido; preço nulo x preenchido.
  ('c0000000-0000-4000-8000-000000000003', 'A', 'CAFÉ TORRADO', null, 'UN', null, 1, 1),
  ('c0000000-0000-4000-8000-000000000004', 'A', E'Cafe\u0301\u00A0 torrado', null, 'UN', 5, 1, 1),
  -- Letra acentuada fora do português.
  ('c0000000-0000-4000-8000-000000000005', 'A', E'\u1E9Ei\u0327 \u01CDgua', '1', 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-000000000006', 'A', E'\u2013I \u1EA6GUA', '2', 'UN', 1, 1, 1),
  -- Código vazio x nulo.
  ('c0000000-0000-4000-8000-000000000007', 'A', 'LEITE', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-000000000008', 'A', 'LEITE', '', 'UN', 1, 1, 1),
  -- Basta um diferente: o grupo vem inteiro.
  ('c0000000-0000-4000-8000-000000000009', 'A', 'OLEO', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-00000000000a', 'A', 'OLEO', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-00000000000b', 'A', 'OLEO', null, 'KG', 1, 1, 1),
  ('c0000000-0000-4000-8000-00000000000c', 'A', 'SAL', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-00000000000d', 'A', 'SAL', null, 'UN', 1, 2, 1),
  ('c0000000-0000-4000-8000-00000000000e', 'A', 'VINHO', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-00000000000f', 'A', 'VINHO', null, 'UN', 1, 1, 1.5),
  -- Unidade, custo ou estoque preenchido só em um dos dois.
  ('c0000000-0000-4000-8000-000000000010', 'A', 'MEL', null, null, 1, 1, 1),
  ('c0000000-0000-4000-8000-000000000011', 'A', 'MEL', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-000000000012', 'A', 'CHA', null, 'UN', 1, null, 1),
  ('c0000000-0000-4000-8000-000000000013', 'A', 'CHA', null, 'UN', 1, 1, 1),
  ('c0000000-0000-4000-8000-000000000014', 'A', 'UVA', null, 'UN', 1, 1, null),
  ('c0000000-0000-4000-8000-000000000015', 'A', 'UVA', null, 'UN', 1, 1, 1),
  -- 1.0 e 1.00 são o mesmo número.
  ('d0000000-0000-4000-8000-000000000001', 'A', 'ARROZ', null, 'UN', 1, 1, 1.0),
  ('d0000000-0000-4000-8000-000000000002', 'A', 'ARROZ', null, 'UN', 1, 1, 1.00),
  -- Mesma descrição em outra categoria; produto sozinho.
  ('d0000000-0000-4000-8000-000000000003', 'B', 'ARROZ', '9', 'KG', 9, 9, 9),
  ('d0000000-0000-4000-8000-000000000004', 'B', 'SOZINHO', null, 'UN', 1, 1, 1)
) v(id, category, description, internal_code, unit, unit_price, cost, stock_quantity);
do $$
begin
  if exists (
    (select id from public.conflitos_catalogo()
     except select id from public.products where id::text like 'c%')
    union all
    (select id from public.products where id::text like 'c%'
     except select id from public.conflitos_catalogo())
  ) or (select count(*) from public.conflitos_catalogo()) <> 21 then
    raise exception 'conflitos diferentes do esperado';
  end if;
  if (select array_agg(id order by ordem) from (
        select c.id, row_number() over () as ordem from public.conflitos_catalogo() c) x)
     is distinct from
     (select array_agg(id order by description, id) from public.products where id::text like 'c%')
  then
    raise exception 'conflitos fora da ordem descrição, id';
  end if;
end;
$$;

-- B vê só o próprio produto; C (não autorizada) e sessão sem usuário, nada.
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true) \g /dev/null
do $$
begin
  if (select array_agg(categoria || total) from public.resumo_categorias_catalogo())
       is distinct from array['BEBIDAS1']
     or exists (select 1 from public.conflitos_catalogo()) then
    raise exception 'B deveria ver só o próprio catálogo';
  end if;
  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  if exists (select 1 from public.resumo_categorias_catalogo())
     or exists (select 1 from public.conflitos_catalogo()) then
    raise exception 'conta não autorizada não pode ver o catálogo';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if exists (select 1 from public.resumo_categorias_catalogo())
     or exists (select 1 from public.conflitos_catalogo()) then
    raise exception 'sessão sem usuário não pode ver o catálogo';
  end if;
end;
$$;

-- Sem login (anon): nem executa as funções.
reset role;
set local role anon;
do $$
begin
  begin
    perform public.resumo_categorias_catalogo();
    raise exception 'anon não pode executar resumo_categorias_catalogo';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.conflitos_catalogo();
    raise exception 'anon não pode executar conflitos_catalogo';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
\echo 'Resumo e conflitos do catálogo ok.'
