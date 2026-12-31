# Ofertas

Regras determinísticas para transformar uma oferta em dados do Clube.

- `codigos-oferta.ts`: normalização de medidas, variantes, exclusões, famílias equivalentes e seleção somente no catálogo.
- `processar-ofertas.ts`: fluxo puro de cruzamento, separação de variantes e agrupamento, compartilhado com os testes.
- `agrupamento-oferta.ts`: classifica cada linha como única, agrupada, separada ou em revisão e define o controle manual (Automático / Manter agrupado / Separar produtos).
- `fardos.ts`: fardos de bebida. Separa o fardo fechado (cadastrado como 1 und) da unidade avulsa e sinaliza leituras incertas.
- `reprocessar-match.ts`: refaz o cruzamento de uma oferta pelo nome editado, sem reenviar a planilha.
- `regras-oferta.ts`: unidade de venda, limite e fardos.
- `use-ofertas.ts`: estado de revisão, rascunho, carregamento do catálogo e exportação.
- `carrosseis.ts` / `use-carrosseis.ts`: carrosséis do Clube. Os fixos ficam no código; os criados no modal ("+" ao lado de Carrossel) vão para a tabela `club_carousels` (migração `20261209200000_club_carousels.sql`). Sem a tabela, o novo fica no navegador e é enviado quando ela existir.
- `conta-ofertas.ts` / `use-rascunho-conta.ts`: rascunho e memórias (imagem escolhida, revisão, custo conferido) na conta, tabelas `offer_drafts` e `offer_memories` (migração `20261214200000_rascunho_e_memorias_na_conta.sql`). O localStorage fica como cópia local. Versão mais nova da conta abre sozinha; se este navegador e outro computador mudaram o rascunho, a tela pergunta qual fica (decisão de 14/12/2026). Memórias sem uso há 150 dias saem (`podar_memorias_ofertas`).
- Datas do modal do Clube: `src/shared/data-hora.ts` e `src/components/CampoDataHora.tsx`. Valor interno `AAAA-MM-DDTHH:mm` (hora de parede); tela e planilha em `DD/MM/AAAA` e 24 h, convertidos só com texto, sem `new Date()`, para o fuso do computador não mover a hora.

“Sabores” só expande uma família compatível e exige gramatura. Ambiguidades não escolhem o primeiro candidato. Produtos equivalentes retornam todos os códigos únicos. As variantes tradicional/zero e branco/parboilizado permanecem distintas.

## Ofertas digitadas

**Digitar ofertas** lê texto livre, uma oferta por linha (ou separadas por `;`), com `ingestao/interpretar-texto.ts`, e mostra a prévia de `previa-texto.ts`: mesmo cruzamento e mesmos avisos da planilha. Só regras fixas, sem IA.

- Nada entra na lista antes de **Adicionar**. É aí que entram as memórias de códigos, imagem, custo e revisão; a prévia mostra o cruzamento sem elas.
- As digitadas vão para o fim da lista atual. Uma igual a outra já existente só recebe aviso.
- Linha não lida ou sem preço normal não entra (a exportação gravaria "Preço 0") e continua no campo para correção.
- Um preço só é o normal, e a falta do Clube bloqueia a exportação. Dois preços sem rótulo: o menor é o Clube, com aviso para conferir.
- `origemId` começa com `texto-` (`ofertas-digitadas.ts`), nunca `linha-N`: **Manter agrupado** numa digitada não mexe nas da planilha.
- Enviar uma planilha substitui a lista inteira, por isso pergunta antes quando há digitadas.
- Não contam em `offer_runs`, que registra arquivos.

## Nome editado e match

Editar o nome muda só o `nomeManual`. Enquanto os códigos forem de outro nome, a oferta mostra **Match desatualizado** (linha, modal e filtro, sem bloquear a exportação). O aviso sai de três formas:

- **Reprocessar match**: cruza de novo pelo nome mostrado, com as mesmas regras da importação. Pergunta antes de trocar códigos escolhidos ou confirmados à mão, e o aviso final permite desfazer. Códigos confirmados que mudam voltam para revisão. Um nome que cita vários produtos é recusado, a não ser em **Manter agrupado**.
- **Manter códigos**: o nome mudou só na apresentação.
- Marcar, digitar ou confirmar códigos depois de editar o nome.

`nome`, `nomeOriginal`, `linhaOrigem` e `origemId` nunca mudam. `nomeCruzado` guarda o nome usado no último reprocessamento e alimenta os recálculos e as memórias de códigos, imagem e revisão; `nomeDosCodigos` guarda para qual nome os códigos atuais valem. Mudar o agrupamento volta à linha original da planilha.

## Agrupamento e separação

Cada linha da planilha recebe uma classificação, exibida na tabela abaixo do nome:

| Classificação     | Quando                                                                                              | Exemplo                                     |
| ----------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Único             | Nada indica mais de um produto.                                                                     | `BRILHANTE 800G`                            |
| Agrupado          | "sabores", "fragrâncias", "sortidos" ou família de sabores com vários códigos.                      | `SUCO FRISCO SABORES 25G`                   |
| Separado          | Variantes explícitas (tradicional/zero, branco/parboilizado, marcas) todas confirmadas no catálogo. | `COCA COLA TRAD / ZERO 2L`                  |
| Revisar separação | Variantes ou fardo que o catálogo não confirma com segurança. A linha entra na contagem de revisão. | `FARDO BRAHMA 350ML C/24` com cadastro C/12 |

Linhas que listam variantes com "E" (`BISCOITO ORQUIDEA 665G ÁGUA E SAL E MARIA`, `PASSATEMPO 90G PRESTIGIO E GALAK`, `MANTEIGA COM E SEM SAL`) ficam sempre em revisão manual e nunca são separadas sozinhas (decisão de 09/12/2026). Na revisão, cada parte da lista é procurada com a marca/tipo e a medida que vêm antes dela, e todos os itens encontrados aparecem em "Itens compatíveis encontrados", desmarcados. Só o item marcado à mão mostra "escolhido manualmente"; desmarcar um item que o sistema tinha incluído mostra "removido manualmente".

Manteiga: "TABLETE" na oferta = "BARRA" ou "TAB" no ERP. "PT"/"POTE" é outra embalagem e não entra. Fora da manteiga (chocolate, goiabada, pastilha sanitária) BARRA e TABLETE continuam diferentes.

O controle da linha permite **Automático**, **Manter agrupado** (une as ofertas separadas da mesma linha em uma só, com o nome original e todos os códigos) e **Separar produtos**. As ofertas separadas guardam `origemId` e `nomeOriginal` para poderem ser reunidas depois, inclusive após reabrir o rascunho.

**Separar produtos sem variante no nome** (decisão de 11/12/2026): quando a oferta não cita a variante (`LEITE DALIA 1L`), nada é marcado sozinho e a linha vai para revisão. Se os itens marcados à mão forem de variantes excludentes diferentes (integral/semi/desnatado, tradicional/zero, com/sem gás, com/sem álcool, branco/parboilizado, refinado/demerara), **Separar produtos** cria uma linha por variante, com o nome original mais a variante (`LEITE DALIA 1L integral`), o mesmo preço e limite, e os códigos daquela variante juntos (EAN principal e adicionais). Linha extra do mesmo teor (`ESSENCIAL`) fica na linha do teor. Cadastro de leite sem teor marcado junto de um com teor deixa a separação ambígua e o botão avisa que não separa. O custo conferido para todos os códigos vale para cada parte; sem conferência, o aviso aparece em cada linha. A escolha de cada linha fica guardada na memória de códigos, e **Manter agrupado** volta a uma linha só.

## Fardos de bebida

As regras só valem para bebidas (refrigerante, cerveja, água, suco, energético etc.). `LATA` ou `LT` sozinhos só contam com volume em ml ou L e sem peso: `MILHO VERDE 1,7KG LT` e `LEITE CONDENSADO 395G LATA` não são bebida.

Um limite em fardos ("2 fardos", "1 cx") vira unidades conforme o fardo:

- **Fardo aberto** (o catálogo só tem a unidade avulsa): Refri 2L = 8, Refri 3L = 6, Refri 1,5L = 6, Refri 200ml = 12, Lata (269/350/473ml) = 12, Powerade = 6, Chopp 1L = 6, energético 473ml = 6, cerveja 330ml = 24, cerveja 473ml = 12, água 500ml = 12, demais = 12.
- **Fardo fechado** (o catálogo cadastra o fardo inteiro, ex.: `CERV BRAHMA LT 350ML FD C/12`, `COCA COLA 350ML PACK C/6`): **1 fardo = 1 und**. O fardo não é dividido em latas e o limite não é multiplicado.

Uma oferta de lata avulsa nunca recebe o código do fardo fechado. Uma oferta de fardo usa o fardo fechado com a mesma quantidade e, se ele não existir, a unidade avulsa. Vai para "Revisar separação" quando a quantidade citada difere do cadastro fechado ou do padrão, ou quando a oferta é avulsa e o catálogo só tem o fardo fechado.

### Escolha manual do fardo

Quando a regra automática não serve (ex.: cerveja 350ml vendida em fardo de 24, ou um fardo que deve contar como 1 und), a linha da bebida mostra um seletor de fardo na tabela: **automático**, **fardo fechado (1 und)** ou **fardo aberto com 6, 8, 12 ou 24 und**. A escolha fica em `fardoManual` na oferta e vence as heurísticas. Ela continua valendo quando a linha é recalculada (reabrir o rascunho, reagrupar) e tira a linha de "Revisar separação" quando a dúvida era só do fardo. Escolher fardo fechado sem o fardo cadastrado no catálogo mantém a linha em revisão. Voltar para "automático" remove a escolha.

## Regras decididas no QA de planilhas (Clube do Horti, dez/2026)

Todas valem para qualquer planilha. Testes: `tests/regras-qa-planilhas.test.ts` (itens 1 a 11), `tests/regras-qa-itens-12-16.test.ts` (itens 12 a 16 e custo) e `tests/planilha-clube-horti.test.ts` (planilha real + recorte do catálogo).

| Situação                                                                                | Regra                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Limite em KG num produto vendido por bandeja (`UVA BANDEJA 500G`, `LIMITE DE 05KG`)     | O peso no nome manda: vendido por unidade, limite = 5 bandejas.                                                                                                                                                                                                                                                                                                                           |
| `A CADA 100G` (também `CADA 100 G`, `POR 100GR`)                                        | O `100G` sai do cruzamento (é a fração do preço, não o tamanho) e `a granel` conta como Kg. O Clube recebe preço por Kg: se o preço da planilha estiver mais perto do preço por Kg do catálogo vezes 1/10, ele é da fração e vira `preço x 1000 / gramas`, arredondado em centavos (2,29 a cada 100g = 22,90/kg). Sem preço de referência no catálogo, mantém o valor e pede conferência. |
| Sem preço promocional                                                                   | Linha em vermelho, filtro "Sem preço clube" e exportação bloqueada até remover ou corrigir.                                                                                                                                                                                                                                                                                               |
| Sem limite                                                                              | Sai sem limite por cliente; a tabela mostra "sem limite".                                                                                                                                                                                                                                                                                                                                 |
| Variantes na mesma linha (`LEITE DALIA 1L INTE, SEMI E DESN`, `COCA 200ML TRAD E ZERO`) | Separadas, cada uma com o limite da linha; o seletor Automático / Manter agrupado / Separar continua em todas as linhas.                                                                                                                                                                                                                                                                  |
| Erros de digitação                                                                      | Dicionário em `ALIASES` (`codigos-oferta.ts`), aplicado à oferta e ao catálogo: `aborinha` → abobrinha, `fugi` → fuji. Acrescente novos casos ali.                                                                                                                                                                                                                                        |
| Tamanhos                                                                                | `1.150g` = `1,150g` = `1150g` = `1,15kg`: em g e ml, separador seguido de 3 dígitos é de milhar; em kg e L é decimal.                                                                                                                                                                                                                                                                     |
| Limite cortado (`LIMITE DE 06KG POR`)                                                   | Vale o número e a unidade: KG colado ao número indica venda por peso; UN/UND/UNDS indica unidade.                                                                                                                                                                                                                                                                                         |
| Kits e combos (`KIT REFRIG GUARANA 2L+PEPSI 2L`)                                        | Descrição com `KIT` ou `+` só entra quando a oferta também fala em kit ou usa `+`. Fora isso, o kit fica desmarcado, visível para escolha manual.                                                                                                                                                                                                                                         |
| Cerveja sem estilo (`CERVEJA EISENBAHN 473ML`)                                          | Fica com a Pilsen (ou Lager, ou o cadastro sem estilo). IPA, Weiss, Pale Ale etc. ficam desmarcados. Sem Pilsen e com vários estilos, vai para revisão. Estilo na oferta é respeitado.                                                                                                                                                                                                    |
| Oferta sem marca (`FARINHA DE TRIGO 1KG`)                                               | Se o catálogo tem mais de uma marca do mesmo produto, nenhuma é escolhida sozinha (nem pelo estoque nem pela descrição mais curta): a linha vai para revisão com todas as marcas listadas. Marca é o que vem antes da medida e não está na oferta; sabor, tamanho (P, G) e formato não contam.                                                                                            |
| Linha extra não pedida (`LEITE DALIA 1L SEMI` x `... ESSENCIAL SEMIDESNATADO`)          | A versão padrão (sem a linha extra) tem preferência. Se ela estiver sem estoque e outra linha tiver, as duas entram, com a padrão na frente (primeiro código, nome e imagem). Com estoque, a padrão fica sozinha e as linhas ficam visíveis para escolha. Linha nomeada na oferta fica só com ela.                                                                                        |
| Sinônimos (`LINGUIÇA` = `LING`, `VERDES` = `VERDE`)                                     | Ficam em `ALIASES`, nos dois lados do cruzamento.                                                                                                                                                                                                                                                                                                                                         |
| Variedade ou origem sem cadastro (`MANGA TOMMY KG`, `PÊSSEGO NACIONAL KG`)              | Em item por Kg, vale o cadastro genérico (`MANGA KG`, `PESSEGO KG`) quando ele é o único candidato. Variedade conflitante (`MANGA PALMER KG`) nunca entra; com mais de um candidato, vai para revisão.                                                                                                                                                                                    |

### Grafias do ERP vistas nas planilhas de 20.11 a 13.12

Casos reais que ficavam sem código porque a oferta e o ERP escrevem o mesmo produto de jeitos diferentes. Testes: `tests/planilhas-novembro-dezembro.test.ts`.

- `ALIASES`: `SUINA` = `SUINO`, `SANITARIA` = `SANIT`, `TRADIC` = `TRADICIONAL`, `INTEG` = `INTEGRAL`, `BD` = `BALDE`, `HORTI` = `HORT` (Hort Flach); erros de digitação `EISENHBAN` (oferta) e `ACHOLATADO` (ERP).
- `GARRAFÃO` é embalagem, como `GARRAFA` e `GRF`. `PAPEL HIG` = papel higiênico (`HIG` sozinho continua sendo higiene).
- `ZERO AÇÚCAR` = `SEM AÇÚCAR` = `S/AÇÚCAR` = `SUGAR FREE` (variante zero; oferta sem variante não leva o Red Bull Sugar Free): o pack tradicional não leva mais o `PACK. S/ACUCAR`. Apóstrofo não separa a marca (`GOTAS D'OR` = `GOTAS DOR`).
- Leve/pague com rolos (`L32RL P30RL`) vale 32 unidades, como `L32 P30`.
- `INTEGRAL` x `DESNATADO` nomeados nos dois lados nunca casam, também fora do leite (iogurte). Sem teor na oferta, nada muda.
- Sem versão padrão (todas as descrições têm palavras a mais, como sabores), a mais curta sem estoque não ganha sozinha quando várias outras têm saldo: a linha vai para revisão. Com versão padrão de verdade, o item 15 continua valendo.
- Palavra colada no cadastro (regra global, dez/2026): `BATATA CONG NEWBRAZ 2KG` acha `BATATA CONG RAPNEWBRAZ 2KG TRAD`. Só sem candidato exato, fora das linhas "X E Y": uma palavra da oferta com 5+ letras que não existe em nenhum item do catálogo e forma o fim de **uma única** palavra do catálogo com até 4 letras a mais (ou o contrário) é trocada por ela, e a seleção roda de novo com todas as regras. Só vale se essa nova seleção marcar códigos; senão, nada muda.
- Variante escrita de outro jeito (regra global, dez/2026): `ESPAGUETTE NISSIN 500G T3/T5 MIN` lista `ESPAGUETTE NISSIN 500G T3MIN` e `... T5MIN` **desmarcados** para escolha manual. Só quando nenhum outro candidato aparece: tipo e marca (duas primeiras palavras) e medida iguais, e cada palavra que sobra no cadastro é a junção, em ordem, de 2+ palavras que sobram na oferta (`T3MIN` = `T3` + `MIN`), ou o contrário. Nunca marca sozinho; preço e estoque não decidem. Outra medida, kit e variante excludente continuam fora.
- Carne base que o cadastro não escreve (regra global, dez/2026): `STEAK DE FRANGO NOBRE 100G` acha `EMPANADO STEAK NOBRE 100G`. Vale só para a carne do produto (`FRANGO`, `GALINHA`, `PERU`, `CHESTER`, `SUINO`, `PEIXE`, `TILAPIA`); aroma e sabor (`SABONETE MARCA LAVANDA 90G` x `SABONETE MARCA 90G`) continuam exigidos fora do Kg (item 16). Só sem candidato exato, fora das linhas "X E Y", com tipo e marca na oferta: a seleção roda de novo sem a carne e só é aceita se nenhum item da família (marca, tipo e medida) nomear sabor ou carne e o cadastro só acrescentar palavra de preparo (`EMPANADO`, `TEMPERADO`...). Família com sabores nomeados (`PIZZA X 460G CALABRESA`) continua em revisão. Testes: `tests/palavra-colada-e-sabor-omitido.test.ts`.
- Tipo que também é sabor (regra global, dez/2026): oferta que começa por `IOGURTE` ou `REQUEIJAO` só aceita cadastro com essa palavra, marcado ou sugerido (`IOGURTE FRIMESA 450G SABORES POTE` não leva `BANHA FRIMESA 450G POTE`). `PT` = `POTE` vale **só** nas sugestões desmarcadas: `IOGURTE FRIMESA 450G FRUTAS POTE` lista `... PESSEGO PT`, sem marcar. Testes: `tests/tipo-iogurte-requeijao-e-pote.test.ts`.

### Custo acima do preço Clube

O aviso existe para não mandar ao Clube um item vendido abaixo do custo. Para cada código da oferta, compara o custo cadastrado no catálogo com o preço Clube (preço promocional da planilha importada):

- Custo **maior** que o preço Clube (igual não conta) marca a oferta: texto "Custo > Clube" na linha, filtro "Custo acima do Clube" e contagem em "precisam de revisão".
- Ao abrir a oferta, o aviso lista cada código com o custo e o preço Clube. O botão **Custo conferido, manter na oferta** registra a conferência.
- A exportação fica bloqueada enquanto houver oferta com custo acima do Clube sem conferência.
- A conferência vale para os códigos e o preço Clube daquele momento: trocar códigos ou preço faz o aviso voltar. Ela continua valendo ao reabrir o rascunho, ao reagrupar e ao escolher o fardo.
- O aviso acompanha os códigos escolhidos na mão. Sem custo cadastrado ou sem preço Clube, não há comparação (a falta do preço Clube já bloqueia a exportação).
- O custo não vai para o arquivo do Clube.
- A conferência fica lembrada neste navegador (`nodus:memoria-custos`): reenviar a planilha com os mesmos códigos e preço Clube mantém a oferta conferida.
- Revisões manuais (revisado, código e imagem conferidos) sobrevivem ao recarregar a página enquanto os códigos e a imagem continuarem os mesmos (`manterRevisoesManuais`).

Funções em `processar-ofertas.ts`: `itensComCustoAcimaDoClube`, `custoAcimaDoClube`, `conferirCusto`.

### Preço normal e preço Clube na tabela

A coluna "Preço / Clube" mostra o preço normal em cima e o preço Clube embaixo, em negrito (`precos.ts`: `formatarPreco`, `situacaoPrecoClube`). Preço Clube igual ou maior que o da oferta fica em vermelho com o selo "Clube = oferta" ou "Clube > oferta", e o modal mostra o mesmo aviso ao lado de "Preço clube". A comparação é feita em centavos inteiros; isso só avisa, não bloqueia a exportação. Sem preço Clube vale o aviso "Sem preço clube". Testes: `tests/precos-oferta.test.ts`.

### Filtros de revisão ("Revisar:")

Contagem dos botões, filtro da tabela e total "precisam de revisão" saem da mesma regra, em `pendencias.ts` (`motivosPendencia`, `precisaRevisao`, `opcoesFiltro`). Testes: `tests/filtros-revisao.test.ts`.

| Filtro               | O que mostra                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| Todas                | Todas as ofertas.                                                                              |
| Sem imagem           | Sem imagem. Conferir a imagem à mão libera.                                                    |
| Sem código           | Nenhum código escolhido.                                                                       |
| Com dúvida           | Motivo de revisão ou nota abaixo da sensibilidade (pode coincidir com Sem código).             |
| Sem preço clube      | Sem preço promocional (linha vermelha); bloqueia a exportação.                                 |
| Custo acima do Clube | Custo acima do preço Clube sem conferência; bloqueia a exportação. Só aparece quando há algum. |
| Clube sem desconto   | Preço Clube igual ou maior que o da oferta. Não bloqueia; só aparece quando há algum.          |

"Revisado manualmente" libera imagem, código, dúvida e Clube sem desconto, nunca os bloqueios de exportação. Não há filtro "Com pendência": o total fica no aviso "precisam de revisão".

Execute `pnpm test` com Node.js 24 para os testes de seleção, importação CSV/XLSX e exportação. Veja [`docs/validacoes/VALIDACAO-EANS.md`](../../../docs/validacoes/VALIDACAO-EANS.md) para evidências e limitações.
