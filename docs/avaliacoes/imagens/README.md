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

## Auditoria de precisão

`matriz-precisao-imagens.json` reúne conflitos controlados de marca, tamanho, variante, embalagem, família, sabor e multipack, além de candidatos plausíveis e metadados incompletos. O script abaixo calcula os resultados sob demanda; passe um caminho como segundo argumento para gravá-los em arquivo.

Execute `node --import ./tests/register.mjs scripts/auditar-precisao-imagens.mjs` para recalcular o comportamento do score e do gate de identidade. O relatório preserva o score anterior para comparação, mostra o estado estruturado de cada dimensão e informa separadamente a elegibilidade automática.

Um score alto deixou de ser suficiente: conflitos explícitos ficam inelegíveis, metadados incompletos seguem para revisão e EAN exato mantém sua política própria. Essa matriz comprova o comportamento da decisão textual, mas não substitui revisão humana da imagem nem constitui medição de precisão em produção.

## Relatório

Execute `node scripts/relatorio-qualidade-imagens.mjs`. O relatório imprime contagens e latências apenas quando elas existem. O percentil de latência exige pelo menos vinte medições, e itens não revisados não entram como acertos.
