# Avaliação da busca de imagens

Esta pasta contém uma base isolada para medir cobertura e qualidade sem alterar imagens do catálogo. A base inicial cobre produtos industrializados, produtos variáveis, múltiplos EANs e cenários de fallback.

## Como preencher

1. Ative `NODUS_IMAGE_OBSERVABILITY=true` somente no ambiente de diagnóstico.
2. Execute a busca do produto sem salvar a imagem no catálogo.
3. Copie candidatos, fonte, score e métricas sanitizadas para `base-avaliacao-imagens.json`.
4. Uma pessoa confere marca, produto, variedade, peso, embalagem e apresentação.
5. Troque `UNVERIFIED` por um dos rótulos permitidos somente após essa conferência.

Use `CORRECT` para correspondência exata, `ACCEPTABLE` para uma representação adequada que não é exata, `INCORRECT` para produto incompatível e `NO TRUSTWORTHY RESULT` quando nenhum candidato puder ser usado com segurança. Mantenha `UNVERIFIED` em qualquer caso incerto.

Não inclua tokens, identificadores de usuário ou outros dados de conta. O arquivo não deve ser usado para alterar dados de produção.

## Experimento de timeout da EAN Pictures

`benchmark-timeout-atual.json` registra a repetição com o orçamento geral de seis segundos. `benchmark-timeout-experimental.json` registra a mesma amostra com orçamento específico de um segundo e meio. `relatorio-timeout-ean-pictures.json` contém a comparação calculada, inclusive cobertura, candidatos, tempos e comportamento de rate limit.

As execuções ocorreram sequencialmente na mesma máquina e rede, mas as fontes externas são dinâmicas. Por isso, diferenças isoladas de candidato não são atribuídas automaticamente ao timeout. Todos os rótulos humanos permanecem `UNVERIFIED`.

O experimento preservou a fonte, a ordem, o score e as regras de aceitação. A decisão técnica foi manter o timeout específico e continuar investigando os outros gargalos. Não foi implementado retorno antecipado após Cosmos nem interrupção da Zaffari após o primeiro rate limit, pois ambos poderiam ocultar candidatos úteis.

Para repetir a coleta em ambiente isolado de diagnóstico, execute o benchmark em processos separados e depois gere a comparação:

```sh
node --import ./tests/register.mjs ./scripts/benchmark-timeout-ean-pictures.mjs atual ./docs/avaliacoes/imagens/benchmark-timeout-atual.json
NODUS_EAN_PICTURES_TIMEOUT_MS=1500 node --import ./tests/register.mjs ./scripts/benchmark-timeout-ean-pictures.mjs experimental ./docs/avaliacoes/imagens/benchmark-timeout-experimental.json
node ./scripts/comparar-timeout-ean-pictures.mjs ./docs/avaliacoes/imagens/benchmark-timeout-atual.json ./docs/avaliacoes/imagens/benchmark-timeout-experimental.json ./docs/avaliacoes/imagens/relatorio-timeout-ean-pictures.json
```

O script de benchmark ignora o transporte e a autenticação apenas no processo de diagnóstico. Ele não grava imagens nem altera o catálogo.

## Auditoria de precisão

`matriz-precisao-imagens.json` reúne conflitos controlados de marca, tamanho, variante, embalagem, família, sabor e multipack, além de candidatos plausíveis e metadados incompletos. Os resultados calculados ficam em `relatorio-precisao-imagens.json` e o diagnóstico detalhado em `auditoria-precisao-imagens.md`.

Execute `node --import ./tests/register.mjs scripts/auditar-precisao-imagens.mjs` para recalcular o comportamento do score e do gate de identidade. O relatório preserva o score anterior para comparação, mostra o estado estruturado de cada dimensão e informa separadamente a elegibilidade automática.

Um score alto deixou de ser suficiente: conflitos explícitos ficam inelegíveis, metadados incompletos seguem para revisão e EAN exato mantém sua política própria. Essa matriz comprova o comportamento da decisão textual, mas não substitui revisão humana da imagem nem constitui medição de precisão em produção.

## Relatório

Execute `node scripts/relatorio-qualidade-imagens.mjs`. O relatório imprime contagens e latências apenas quando elas existem. O percentil de latência exige pelo menos vinte medições, e itens não revisados não entram como acertos.
