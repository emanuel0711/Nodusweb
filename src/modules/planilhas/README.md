# Planilhas

Centraliza leitura e geração de CSV/XLSX.

A tela não deve interpretar cabeçalhos ou montar colunas do Clube diretamente. Essas decisões ficam em `planilha.ts`.

## Planilhas de oferta com layout diferente (`ingestao/`)

Ordem de decisão (`detectarLayoutOfertas`): layout padrão lido pelas regras de sempre (mesmo array, sem mudança) → layout lembrado → layout novo com confiança alta → diálogo de mapeamento.

- Cabeçalhos conhecidos em `sinonimos.ts` (ex.: `VENDA`/`Preço de venda` = preço normal; `CLUB`/`CLUBE`/`Por` = preço Clube).
- De/Por: sem cabeçalho que decida, entre duas colunas de preço o menor valor (em 80% das linhas em que os preços diferem) é o Clube. Colunas de limite ou código, e colunas só de inteiros quando há duas com centavos, ficam de fora.
- Texto com preços (`precos-rotulados.ts`): célula como `CAFÉ 500G PROMOÇÃO 21,99 CLUBE 19,99` é separada em nome, preço normal e Clube só quando cada valor `21,99` tem um rótulo (`promoção`, `clube`, `club`, `de`, `por`, `venda`). Leve-pague, "2 POR 10,00", "3 X 9,99", "A CADA 100G", valor sem rótulo ou texto depois do preço: a célula entra só como nome, sem preço, para revisão. Nunca é aplicado sem o diálogo.
- Preço ilegível: quando a célula de preço do layout padrão tem número que não vira preço em metade ou mais das linhas, a planilha vai para o diálogo; em qualquer caso a tela avisa quantas linhas ficaram sem preço lido.
