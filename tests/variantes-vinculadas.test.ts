/**
 * Variantes dos produtos vinculados mostradas na edição do nome da oferta.
 * Só ajudam a compor o nome exibido: nada aqui muda códigos nem o cruzamento.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alternarVarianteNoNome,
  descricoesDoCatalogo,
  comporNomeComVariantes,
  nomeContemVariante,
  resumirProdutosEncontrados,
  variantesVinculadas,
} from "../src/modules/ofertas/variantes-vinculadas.ts";
import { TAMANHO_MAXIMO_NOME } from "../src/modules/ofertas/processar-ofertas.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, ean: string, internal_code: string | null = null): Produto {
  return {
    id: ean,
    description,
    ean,
    internal_code,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: 1,
  };
}

const ofertaFanta = {
  codigos: ["111", "112", "222", "333", "444"],
  nomesPorCodigo: {
    "111": "REFRIG FANTA 2L UVA PET",
    // Mesmo produto com outro EAN: aparece uma vez só, com os dois códigos.
    "112": "REFRIG FANTA 2L UVA PET",
    "222": "REFRIG FANTA 2L LARANJA PET",
    "333": "REFRIG FANTA 2L GUARANA PET",
    // Código sem descrição no catálogo fica de fora.
  },
};

test("lista uma variante por descrição, sem a parte comum nem a embalagem", () => {
  assert.deepEqual(variantesVinculadas(ofertaFanta), [
    { codigos: ["111", "112"], descricao: "REFRIG FANTA 2L UVA PET", variante: "UVA" },
    { codigos: ["222"], descricao: "REFRIG FANTA 2L LARANJA PET", variante: "LARANJA" },
    { codigos: ["333"], descricao: "REFRIG FANTA 2L GUARANA PET", variante: "GUARANA" },
  ]);
});

test("sem base comum de duas palavras, a variante é a descrição inteira", () => {
  const variantes = variantesVinculadas({
    codigos: ["1", "2"],
    nomesPorCodigo: { "1": "SABONETE LUX ROSAS", "2": "SABONETE DOVE KARITE" },
  });
  assert.deepEqual(
    variantes.map((v) => v.variante),
    ["SABONETE LUX ROSAS", "SABONETE DOVE KARITE"],
  );
});

test("um único produto vinculado devolve uma entrada (a UI não mostra a lista)", () => {
  assert.equal(
    variantesVinculadas({ codigos: ["1"], nomesPorCodigo: { "1": "ARROZ ALFA 5KG" } }).length,
    1,
  );
  assert.deepEqual(variantesVinculadas({ codigos: ["1"] }), []);
});

test("resumo da coluna Produto encontrado continua igual", () => {
  assert.equal(
    resumirProdutosEncontrados(["REFRIG FANTA 2L UVA PET", "REFRIG FANTA 2L LARANJA PET"]),
    "UVA / LARANJA",
  );
  assert.equal(resumirProdutosEncontrados(["A B", "C D"]), "A B / C D");
  assert.equal(resumirProdutosEncontrados([" X "]), "X");
  assert.equal(resumirProdutosEncontrados([]), "Não encontrado");
});

test("alternar inclui a variante no fim e tira se já estiver no nome", () => {
  const todas = ["UVA", "LARANJA", "GUARANA"];
  let nome = alternarVarianteNoNome("Fanta 2L", "UVA", todas);
  assert.equal(nome, "Fanta 2L UVA");
  nome = alternarVarianteNoNome(nome, "LARANJA", todas);
  assert.equal(nome, "Fanta 2L UVA / LARANJA");
  nome = alternarVarianteNoNome(nome, "GUARANA", todas);
  assert.equal(nome, "Fanta 2L UVA / LARANJA / GUARANA");
  assert.equal(alternarVarianteNoNome(nome, "LARANJA", todas), "Fanta 2L UVA / GUARANA");
  assert.equal(alternarVarianteNoNome(nome, "UVA", todas), "Fanta 2L LARANJA / GUARANA");
  assert.equal(alternarVarianteNoNome(nome, "GUARANA", todas), "Fanta 2L UVA / LARANJA");
  assert.equal(alternarVarianteNoNome("Fanta 2L uva", "UVA", todas), "Fanta 2L");
});

test("a variante só conta como trecho inteiro do nome", () => {
  assert.equal(nomeContemVariante("SUCO UVAIA", "UVA"), false);
  assert.equal(nomeContemVariante("SUCO UVA/MACA", "UVA"), true);
  assert.equal(nomeContemVariante("SUCO (UVA)", "UVA"), false);
  assert.equal(nomeContemVariante("SUCO UVA", ""), false);
});

test("compor acrescenta só as variantes que faltam e respeita o tamanho máximo", () => {
  assert.equal(
    comporNomeComVariantes("Fanta 2L laranja", ["UVA", "LARANJA", "GUARANA"]),
    "Fanta 2L laranja / UVA / GUARANA",
  );
  const longo = comporNomeComVariantes("X".repeat(TAMANHO_MAXIMO_NOME - 3), ["UVA", "LARANJA"]);
  assert.equal(longo.length, TAMANHO_MAXIMO_NOME);
});

test("compor usa as variantes já no fim do nome para decidir o separador", () => {
  assert.equal(
    comporNomeComVariantes("Feijão PRETO 1KG", ["CARIOCA 1KG", "PRETO 1KG"]),
    "Feijão PRETO 1KG / CARIOCA 1KG",
  );
});

test("acha no catálogo a descrição de códigos que a oferta guardou sem descrição", () => {
  const catalogo = [
    produto("REFRIG CHARRUA 3L GUARANA", "7894900851700"),
    produto("REFRIG CHARRUA 3L LARANJA", "7894900851717"),
  ];
  assert.deepEqual(descricoesDoCatalogo(catalogo, ["7894900851700", "999"], false), {
    "7894900851700": "REFRIG CHARRUA 3L GUARANA",
  });
});
