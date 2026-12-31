# Planilhas

Centraliza leitura e geração de CSV/XLSX.

A tela não deve interpretar cabeçalhos ou montar colunas do Clube diretamente. Essas decisões ficam em `planilha.ts`.

`planilha.ts` importa a biblioteca `xlsx`: as telas só o carregam quando um arquivo é lido ou gerado (`await import(...)`; na Reativação, por `carregarSobDemanda`, que traduz a falha de download para a tela).

## Planilhas de oferta com layout diferente (`ingestao/`)

Ordem de decisão (`detectarLayoutOfertas`): layout padrão lido pelas regras de sempre (mesmo array, sem mudança) → layout lembrado → layout novo com confiança alta → diálogo de mapeamento.

- Cabeçalhos conhecidos em `sinonimos.ts` (ex.: `VENDA`/`NORMAL`/`ANTES`/`TABELA`/`Preço cheio` = preço normal; `CLUB`/`CLUBE`/`Por`/`SÓCIO`/`CARTÃO`/`FIDELIDADE`/`APP`/`AGORA` = preço Clube). `OFERTA` sozinho não é nenhum dos dois. Para dar nota, `R$` sai e abreviações viram palavra inteira (`VLR` = valor, `P.`/`PR.` = preço, `DESC`/`DESCR` = descrição); a assinatura do layout salvo não muda. Célula com valor `3,49` ou com mais de seis palavras não conta como cabeçalho.
- Colunas calculadas (`ECONOMIZE`, `Economia`, `Desconto`, `%`, `OFF`, células com `%`, ou valor igual à diferença em R$ ou em % entre duas colunas de preço em 80% das linhas) nunca entram como preço.
- De/Por: sem cabeçalho que decida, entre duas colunas de preço o menor valor (em 80% das linhas em que os preços diferem) é o Clube. Colunas de limite ou código, e colunas só de inteiros quando há duas com centavos, ficam de fora.
- Texto com preços: célula como `CAFÉ 500G PROMOÇÃO 21,99 CLUBE 19,99` é separada em nome, preço normal, Clube e limite. O leitor estrito (`precos-rotulados.ts`) vem primeiro, para o que ele já entendia não mudar; o resto passa por `interpretar-texto.ts`, o mesmo das ofertas digitadas (`18,99 CLUBE 17,99 LIM 6 CPF`, `R$ 18.99 normal 17.99 clube`). Nunca é aplicado sem o diálogo.
  - A planilha não tem prévia por linha para mostrar um motivo de "conferir", então só entra o que foi lido sem dúvida. Dois preços sem rótulo, só o Clube, três preços, leve-pague ou "2 POR 10,00": a célula entra só como nome, sem preço, para revisão.
  - Um preço só, sem rótulo, é o normal: a linha fica sem preço Clube, o que já bloqueia a exportação.
- Limite no nome (`ARROZ 5KG LIM 6 CPF`): sai do nome e vai para o limite, pelo mesmo leitor. A coluna de limite preenchida vence, e aí o nome não muda. Se a planilha já era lida pelo layout padrão, ela só passa pelo mapeamento quando algum nome tem limite e nenhuma outra linha perderia limite, exceção ou preço; senão segue como antes, com o aviso "Nome com limite dentro".
- O texto original nunca vai para a linha canônica: o motor procura limite em qualquer coluna e tiraria um limite falso dele.
- Títulos de seção (`secoes.ts`): linha com uma célula só, sem número, sem unidade e com até três palavras (`HORTIFRUTI`) sai antes do cruzamento e aparece no resumo da importação.
- Verificar leitura (`src/modules/ofertas/verificar-leitura.ts`): Clube fora de 30%–100% do normal, nome de uma palavra, com quebra de linha ou com preço ou limite dentro, preço inteiro a partir de 100 (`1899` = 18,99 sem vírgula), limite não lido, de célula mesclada ou fora de 1–300. Selo na linha, motivo no modal, filtro "Verificar leitura" e resumo "Leitura da planilha" acima da tabela. Não bloqueia a exportação; "Revisado manualmente" tira o selo.
- Preço ilegível: quando a célula de preço do layout padrão tem número que não vira preço em metade ou mais das linhas, a planilha vai para o diálogo; em qualquer caso a tela avisa quantas linhas ficaram sem preço lido.

## Planilhas bagunçadas (`ingestao/preparar-matriz.ts`)

`lerMatrizPlanilha` (Ofertas e Reativação) arruma a matriz antes da detecção de colunas; `lerPlanilha` (catálogo) não passa por aqui. Cada passo só age com um sinal claro; planilha comum segue pelo mesmo array.

- Abas: vale a primeira com coluna de nome e de preço; capa e aba oculta ficam de fora. Só uma aba é lida: se duas têm ofertas, a segunda precisa ser enviada em outro arquivo.
- Células mescladas: o valor desce para as linhas de baixo, antes de as linhas vazias saírem. Nunca vai para os lados (título de encarte não vira cabeçalho). Limite mesclado entra em cada item com o aviso "Limite de célula mesclada".
- Cabeçalho em duas linhas (`PREÇO` sobre `NORMAL | CLUBE`) vira um só. Blocos lado a lado com o mesmo cabeçalho são empilhados.
- Colunas ignoradas: numeração (1, 2, 3...), `CUSTO`, `MARKUP`, margem e lucro sempre; `VENDA` só quando há outra coluna de preço normal e a do Clube.
- Produto sem cabeçalho ou com o título do encarte no lugar (`SUGESTÃO ENCARTE 02-03/01`): é a única coluna de texto comprido à esquerda do primeiro preço. Com duas candidatas, ou com uma palavra desconhecida no cabeçalho, o diálogo pergunta.
- `PRODUTO | MARCA | PESO`: marca, sabor e peso entram no nome quando faltam em 80% dos nomes.
- Tabela sem cabeçalho: ganha a linha `COLUNA 1 | COLUNA 2...`, para o primeiro produto não sumir, e vai para o diálogo. Esse layout não pode ser lembrado, porque a linha é igual em qualquer planilha sem cabeçalho.
- Cabeçalho repetido, avisos de rodapé e total (`secoes.ts`) saem antes do cruzamento e aparecem no resumo da importação.
