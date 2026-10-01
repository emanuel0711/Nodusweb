# Auditoria de precisão da busca de imagens

## Escopo e conclusão

Esta rodada auditou somente descoberta, validação textual, score e aprovação de imagens. Matching de catálogo, códigos internos, EANs secundários, importação e pesquisa de produtos não foram alterados.

O problema de precisão está confirmado e permanece aberto. O score atual não representa conflitos explícitos de marca, tamanho, variante, embalagem ou família. Uma imagem visualmente boa, proveniente de uma fonte valorizada, pode superar o limite automático mesmo quando o título identifica outro produto.

## Caminho atual

1. **Produto:** descrição, categoria e um EAN chegam ao pipeline.
2. **Classificação:** EAN público força `industrializado`; categoria, código interno de peso ou descrição por quilo podem classificar como `variavel`.
3. **Consulta base:** industrializados preservam a descrição normalizada no Google e tentam Cosmos, EAN Pictures e UPC Item DB pelo EAN. Produtos variáveis removem medidas, unidades e códigos internos.
4. **Fabricante:** uma lista fixa detecta algumas marcas. Antes da consulta, medida, unidade, código interno e a própria marca são removidos.
5. **Varejistas:** medidas, unidades e códigos internos são removidos antes da consulta. Zaffari e Carrefour aceitam um produto bruto quando ao menos metade das palavras restantes aparece no título.
6. **Validação técnica:** baixa resolução, download inválido, limite de bytes e formatos não reconhecidos são rejeitados. Essa etapa valida o arquivo, não a identidade do produto.
7. **Score:** usa sobreposição de palavras, bônus por medida compatível, qualidade visual e peso da fonte. Medida incompatível não gera penalidade. Marca, sabor, variante, família e apresentação não possuem sinais separados.
8. **Ordenação:** score decrescente, limitado aos cinco primeiros candidatos.
9. **Aprovação automática:** o primeiro candidato com score igual ou superior a cinquenta é salvo como imagem do produto.
10. **Revisão:** só ocorre quando existem candidatos, mas o melhor fica abaixo do limite.

## Regressão Red Horse contra Red Bull

Alvo: `ENERGETICO RED HORSE 2L`.

Candidato real: `Energético Red Bull Lata 355ml`, Zaffari.

Resultado reproduzido nesta rodada: score sessenta e seis, tecnicamente aprovável.

O mecanismo é determinístico:

- consulta industrializada original: `energetico red horse 2l`;
- consulta dos varejistas: `energetico red horse`, pois `2l` é removido;
- título normalizado: `energetico red bull lata 355ml`;
- termos usados pelo score: `energetico`, `red`, `horse`; `2l` é descartado por ter menos de três caracteres;
- correspondência: dois de três termos, porque `energetico` e `red` coincidem;
- a diferença `horse` contra `bull` não é interpretada como conflito de marca;
- `2L` contra `355ml` não é interpretado como conflito de volume;
- qualidade visual e confiança da Zaffari elevam o total acima do limite automático.

O mesmo candidato apareceu em coleta anterior e na repetição real desta auditoria. Cosmos permaneceu primeiro com score oitenta. A existência do Cosmos reduz o dano neste caso específico, mas não protege o produto quando essa imagem estiver ausente ou falhar.

## Outros falsos positivos observados

Na coleta real anterior, oito candidatos finais eram textuais e cinco superavam o limite automático. Além do Red Bull:

- `LEITE COND CCGL 395G SEMI DESNATADO` recebeu `Leite UHT Semidesnatado Santa Clara 1 Litro`, score sessenta e três;
- `PIZZA SEARA 460G LOMBO COM CATUPIRY` recebeu `Pizza de Frango com Catupiry Seara 460g`, score setenta e sete;
- o mesmo alvo recebeu `Pizza de Lombo com Requeijão Lebon 400g`, score sessenta e seis.

Esses títulos comprovam conflitos semânticos de família, marca, tamanho ou sabor. Os arquivos visuais continuam sem rótulo humano; a auditoria não declara que uma imagem representa corretamente seu título.

A matriz controlada contém treze cenários. Nove foram construídos com conflito explícito e todos os nove alcançaram o limite automático atual:

- marca diferente;
- tamanho diferente;
- variante diferente;
- embalagem diferente;
- unidade simples contra multipack;
- família, marca e tamanho diferentes;
- mesma marca e outro produto;
- mesma marca e outro sabor;
- Red Horse contra Red Bull.

## Normalização e identidade

### Informações preservadas

- acentos são removidos;
- texto vira minúsculo;
- pontuação vira espaço;
- palavras com três ou mais caracteres entram na cobertura;
- medidas com três ou mais caracteres, como `500g` e `355ml`, podem entrar como palavras;
- título e URL são combinados no alvo do score.

### Informações perdidas ou enfraquecidas

- `1L` e `2L` deixam de ser termos por terem menos de três caracteres;
- varejistas e fabricantes removem medidas antes da consulta;
- `pacote`, `caixa`, `bandeja` e termos semelhantes são stop words;
- marca não é extraída como campo separado;
- sabores e variantes não são extraídos como campos separados;
- quantidades de multipack não são comparadas;
- medida compatível concede bônus, mas medida incompatível ou ausente não muda o score;
- palavras genéricas e fragmentos de marca têm o mesmo peso;
- tokens encontrados na URL contam como identidade mesmo quando a estrutura da URL não é semanticamente confiável.

## Fontes

| Fonte               | Identidade disponível                                | Risco atual                                                                                                    |
| ------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Cosmos              | URL montada por EAN exato; título é o próprio código | Baixo risco de identidade quando o EAN está correto; pouco texto descritivo                                    |
| EAN Pictures        | URL montada por EAN exato                            | Mesmo modelo do Cosmos; disponibilidade instável no ambiente medido                                            |
| UPC Item DB por EAN | EAN retornado, título e imagens                      | `eanExato` só é marcado quando o código retornado coincide; adequada para política baseada em identidade exata |
| UPC Item DB textual | Título e imagem por texto                            | Precisa das mesmas proteções de identidade das buscas varejistas                                               |
| Google Images       | HTML, URL e associação heurística de títulos         | Títulos podem não corresponder às URLs; deve exigir revisão ou evidência textual forte                         |
| Fabricante oficial  | Domínio confiável e contexto de página               | Marca implícita é forte, mas domínio não prova produto, sabor ou tamanho corretos                              |
| Zaffari             | Título estruturado e imagens do catálogo             | Título é útil, mas o filtro atual aceita metade das palavras e remove medidas da consulta                      |
| Carrefour           | Título estruturado quando responde                   | Mesmo risco textual da Zaffari; nesta coleta respondeu com bloqueios e não contribuiu                          |

Fontes de EAN exato e fontes textuais não devem compartilhar a mesma política de identidade. Confiabilidade da fonte comprova origem, não correspondência do produto.

## Falsos negativos

Endurecimento cego também é perigoso:

- um título legítimo pode omitir a marca;
- um título legítimo pode omitir a medida;
- fabricante oficial pode usar nome abreviado;
- a descrição interna pode usar abreviações diferentes do comércio;
- um candidato por EAN exato pode ter apenas o código como título;
- sinônimos comerciais podem alterar família ou apresentação sem indicar incompatibilidade.

Na matriz, os casos com marca ausente e tamanho ausente ainda obtêm scores altos. Isso não prova correção: prova que ausência deve levar a revisão, enquanto contradição explícita pode justificar rejeição ou penalidade forte.

## Score e aprovação automática

O score atual não discrimina identidade de modo suficiente para fontes textuais.

Para um candidato sem EAN exato:

- metade dos termos já evita o teto de baixa correspondência;
- correspondência textual pode fornecer até cinquenta e cinco pontos;
- qualidade visual pode fornecer até vinte e cinco pontos;
- fonte pode fornecer até quinze pontos;
- não existe veto para conflito crítico.

Logo, qualidade e fonte podem compensar um produto incorreto. A aprovação automática utiliza apenas o total e não consulta um estado separado de identidade. Um candidato incompatível pode ser salvo automaticamente quando ocupa a primeira posição.

## Recomendações

### Validação de identidade antes da aprovação textual

**Problema →** score único mistura identidade, qualidade e fonte.

**Evidência →** todos os nove conflitos explícitos da matriz superaram o limite; Red Bull real obteve sessenta e seis para Red Horse.

**Causa →** ausência de estados independentes para compatível, contraditório e ausente.

**Correção proposta →** calcular sinais de identidade antes do score e exigir `compatível` para aprovação automática textual. `ausente` deve ir para revisão. `contraditório` deve ser rejeitado ou receber teto abaixo da aprovação.

**Falso positivo →** redução direta de candidatos com conflito explícito.

**Falso negativo →** moderado se ausência for confundida com conflito; por isso os estados precisam ser separados.

**Desempenho →** processamento textual local, sem novas requisições ou downloads.

**Validação →** matriz desta auditoria, candidatos reais, rótulos humanos e comparação de precisão por fonte.

### Medidas canônicas e incompatibilidade explícita

**Problema →** `2L` é descartado e `355ml` não contradiz o alvo.

**Evidência →** Red Horse contra Red Bull e Downy de volumes diferentes.

**Causa →** filtro por tamanho de token e bônus apenas positivo.

**Correção proposta →** extrair medidas antes da tokenização, converter unidades compatíveis para base canônica e distinguir `igual`, `ausente` e `diferente`.

**Falso positivo →** reduz troca de tamanho e peso.

**Falso negativo →** baixo quando ambas as medidas são explícitas; alto se a ausência for tratada como diferença.

**Desempenho →** custo local desprezível.

**Validação →** equivalências como litro contra mililitros, decimais com vírgula, peso, volume e ausência de metadado.

### Marca, família, variante e apresentação como sinais separados

**Problema →** sobreposição genérica esconde contradições importantes.

**Evidência →** Red Horse contra Red Bull, leite condensado contra leite UHT, pizza lombo contra frango, pó contra líquido e vácuo contra almofada.

**Causa →** bag of words sem semântica de campos.

**Correção proposta →** extrair sinais estruturados com confiança e vocabulários gerais. Aplicar rejeição forte somente quando ambos os lados informarem valores incompatíveis. Ausência deve gerar revisão.

**Falso positivo →** redução ampla dos conflitos encontrados.

**Falso negativo →** risco relevante para marcas ausentes, abreviações e sinônimos; exige avaliação humana antes de ativar hard reject.

**Desempenho →** local; não requer ampliar fontes.

**Validação →** matriz por eixo de identidade e amostra humana equilibrada com candidatos válidos e inválidos.

### Política por origem

**Problema →** confiança na fonte hoje soma pontos mesmo com identidade fraca.

**Evidência →** Zaffari e fabricante oficial conseguem elevar candidatos conflitantes.

**Causa →** origem e identidade são aditivas no mesmo total.

**Correção proposta →** EAN exato confiável pode usar sua identidade direta. UPC textual, Google e varejistas precisam do gate textual. Fabricantes podem assumir marca pelo domínio, mas ainda devem validar família, variante e medida.

**Falso positivo →** reduz compensação indevida por fonte.

**Falso negativo →** baixo se a política preservar EAN exato e tratar metadado ausente como revisão.

**Desempenho →** nenhuma chamada adicional.

**Validação →** relatório separado por fonte com precisão humana, cobertura e taxa de revisão.

## Dados e limitações

- base existente: vinte produtos, dezesseis categorias, todos `UNVERIFIED`;
- matriz de precisão: treze casos, nove incompatíveis, dois plausíveis e dois com metadado insuficiente;
- rótulos humanos na matriz: zero;
- repetição real: um alvo Red Horse, dois candidatos finais, sem gravação no catálogo;
- o diagnóstico textual prova conflitos de metadado, não o conteúdo visual do arquivo;
- não há taxa confiável de precisão enquanto os candidatos não forem revisados por pessoa.

## Status

**AUDIT COMPLETED**

O defeito foi reproduzido, suas causas foram localizadas, os riscos opostos foram documentados e a matriz permanente foi criada. A precisão da produção não está corrigida nesta rodada, conforme a regra de não alterar score ou aprovação antes do diagnóstico.
