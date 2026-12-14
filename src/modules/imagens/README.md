# Imagens

O módulo de imagens mantém quatro responsabilidades separadas:

- `busca-imagens.functions.ts`: descoberta e validação técnica dos candidatos.
- `score-imagem.ts`: cálculo de confiança, sem acesso à rede ou ao banco.
- `buscar-imagem.functions.ts`: fachada usada pela interface para combinar busca e pontuação.
- `use-imagens-pendentes.ts`: fila, persistência e estado da interface.

## Estratégia

Produtos industrializados usam GTIN público quando disponível e consultam Cosmos, EAN Pictures, UPC Item DB e, como fallback, busca textual na web.

Produtos variáveis, como hortifrúti e itens vendidos por peso, ignoram códigos internos e usam descrição normalizada na busca textual.

A Open Food Facts não faz parte do pipeline.

## Segurança dos arquivos

Toda imagem baixada passa por `formato-imagem.ts` antes do sharp: só arquivos que começam com a assinatura de JPEG, PNG ou WebP (e que o sharp lê no mesmo formato) são analisados, com limite de 40 megapixels. SVG, AVIF, GIF, HEIC e HTML são recusados com o motivo `formato_nao_permitido`, mesmo quando a URL termina em `.jpg`. O cabeçalho `Accept` pede WebP, JPEG e PNG, para CDNs que negociam formato não entregarem AVIF.

## Aprovação

O score é dividido em correspondência do produto, qualidade da imagem e confiabilidade da fonte. Candidatos com score abaixo do limite automático permanecem para revisão manual.

## Escala

O sistema não tenta garantir 100% de cobertura. O objetivo é automatizar resultados confiáveis, preservar candidatos duvidosos para revisão e evitar repetir buscas de produtos já concluídos.

## Observabilidade

Defina `NODUS_IMAGE_OBSERVABILITY=true` no ambiente de diagnóstico para emitir um resumo JSON sanitizado por busca e por etapa. O resumo registra latência total e até o primeiro candidato válido, origem da busca (`nova`, `cache` ou `compartilhada`), sequência e duração das requisições, bytes recebidos, candidatos, rejeições, timeouts, cancelamentos, fallbacks e tamanho do payload final.

A instrumentação fica desligada por padrão e não registra descrição, EAN, usuário, token ou credencial. Ela não altera fontes, ordem, concorrência, score, limite de aprovação, cache ou persistência.

`NODUS_EAN_PICTURES_TIMEOUT_MS` configura somente o orçamento de tempo da fonte EAN Pictures. O padrão é `1500` ms e valores acima do timeout geral são limitados ao orçamento geral. A fonte, sua posição, o score e as regras de aceitação permanecem iguais.

A base e o fluxo de avaliação humana ficam em `docs/avaliacoes/imagens`. Resultados sem conferência permanecem como `UNVERIFIED`.
