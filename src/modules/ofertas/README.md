# Ofertas

Regras determinísticas para transformar uma oferta em dados do Clube.

- `codigos-oferta.ts`: normalização de medidas, variantes, exclusões, famílias equivalentes e seleção somente no catálogo.
- `processar-ofertas.ts`: fluxo puro de cruzamento, separação de variantes e agrupamento, compartilhado com os testes.
- `agrupamento-oferta.ts`: classifica cada linha como única, agrupada, separada ou em revisão e define o controle manual (Automático / Manter agrupado / Separar produtos).
- `fardos.ts`: fardos de bebida. Separa o fardo fechado (cadastrado como 1 und) da unidade avulsa e sinaliza leituras incertas.
- `regras-oferta.ts`: unidade de venda, limite e fardos.
- `use-ofertas.ts`: estado de revisão, rascunho, carregamento do catálogo e exportação.

“Sabores” só expande uma família compatível e exige gramatura. Ambiguidades não escolhem o primeiro candidato. Produtos equivalentes retornam todos os códigos únicos. As variantes tradicional/zero e branco/parboilizado permanecem distintas.

## Agrupamento e separação

Cada linha da planilha recebe uma classificação, exibida na tabela abaixo do nome:

| Classificação     | Quando                                                                                              | Exemplo                                     |
| ----------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Único             | Nada indica mais de um produto.                                                                     | `BRILHANTE 800G`                            |
| Agrupado          | "sabores", "fragrâncias", "sortidos" ou família de sabores com vários códigos.                      | `SUCO FRISCO SABORES 25G`                   |
| Separado          | Variantes explícitas (tradicional/zero, branco/parboilizado, marcas) todas confirmadas no catálogo. | `COCA COLA TRAD / ZERO 2L`                  |
| Revisar separação | Variantes ou fardo que o catálogo não confirma com segurança. A linha entra na contagem de revisão. | `FARDO BRAHMA 350ML C/24` com cadastro C/12 |

O controle da linha permite **Automático**, **Manter agrupado** (une as ofertas separadas da mesma linha em uma só, com o nome original e todos os códigos) e **Separar produtos**. As ofertas separadas guardam `origemId` e `nomeOriginal` para poderem ser reunidas depois, inclusive após reabrir o rascunho.

## Fardos de bebida

Um limite em fardos ("2 fardos", "1 cx") vira unidades conforme o fardo:

- **Fardo aberto** (o catálogo só tem a unidade avulsa): Refri 2L = 8, Refri 3L = 6, Refri 1,5L = 6, Refri 200ml = 12, Lata (269/350/473ml) = 12, Powerade = 6, Chopp 1L = 6, energético 473ml = 6, demais = 12.
- **Fardo fechado** (o catálogo cadastra o fardo inteiro, ex.: `CERV BRAHMA LT 350ML FD C/12`, `COCA COLA 350ML PACK C/6`): **1 fardo = 1 und**. O fardo não é dividido em latas e o limite não é multiplicado.

Uma oferta de lata avulsa nunca recebe o código do fardo fechado. Uma oferta de fardo usa o fardo fechado com a mesma quantidade e, se ele não existir, a unidade avulsa. Vai para "Revisar separação" quando a quantidade citada difere do cadastro fechado ou do padrão, ou quando a oferta é avulsa e o catálogo só tem o fardo fechado.

### Escolha manual do fardo

Quando a regra automática não serve (ex.: cerveja 350ml vendida em fardo de 24, ou um fardo que deve contar como 1 und), a linha da bebida mostra um seletor de fardo na tabela: **automático**, **fardo fechado (1 und)** ou **fardo aberto com 6, 8, 12 ou 24 und**. A escolha fica em `fardoManual` na oferta e vence as heurísticas. Ela continua valendo quando a linha é recalculada (reabrir o rascunho, reagrupar) e tira a linha de "Revisar separação" quando a dúvida era só do fardo. Escolher fardo fechado sem o fardo cadastrado no catálogo mantém a linha em revisão. Voltar para "automático" remove a escolha.

Execute `pnpm test` com Node.js 24 para os testes de seleção, importação CSV/XLSX e exportação. Veja [`docs/validacoes/VALIDACAO-EANS.md`](../../../docs/validacoes/VALIDACAO-EANS.md) para evidências e limitações.
