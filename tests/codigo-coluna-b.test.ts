import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import {
  codigoParaBuscaImagem,
  gtinValido,
  lerCodigoProduto,
  lerCodigosProduto,
} from "../src/shared/codigos.ts";
import {
  expandirCodigosDoProduto,
  linhaParaProdutos,
  prepararItensImportacao,
  type Produto,
} from "../src/modules/catalogo/catalogo.ts";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import { lerPlanilha } from "../src/modules/planilhas/planilha.ts";

// Coluna B ("Código") e "Código 2" do ERP: códigos oficiais, com qualquer
// quantidade de dígitos. Caso real: REFRIG COCA COLA 200ML ZERO tinha o EAN-8
// da coluna B descartado porque o "Código 2" estava preenchido.

const CABECALHO = '"Cód. Interno";"Código";"Código 2";"Descrição";"Un.";"Qtd."';

async function lerCsv(...linhas: string[]) {
  return lerPlanilha(new File([[CABECALHO, ...linhas].join("\n")], "BEBIDAS.csv"));
}

async function importar(...linhas: string[]) {
  return (await lerCsv(...linhas)).flatMap((linha) => linhaParaProdutos(linha, "BEBIDAS"));
}

function cadastro(extra: Partial<Produto>): Produto {
  return {
    id: "coca-zero",
    description: "REFRIG COCA COLA 200ML ZERO PET F LISO",
    ean: null,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    cost: null,
    category: "BEBIDAS",
    image_url: null,
    ...extra,
  };
}

test("lerCodigoProduto aceita qualquer quantidade de dígitos e preserva zeros", () => {
  assert.equal(lerCodigoProduto("39489"), "39489");
  assert.equal(lerCodigoProduto("78933873"), "78933873");
  assert.equal(lerCodigoProduto("080432400432"), "080432400432");
  assert.equal(lerCodigoProduto("7894900702217"), "7894900702217");
  assert.equal(lerCodigoProduto("17891030300303"), "17891030300303");
  assert.equal(lerCodigoProduto("1663.0"), "1663");
  assert.equal(lerCodigoProduto(7894900702217), "7894900702217");
  assert.equal(lerCodigoProduto(1663), "1663");
});

test("lerCodigoProduto mantém marcas do ERP ao redor do número, como antes", () => {
  assert.equal(lerCodigoProduto("7896029087015 H"), "7896029087015");
  assert.equal(lerCodigoProduto("-7891151039635"), "7891151039635");
  assert.equal(lerCodigoProduto("--7894900061512"), "7894900061512");
  assert.equal(lerCodigoProduto("AD7896012879801"), "7896012879801");
  assert.equal(lerCodigoProduto("1-606529910969"), "1606529910969");
});

test("lerCodigoProduto rejeita notação científica, letras no meio e texto", () => {
  assert.equal(lerCodigoProduto("7,89284E+12"), "");
  assert.equal(lerCodigoProduto("2,7897E+13"), "");
  assert.equal(lerCodigoProduto("7.89284e+12"), "");
  assert.equal(lerCodigoProduto("210201PBA063102"), "");
  assert.equal(lerCodigoProduto("SACOLA POSTO VA"), "");
  assert.equal(lerCodigoProduto(""), "");
  assert.equal(lerCodigoProduto(null), "");
  assert.equal(lerCodigoProduto(7.5), "");
});

test("lerCodigosProduto separa vários códigos e descarta os inválidos", () => {
  assert.deepEqual(lerCodigosProduto("7891234567896; 39489|7,89284E+12"), [
    "7891234567896",
    "39489",
  ]);
});

test("Coca-Cola 200ml Zero: coluna B (EAN-8) é o código principal e Código 2 é mantido", async () => {
  const [coca] = await importar(
    "35765;78933873;7894900702217;REFRIG COCA COLA 200ML ZERO PET F LISO ;UN;702",
  );
  assert.equal(coca!.ean, "78933873");
  assert.deepEqual(coca!.additional_eans, ["7894900702217"]);
});

test("códigos curtos, EAN-8, UPC-12, EAN-13 e DUN-14 da coluna B entram no cadastro", async () => {
  const produtos = await importar(
    "1;39489;7898961269139;PRODUCAO UNTA FORMA GALAO;UN;1",
    "2;39489;;PRODUTO SO PLU 1L;UN;1",
    "3;78908901;;REFRIG COCA COLA 200ML;UN;1",
    "4;070330713406;;APARELHO TESTE C/2UN;UN;1",
    "5;7891234567895;;PRODUTO EAN13 1L;UN;1",
    "6;17891030300303;;CAIXA DUN14 C/12UN;UN;1",
  );
  assert.deepEqual(
    produtos.map((produto) => [produto.ean, produto.additional_eans]),
    [
      ["39489", ["7898961269139"]],
      ["39489", []],
      ["78908901", []],
      ["070330713406", []],
      ["7891234567895", []],
      ["17891030300303", []],
    ],
  );
});

test("Código 2 é preservado com qualquer formato válido (DUN-14, curto, com marcas)", async () => {
  const produtos = await importar(
    "1;7891234567895;17891234567892;PRODUTO A 1L;UN;1",
    "2;7891234567895;49401;PRODUTO B 1L;UN;1",
    "3;7891151022682;-7891151039635;DROPS TESTE 31,7G;UN;1",
    '4;7891234567895;"7891234567896|7891234567897";PRODUTO C 1L;UN;1',
  );
  assert.deepEqual(produtos[0]!.additional_eans, ["17891234567892"]);
  assert.deepEqual(produtos[1]!.additional_eans, ["49401"]);
  assert.deepEqual(produtos[2]!.additional_eans, ["7891151039635"]);
  assert.deepEqual(produtos[3]!.additional_eans, ["7891234567896", "7891234567897"]);
});

test("coluna B inválida não apaga o Código 2", async () => {
  const produtos = await importar(
    "1;7,89284E+12;7894900702217;REFRIG TESTE A 2L;UN;1",
    "2;210201PBA063102;87802198688;MICROONDAS TESTE 20L;UN;1",
    "3;SACOLA POSTO VA;;SACOLA TESTE N1;UN;1",
    "4;2,7897E+13;;REFRIG TESTE B 2L;UN;1",
  );
  assert.deepEqual(
    produtos.map((produto) => [produto.ean, produto.additional_eans]),
    [
      ["7894900702217", []],
      ["87802198688", []],
      [null, []],
      [null, []],
    ],
  );
});

test("mesmo código na coluna B e no Código 2 não duplica", async () => {
  const [produto] = await importar("1;7891234567895;7891234567895;PRODUTO D 1L;UN;1");
  assert.equal(produto!.ean, "7891234567895");
  assert.deepEqual(produto!.additional_eans, []);
});

test("XLSX numérico mantém o código exato da coluna B", async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["Cód. Interno", "Código", "Código 2", "Descrição", "Un."],
      [35765, 78933873, 7894900702217, "REFRIG COCA COLA 200ML ZERO", "UN"],
      [1, 27897000000013, "", "CAIXA TESTE C/12UN", "UN"],
    ]),
    "Plan1",
  );
  const arquivo = new File([XLSX.write(wb, { bookType: "xlsx", type: "buffer" })], "BEBIDAS.xlsx");
  const produtos = (await lerPlanilha(arquivo)).flatMap((linha) =>
    linhaParaProdutos(linha, "BEBIDAS"),
  );
  assert.deepEqual(
    produtos.map((produto) => [produto.ean, produto.additional_eans]),
    [
      ["78933873", ["7894900702217"]],
      ["27897000000013", []],
    ],
  );
});

test("produto por Kg continua usando a coluna B como código interno", async () => {
  const [kg] = await importar("1;1663;;ABACAXI PEROLA KG;KG;1");
  assert.equal(kg!.internal_code, "1663");
  assert.equal(kg!.ean, null);
  assert.deepEqual(kg!.additional_eans, []);
});

test("layout com coluna EAN explícita continua usando o EAN como principal", () => {
  const [produto] = linhaParaProdutos(
    { Código: "123", EAN: "7891234567895", Descrição: "PRODUTO E 1L", "Un.": "UN" },
    "TESTE",
  );
  assert.equal(produto!.ean, "7891234567895");
});

test("Código 2 curto sobrevive à carga do catálogo e vira código da família", () => {
  const visoes = expandirCodigosDoProduto(
    cadastro({ ean: "39489", additional_eans: ["7898961269139", "49401"] }),
  );
  assert.deepEqual(
    visoes.map((visao) => visao.ean),
    ["39489", "7898961269139", "49401"],
  );
});

test("oferta da Coca-Cola 200ml Zero encontra o código da coluna B e o Código 2", () => {
  const catalogo = expandirCodigosDoProduto(
    cadastro({ ean: "78933873", additional_eans: ["7894900702217"] }),
  );
  assert.deepEqual(
    selecionarCodigosOferta("REFRIG COCA COLA 200ML ZERO", catalogo, false).codigos,
    ["78933873", "7894900702217"],
  );
});

test("reimportação reconhece o cadastro antigo pelo Código 2 e não duplica", () => {
  const antigo = cadastro({ id: "antigo", ean: "7894900702217", additional_eans: [] });
  const [novo] = linhaParaProdutos(
    {
      Código: "78933873",
      "Código 2": "7894900702217",
      Descrição: "REFRIG COCA COLA 200ML ZERO PET F LISO",
      "Un.": "UN",
    },
    "BEBIDAS",
  );
  const { itens } = prepararItensImportacao([novo!], [antigo]);
  assert.equal(itens[0]!.existing_id, "antigo");
});

test("busca de imagem usa o Código 2 quando a coluna B não é GTIN", () => {
  assert.equal(gtinValido("78933873"), true);
  assert.equal(gtinValido("7894900702217"), true);
  assert.equal(gtinValido("39489"), false);
  assert.equal(codigoParaBuscaImagem("78933873", ["7894900702217"]), "78933873");
  assert.equal(codigoParaBuscaImagem("39489", ["7898961269139"]), "7898961269139");
  assert.equal(codigoParaBuscaImagem("2000000000015", ["7898961269139"]), "7898961269139");
  assert.equal(codigoParaBuscaImagem("39489", []), "39489");
  assert.equal(codigoParaBuscaImagem(null), "");
});
