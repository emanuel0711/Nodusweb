# Planilhas

Centraliza leitura e geração de CSV/XLSX.

A tela não deve interpretar cabeçalhos ou montar colunas do Clube diretamente. Essas decisões ficam em `planilha.ts`.

`planilha.ts` importa a biblioteca `xlsx`: as telas só o carregam quando um arquivo é lido ou gerado (`await import(...)`; na Reativação, por `carregarSobDemanda`, que traduz a falha de download para a tela).

## Planilhas de oferta com layout diferente (`ingestao/`)

Ordem de decisão (`detectarLayoutOfertas`): layout padrão lido pelas regras de sempre (mesmo array, sem mudança) → layout lembrado → layout novo com confiança alta → diálogo de mapeamento.

- Cabeçalhos conhecidos em `sinonimos.ts` (ex.: `VENDA`/`NORMAL`/`ANTES`/`TABELA`/`Preço cheio` = preço normal; `CLUB`/`CLUBE`/`Por`/`SÓCIO`/`CARTÃO`/`FIDELIDADE`/`APP`/`AGORA` = preço Clube). `OFERTA` sozinho não é nenhum dos dois. Para dar nota, `R$` sai e abreviações viram palavra inteira (`VLR` = valor, `P.`/`PR.` = preço, `DESC`/`DESCR` = descrição); a assinatura do layout salvo não muda. Célula com valor `3,49` ou com mais de seis palavras não conta como cabeçalho.
- Colunas calculadas (`ECONOMIZE`, `Economia`, `Desconto`, `%`, `OFF`, células com `%`, ou valor igual à diferença em R$ ou em % entre duas colunas de preço em 80% das linhas) nunca entram como preço.
- De/Por: sem cabeçalho que decida, entre duas colunas de preço o menor valor (em 80% das linhas em que os preços diferem) é o Clube. Colunas de limite ou código, e colunas só de inteiros quando há duas com centavos, ficam de fora.
- Texto com preços (`precos-rotulados.ts`): célula como `CAFÉ 500G PROMOÇÃO 21,99 CLUBE 19,99` é separada em nome, preço normal e Clube só quando cada valor `21,99` tem um rótulo (`promoção`, `clube`, `club`, `de`, `por`, `venda`). Leve-pague, "2 POR 10,00", "3 X 9,99", "A CADA 100G", valor sem rótulo ou texto depois do preço: a célula entra só como nome, sem preço, para revisão. Nunca é aplicado sem o diálogo.
- Títulos de seção (`secoes.ts`): linha com uma célula só, sem número, sem unidade e com até três palavras (`HORTIFRUTI`) sai antes do cruzamento e aparece no resumo da importação.
- Verificar leitura (`src/modules/ofertas/verificar-leitura.ts`): Clube fora de 30%–100% do normal, nome de uma palavra ou com preço dentro, limite não lido ou fora de 1–300. Selo na linha, motivo no modal, filtro "Verificar leitura" e resumo "Leitura da planilha" acima da tabela. Não bloqueia a exportação; "Revisado manualmente" tira o selo.
- Preço ilegível: quando a célula de preço do layout padrão tem número que não vira preço em metade ou mais das linhas, a planilha vai para o diálogo; em qualquer caso a tela avisa quantas linhas ficaram sem preço lido.
