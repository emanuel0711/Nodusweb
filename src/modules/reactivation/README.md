# Reativação sexta e sábado

Aba `/reativacao`. A planilha SEXTA E SÁBADO, **enviada direto nesta aba** (ou, se preferir, a que está aberta na aba Ofertas), é cruzada com um lote de planilhas de campanha do Clube (CLUBE FRIOS, CLUBE BEBIDAS, ARROZ/ÓLEO/AÇÚCAR/LEITE...). Depois do relâmpago, cada item que está numa campanha volta ao **preço Clube da campanha** (`PRECO PROMOCIONAL`), com `PRECO NORMAL` e limite da mesma linha.

Tudo é determinístico, sem IA e sem banco: as planilhas ficam no navegador (`nodus:reativacao`, por usuário).

## Arquivos

| Arquivo                   | Papel                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `tipos.ts`                | Tipos e os cinco status                                                                                                     |
| `ler-sexta.ts`            | Lê a planilha de sexta enviada aqui e a cruza com o catálogo pelo mesmo caminho da importação de Ofertas                    |
| `ler-campanhas.ts`        | Lê cada arquivo pelo caminho da aba Ofertas (`lerMatrizPlanilha`, detecção de layout, títulos de seção, `lerCamposDaLinha`) |
| `assinatura-produto.ts`   | Palavras, tamanhos e variantes da descrição, com as funções do cruzamento com o catálogo                                    |
| `cruzar-campanhas.ts`     | Acha o registro da campanha ou explica por que não achou                                                                    |
| `resolver-preco.ts`       | Confere o preço Clube da campanha                                                                                           |
| `montar-reativacao.ts`    | Status de cada linha e decisões manuais                                                                                     |
| `exportar-reativacao.ts`  | O que vai para o arquivo do Clube (só prontos) e o que bloqueia a exportação                                                |
| `relatorio-reativacao.ts` | Relatório de conferência; importa o `xlsx`, carregado só ao baixar                                                          |
| `estado-reativacao.ts`    | O que fica salvo no navegador                                                                                               |
| `use-reativacao.ts`       | Estado da tela                                                                                                              |

## Regras

- A coluna `EAN` nunca é lida: no modelo de cartazes ela traz a vigência (`OFERTA DISPONIVEL DO DIA 10 ATÉ 13 DE DEZ`).
- Achado só quando palavras, tamanho e variante batem. Tamanho diferente (330ML x 473ML) é outro produto; sem tamanho de um lado, revisão.
- A campanha precisa cobrir as variantes do item (TRAD E ZERO cobre ZERO; TRAD não cobre TRAD E ZERO). `COM SAL`/`SEM SAL` contam como variante.
- Campanha com palavras a mais (marca, linha, sabor) nunca é escolhida sozinha. Uma palavra em comum não basta.
- Marca colada a outra palavra (`NEWBRAZ` na sexta, `RAPNEWBRAZ` na campanha): só quando nada bateu e fora das listas "X E Y", com a regra global de Ofertas (`acharPalavrasColadas`: palavra de 5+ letras ausente do lote, fim de uma única palavra do lote com até 4 letras a mais, ou o contrário). O cruzamento é refeito com todas as regras; o achado sai como `palavra_colada` com aviso na linha.
- Exata vence normalizada. Mesmo produto em dois arquivos: mesmo preço = um achado; preços diferentes = revisão.
- Preço Clube: número finito, maior que zero, menor que o normal e pelo menos 30% dele (`FRACAO_MINIMA_CLUBE`). "A CADA 100G" vai para revisão. Clube da campanha abaixo do preço da sexta só avisa.
- Custo cadastrado acima do Clube da campanha: mesma regra de Ofertas, exportação espera "Custo conferido".
- Limite da campanha convertido por `aplicarRegras` com o fardo que o item já resolveu em Ofertas.

## Planilha de sexta enviada aqui

- Mesmo caminho da importação de Ofertas: `lerMatrizPlanilha` -> detecção de layout (com os layouts lembrados) -> títulos de seção -> `processarLinhasOfertasEmLotes` com o catálogo inteiro. Layout que pede mapeamento não é adivinhado: a planilha fica não lida, com o motivo.
- Código com dúvida (mesmo critério do filtro "Com dúvida" de Ofertas) fica "Sem código" até "Confirmar código"; a confirmação vale só para aqueles códigos.
- "Revisar códigos" abre o mesmo modal da aba Ofertas (`DialogRevisaoOferta`): marcar e confirmar códigos, nome, imagem e custo. Os códigos compatíveis são refeitos com o catálogo ao abrir (`itemComMapasDoCatalogo`), porque o estado salvo não os guarda; a edição volta ao item salvo por `aplicarRevisaoNoItem` (mesma regra de Ofertas: códigos confirmados que mudam voltam para revisão). Com a fonte "aba Ofertas", a revisão continua sendo feita lá. A memória de códigos de Ofertas não é gravada daqui.
- Trocar a planilha de sexta limpa as decisões: elas são do item da planilha anterior.
- Estado salvo na versão 2 (`fonteSexta`). A versão 1 (sempre a aba Ofertas) é convertida mantendo lote e decisões.

## Status

| Status         | Vai para o Clube                                                              |
| -------------- | ----------------------------------------------------------------------------- |
| Pronto         | Sim                                                                           |
| Ambíguo        | Depois de escolher o item da campanha                                         |
| Preço inválido | Não: corrija a planilha da campanha e carregue de novo                        |
| Sem código     | Não, sem item no catálogo; com código em dúvida, depois de "Confirmar código" |
| Só sexta       | Não; "Marcar como tratado" tira das pendências                                |
