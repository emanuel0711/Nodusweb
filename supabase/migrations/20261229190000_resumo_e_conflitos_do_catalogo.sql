-- Resumo por categoria e conflitos do catálogo calculados no banco (auditoria
-- de 28/12/2026, itens M9, M10 e M11). Antes o app baixava o catálogo inteiro
-- para saber o que mudou, listar os arquivos e achar cadastros divergentes.
--
-- - resumo_categorias_catalogo: total e assinatura de cada categoria. O app
--   só baixa de novo as categorias cuja assinatura mudou.
-- - conflitos_catalogo: cadastros da mesma categoria e descrição com código,
--   unidade, preço, custo ou estoque diferentes.
--
-- Só cria duas funções de leitura: não muda dados, tabelas, políticas nem
-- regras de correspondência. As duas rodam com os direitos de quem chama, então
-- o RLS de products continua valendo.
-- Pode rodar mais de uma vez.

create or replace function public.resumo_categorias_catalogo()
returns table (categoria text, total bigint, assinatura text)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.category,
    count(*),
    -- A soma não depende da ordem das linhas. O id entra em cada hash, então
    -- não há duas linhas iguais. max(updated_at) não serviria: não percebe
    -- linha apagada nem linha restaurada com a data antiga.
    sum(
      pg_catalog.hashtextextended(
        -- O texto de row() separa os campos sem ambiguidade e distingue nulo
        -- de vazio. As datas viram segundos (numeric exato) porque o texto de
        -- timestamptz muda com o fuso da sessão.
        row(
          p.id,
          extract(epoch from p.updated_at),
          p.internal_code,
          p.promotion_code,
          p.ean,
          p.additional_eans,
          p.description,
          p.unit,
          p.unit_price,
          p.category,
          p.image_url,
          p.cost,
          p.stock_quantity,
          extract(epoch from p.stock_updated_at)
        )::text,
        0
      )
    )::text
  from public.products p
  where p.user_id = (select auth.uid())
  group by p.category
  order by p.category nulls last;
$$;

create or replace function public.conflitos_catalogo()
returns setof public.products
language sql
stable
security invoker
set search_path = ''
as $$
  with cadastros as materialized (
    select
      p.id,
      -- O app trata categoria nula e vazia como a mesma.
      coalesce(p.category, '') as categoria,
      -- Mesma conta de normalizarTexto (src/shared/texto.ts): decompõe, tira
      -- os acentos U+0300 a U+036F, minúsculas, e o resto vira espaço. Pode
      -- agrupar mais que o app, nunca menos: o app reagrupa o que recebe.
      -- catalog_product_match_key não serve: só conhece parte dos acentos.
      -- collate "C" limita lower() a A-Z em qualquer idioma do banco.
      pg_catalog.btrim(
        pg_catalog.regexp_replace(
          pg_catalog.lower(
            pg_catalog.regexp_replace(
              normalize(p.description, nfd), '[\u0300-\u036f]', '', 'g'
            ) collate "C"
          ),
          '[^a-z0-9]+', ' ', 'g'
        )
      ) as descricao,
      p.internal_code,
      p.unit,
      p.unit_price,
      p.cost,
      p.stock_quantity
    from public.products p
    where p.user_id = (select auth.uid())
  ),
  divergentes as (
    select c.categoria, c.descricao
    from cadastros c
    group by c.categoria, c.descricao
    -- Diverge quando há dois valores diferentes ou nulo junto com preenchido.
    having min(c.internal_code) <> max(c.internal_code)
      or min(c.unit) <> max(c.unit)
      or min(c.unit_price) <> max(c.unit_price)
      or min(c.cost) <> max(c.cost)
      or min(c.stock_quantity) <> max(c.stock_quantity)
      or count(c.internal_code) not in (0, count(*))
      or count(c.unit) not in (0, count(*))
      or count(c.unit_price) not in (0, count(*))
      or count(c.cost) not in (0, count(*))
      or count(c.stock_quantity) not in (0, count(*))
  )
  select p.*
  from divergentes d
  join cadastros c on c.categoria = d.categoria and c.descricao = d.descricao
  join public.products p on p.id = c.id
  order by p.description, p.id;
$$;

revoke all on function public.resumo_categorias_catalogo() from public;
revoke all on function public.conflitos_catalogo() from public;
revoke execute on function public.resumo_categorias_catalogo() from anon;
revoke execute on function public.conflitos_catalogo() from anon;
grant execute on function public.resumo_categorias_catalogo() to authenticated;
grant execute on function public.conflitos_catalogo() to authenticated;

notify pgrst, 'reload schema';
