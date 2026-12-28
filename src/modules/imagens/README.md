# Imagens

O módulo de imagens mantém quatro responsabilidades separadas:

- `busca-imagens.functions.ts`: etapa base, imagem por GTIN público (Cosmos).
- `busca-fabricantes.functions.ts` e `busca-web-imagens.functions.ts`: site oficial do fabricante e catálogo VTEX do Zaffari.
- `analise-imagem.ts`: download e análise técnica únicos para todas as fontes.
- `requisicao-externa.ts`: limite de requisições simultâneas por site e nova tentativa em 429/503.
- `conexao-segura.ts`: conexão HTTP que confere no DNS se o destino é público (SSRF).
- `aprovacao-automatica.ts`: regra de aprovação sem revisão.
- `score-imagem.ts`: cálculo de confiança, sem acesso à rede ou ao banco.
- `buscar-imagem.functions.ts`: fachada usada pela interface para combinar busca e pontuação.
- `use-imagens-pendentes.ts`: fila, persistência e estado da interface.

## Estratégia

Produtos industrializados com GTIN público consultam a Cosmos. Quando faltam candidatos compatíveis, o pipeline tenta o site oficial do fabricante (marcas conhecidas) e o catálogo VTEX do Zaffari pela descrição.

Produtos variáveis, como hortifrúti e itens vendidos por peso, ignoram códigos internos e usam a descrição normalizada.

Google Imagens, UPC Item DB, EAN Pictures, Carrefour e Open Food Facts não fazem parte do pipeline: a auditoria de 14/12/2026 mostrou que as quatro primeiras nunca geraram candidato salvo em produção.

## Consulta e marca

- `consulta-imagem.ts`: abreviações do ERP por extenso só para imagens ("SH" = shampoo, "BISC RECH" = biscoito recheado, "LEITE COND" = leite condensado) e até duas consultas ao varejista: a descrição completa sem medida/embalagem/grade e, se nada vier, tipo + marca. Os sinônimos do cruzamento de ofertas não mudam.
- `lexico-marcas.ts`: marcas tiradas do catálogo (palavra logo antes da medida em 2+ produtos, fora tipos e palavras genéricas). A fila monta o léxico uma vez por execução.
- Identidade com léxico: a marca bate se aparece no achado; só conflita se o achado traz outra marca conhecida. Palavra do produto ausente no achado deixa o candidato para revisão (sem aprovação automática).

## Requisições externas

Cada site recebe no máximo duas requisições simultâneas por instância do servidor. Respostas 429 ou 503 são repetidas até três vezes, com espera crescente (ou o `Retry-After`, limitado a quatro segundos). Se o site continuar recusando e nenhum candidato puder ser aprovado, a busca volta com `falhaTransitoria`, não entra no cache e a fila devolve o produto para `pending` com cooldown, em vez de marcá-lo como sem resultado. A fila do navegador pesquisa quatro produtos por vez.

## Segurança dos arquivos

Toda imagem baixada passa por `formato-imagem.ts` antes do sharp: só arquivos que começam com a assinatura de JPEG, PNG ou WebP (e que o sharp lê no mesmo formato) são analisados, com limite de 40 megapixels. SVG, AVIF, GIF, HEIC e HTML são recusados com o motivo `formato_nao_permitido`, mesmo quando a URL termina em `.jpg`. O cabeçalho `Accept` pede WebP, JPEG e PNG, para CDNs que negociam formato não entregarem AVIF.

## Aprovação

O score é dividido em correspondência do produto, qualidade da imagem e confiabilidade da fonte. A aprovação automática exige score mínimo, identidade compatível (ou EAN exato), menor lado de pelo menos 300 px e endereço nunca rejeitado antes para o mesmo produto. Os demais candidatos (a partir de 160 px) permanecem para revisão manual.

## Escala

O sistema não tenta garantir 100% de cobertura. O objetivo é automatizar resultados confiáveis, preservar candidatos duvidosos para revisão e evitar repetir buscas de produtos já concluídos.

## Observabilidade

Defina `NODUS_IMAGE_OBSERVABILITY=true` no ambiente de diagnóstico para emitir um resumo JSON sanitizado por busca e por etapa. O resumo registra latência total e até o primeiro candidato válido, origem da busca (`nova`, `cache` ou `compartilhada`), sequência e duração das requisições, bytes recebidos, candidatos, rejeições, timeouts, cancelamentos, fallbacks e tamanho do payload final.

A instrumentação fica desligada por padrão e não registra descrição, EAN, usuário, token ou credencial. Ela não altera fontes, ordem, concorrência, score, limite de aprovação, cache ou persistência.

A base e o fluxo de avaliação humana ficam em `docs/avaliacoes/imagens`. Resultados sem conferência permanecem como `UNVERIFIED`.
