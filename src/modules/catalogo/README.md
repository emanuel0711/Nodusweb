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

## Atualização do catálogo carregado

`carregarTodosProdutos` guarda uma cópia para as telas. Depois de 60 segundos, ou de uma gravação, ela é conferida com `resumo_categorias_catalogo` (um pedido): só as categorias com assinatura diferente são baixadas de novo, e tudo é baixado quando mais da metade mudou. O resumo é sempre pedido antes dos produtos, para uma gravação durante a carga ser notada na conferência seguinte. Os nomes dos arquivos e a aba Conflitos também usam funções do banco: medições, aplicação e reversão em `docs/validacoes/PLANOS-CATALOGO.md`.

## Códigos do ERP (coluna B e Código 2)

- Produto por unidade: a coluna B (`Código`) é o código principal (`ean`), com qualquer quantidade de dígitos (PLU, EAN-8, UPC-12, EAN-13, DUN-14). Uma coluna `EAN` explícita de outro layout continua tendo prioridade.
- `Código 2` é código oficial: entra em `additional_eans` com qualquer quantidade de dígitos, vira uma visão própria no motor de ofertas e é achado pela busca exata por código.
- `lerCodigoProduto` (`@/shared/codigos`) preserva zeros à esquerda e tira marcas do ERP ("-789...", "AD789...", "789... H"). Notação científica ("7,89284E+12") e letras no meio dos dígitos ("210201PBA063102") não viram código.
- A busca de imagem por GTIN usa a coluna B quando ela é GTIN; senão o primeiro `Código 2` que seja (`codigoParaBuscaImagem`).
- Produto por Kg não mudou: a coluna B continua sendo o código interno.
