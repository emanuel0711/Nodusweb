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

## Experimento de timeout da EAN Pictures (histórico)

`benchmark-timeout-atual.json`, `benchmark-timeout-experimental.json` e `relatorio-timeout-ean-pictures.json` registram o experimento de 01/10/2026: a EAN Pictures expirou em 16 de 16 requisições. Em 14/12/2026 a fonte foi removida do pipeline, junto com Google Imagens, UPC Item DB e Carrefour, que nunca geraram candidato salvo em produção. Os arquivos ficam apenas como histórico; os scripts do experimento foram removidos.

## Auditoria de precisão

`matriz-precisao-imagens.json` reúne conflitos controlados de marca, tamanho, variante, embalagem, família, sabor e multipack, além de candidatos plausíveis e metadados incompletos. Os resultados calculados ficam em `relatorio-precisao-imagens.json` e o diagnóstico detalhado em `auditoria-precisao-imagens.md`.

Execute `node --import ./tests/register.mjs scripts/auditar-precisao-imagens.mjs` para recalcular o comportamento do score e do gate de identidade. O relatório preserva o score anterior para comparação, mostra o estado estruturado de cada dimensão e informa separadamente a elegibilidade automática.

Um score alto deixou de ser suficiente: conflitos explícitos ficam inelegíveis, metadados incompletos seguem para revisão e EAN exato mantém sua política própria. Essa matriz comprova o comportamento da decisão textual, mas não substitui revisão humana da imagem nem constitui medição de precisão em produção.

## Relatório

Execute `node scripts/relatorio-qualidade-imagens.mjs`. O relatório imprime contagens e latências apenas quando elas existem. O percentil de latência exige pelo menos vinte medições, e itens não revisados não entram como acertos.
