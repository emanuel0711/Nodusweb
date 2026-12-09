# Catálogo

Responsável por transformar linhas de CSV/XLSX em produtos e consultar o catálogo no Supabase.

**Não coloque aqui regras de oferta.** Regras de Kg, fardo e seleção de códigos pertencem a `../ofertas/`.

## Busca da aba Catálogo

A busca roda no Postgres, antes da paginação, então vale para o catálogo inteiro (~23 mil itens), não só para a página carregada:

- o texto passa por `termoBuscaCatalogo` (tira caracteres que quebrariam o filtro do PostgREST), perde acentos, cedilha e caixa e é quebrado em palavras (`tokensBuscaCatalogo`, até 8);
- cada palavra vira um `or()` próprio (o PostgREST junta os `or()` com AND): a descrição é comparada com uma regex `~*` em que cada letra-base aceita suas formas acentuadas (`padraoSemAcento`: "caca" acha "CAÇA" e "Caçador"; "acucar" acha "AÇÚCAR"), e os códigos com `ilike`;
- um número puro continua buscando primeiro o código exato (`codigoExatoDaBusca`);
- a consulta sai 250 ms depois da última tecla.

Não usamos `unaccent()` para não depender de extensão nem de coluna nova no banco.
