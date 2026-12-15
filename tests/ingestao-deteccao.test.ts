/** Detecção de colunas: cabeçalhos, conteúdo, De/Por, empates e assinatura. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { camposLidosPeloLeitorAtual } from "../src/modules/ofertas/processar-ofertas.ts";
import {
  aplicarMapeamento,
  assinaturaDoCabecalho,
  CHAVES_CANONICAS,
  detectarLayoutOfertas,
  erroDoMapeamento,
  escolherLinhaDoCabecalho,
  normalizarCabecalhoIngestao,
  notaDoCabecalho,
  sugerirMapeamento,
  type LeituraParaIngestao,
} from "../src/modules/planilhas/ingestao/index.ts";

/** Leitura como a de `lerMatrizPlanilha`, com as linhas montadas pelo cabeçalho 0. */
function leitura(matriz: unknown[][]): LeituraParaIngestao {
  const [cabecalho = [], ...dados] = matriz;
  return {
    matriz,
    indiceCabecalho: 0,
    linhas: dados.map((linha) =>
      Object.fromEntries(cabecalho.map((nome, i) => [String(nome), linha[i] ?? ""])),
    ),
  };
}
const detectar = (matriz: unknown[][]) =>
  detectarLayoutOfertas(leitura(matriz), [], camposLidosPeloLeitorAtual);

test("cabeçalho normalizado ignora acento, caixa, NBSP, quebra de linha e pontuação", () => {
  assert.equal(normalizarCabecalhoIngestao("  PREÇO \nPOR "), "preco por");
  assert.equal(normalizarCabecalhoIngestao("Cód._Interno"), "cod interno");
  assert.equal(normalizarCabecalhoIngestao("Descrição/Produto"), "descricao produto");
});

test("nota do cabeçalho: exato 1, contém 0,7, sinônimo curto só exato", () => {
  assert.equal(notaDoCabecalho("Preço Por", "precoClube"), 1);
  assert.equal(notaDoCabecalho("Preço promocional da semana", "precoClube"), 0.7);
  // "R$" sai antes de comparar: o cabeçalho vira o sinônimo exato.
  assert.equal(notaDoCabecalho("Preço promocional (R$)", "precoClube"), 1);
  assert.equal(notaDoCabecalho("POR", "precoClube"), 1);
  assert.equal(notaDoCabecalho("Valor por kg", "precoClube"), 0);
  assert.equal(notaDoCabecalho("Descrição do item", "nome"), 0.7);
});

test('"oferta" sozinho nunca vira preço Clube: no modelo interno é o preço normal', () => {
  assert.equal(notaDoCabecalho("Oferta", "precoClube"), 0);
  assert.equal(notaDoCabecalho("Preço oferta", "precoClube"), 0);
});

test("De/Por: com dois preços sem nome que decida, o menor é o Clube", () => {
  const r = detectar([
    ["Item", "A", "B"],
    ["ARROZ TIO JOAO 5KG", 21.9, 19.9],
    ["FEIJAO CAMIL 1KG", 8.49, 7.99],
    ["OLEO SOJA COAMO 900ML", 7.49, 7.29],
  ]);
  assert.equal(r.tipo, "automatico");
  assert.deepEqual(r.tipo === "automatico" && r.mapeamento.colunas, {
    nome: 0,
    precoNormal: 1,
    precoClube: 2,
  });
});

test("dois preços sem ordem clara ficam ambíguos e vão para o diálogo", () => {
  const r = detectar([
    ["Item", "A", "B"],
    ["ARROZ TIO JOAO 5KG", 21.9, 19.9],
    ["FEIJAO CAMIL 1KG", 7.99, 8.49],
  ]);
  assert.equal(r.tipo, "ambiguo");
});

test("três colunas de preço sem nome ficam ambíguas", () => {
  const r = detectar([
    ["Item", "A", "B", "C"],
    ["ARROZ TIO JOAO 5KG", 21.9, 19.9, 15.1],
    ["FEIJAO CAMIL 1KG", 8.49, 7.99, 6.1],
  ]);
  assert.equal(r.tipo, "ambiguo");
});

test("duas colunas de nome igualmente boas ficam ambíguas", () => {
  const r = detectar([
    ["Item", "Produto", "Preço Por"],
    ["ARROZ TIO JOAO 5KG", "ARROZ TIO JOAO TIPO 1 5KG", 19.9],
  ]);
  assert.equal(r.tipo, "ambiguo");
});

test("texto de limite com um número não é confundido com preço", () => {
  const { mapeamento } = sugerirMapeamento(
    leitura([
      ["Item", "Regra", "De", "Por"],
      ["ARROZ TIO JOAO 5KG", "LIMITE DE 05 UNDS POR CPF", 21.9, 19.9],
      ["FEIJAO CAMIL 1KG", "LIMITE DE 10 UNDS POR CPF", 8.49, 7.99],
    ]),
  );
  assert.deepEqual(mapeamento.colunas, { nome: 0, limite: 1, precoNormal: 2, precoClube: 3 });
});

test("EAN só é mapeado quando a coluna tem código de barras de verdade", () => {
  const comAviso = sugerirMapeamento(
    leitura([
      ["Produto", "EAN", "Preço Por"],
      ["ARROZ 5KG", "OFERTA VALIDA SOMENTE HOJE", 19.9],
    ]),
  ).mapeamento.colunas;
  assert.equal(comAviso.ean, undefined);
  const comCodigo = sugerirMapeamento(
    leitura([
      ["Produto", "GTIN", "Preço Por"],
      ["ARROZ 5KG", "7896006716112", 19.9],
    ]),
  ).mapeamento.colunas;
  assert.equal(comCodigo.ean, 1);
});

test("uma coluna nunca serve a dois campos", () => {
  const { mapeamento } = sugerirMapeamento(
    leitura([
      ["Produto", "Preço Clube"],
      ["ARROZ 5KG", 19.9],
    ]),
  );
  const usadas = Object.values(mapeamento.colunas);
  assert.equal(new Set(usadas).size, usadas.length);
});

test("linha do cabeçalho: a de mais nomes conhecidos entre as 25 primeiras", () => {
  const matriz = [
    ["Tabela ACME", "dez/2026"],
    [],
    ["Item", "Preço De", "Preço Por"],
    ["ARROZ", 2, 1],
  ];
  assert.equal(escolherLinhaDoCabecalho({ ...leitura(matriz), indiceCabecalho: 0 }), 2);
});

test("cabeçalho com nomes repetidos: a escolha é por índice de coluna", () => {
  const matriz = [
    ["Produto", "Preço", "Preço"],
    ["ARROZ TIO JOAO 5KG", 21.9, 19.9],
    ["FEIJAO CAMIL 1KG", 8.49, 7.99],
  ];
  const linhas = aplicarMapeamento(leitura(matriz), {
    indiceCabecalho: 0,
    colunas: { nome: 0, precoNormal: 1, precoClube: 2 },
  });
  assert.deepEqual(linhas[0], { PRODUTO: "ARROZ TIO JOAO 5KG", OFERTA: 21.9, CLUBE: 19.9 });
});

test("linha mapeada: chaves canônicas em ordem fixa, só os campos mapeados", () => {
  const [linha] = aplicarMapeamento(
    leitura([
      ["Obs", "Fornecedor", "Limite", "Por", "Item"],
      ["exceto mix", "ACME", "3 und", 9.9, "RACAO DODOG 5KG"],
    ]),
    { indiceCabecalho: 0, colunas: { observacao: 0, limite: 2, precoClube: 3, nome: 4 } },
  );
  assert.deepEqual(Object.keys(linha!), ["PRODUTO", "CLUBE", "LIMITE", "OBSERVACAO"]);
  assert.deepEqual(
    CHAVES_CANONICAS.map(([, chave]) => chave),
    ["PRODUTO", "OFERTA", "CLUBE", "LIMITE", "EAN", "Código Interno", "OBSERVACAO"],
  );
});

test("mapeamento inválido explica o motivo", () => {
  const l = leitura([
    ["A", "B"],
    ["x", 1],
  ]);
  assert.match(erroDoMapeamento(l, { indiceCabecalho: 0, colunas: { nome: 0 } })!, /Clube/);
  assert.match(
    erroDoMapeamento(l, { indiceCabecalho: 0, colunas: { nome: 0, precoClube: 0 } })!,
    /mesma coluna/,
  );
  assert.match(
    erroDoMapeamento(l, { indiceCabecalho: 0, colunas: { nome: 0, precoClube: 9 } })!,
    /não existe/,
  );
  assert.equal(
    erroDoMapeamento(l, { indiceCabecalho: 0, colunas: { nome: 0, precoClube: 1 } }),
    null,
  );
});

test("assinatura do cabeçalho ignora caixa, acento e colunas vazias no fim", () => {
  assert.equal(
    assinaturaDoCabecalho(["Item", "Preço De", "Preço Por", "", ""]),
    assinaturaDoCabecalho(["ITEM", "preco de", "PRECO POR"]),
  );
  assert.notEqual(
    assinaturaDoCabecalho(["Item", "Preço De", "Preço Por"]),
    assinaturaDoCabecalho(["Item", "Preço Por", "Preço De"]),
  );
});
