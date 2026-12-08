import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alterarAgrupamentoOfertas,
  processarLinhasOfertas,
} from "../src/modules/ofertas/processar-ofertas.ts";
import { classificarAgrupamento } from "../src/modules/ofertas/agrupamento-oferta.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

const produto = (id: string, description: string): Produto => ({
  id,
  description,
  ean: "789000000" + id.padStart(4, "0"),
  internal_code: null,
  promotion_code: null,
  unit: "UN",
  unit_price: null,
  cost: null,
  image_url: null,
  stock_quantity: 10,
});

const catalogo = [
  produto("1", "REFRIG COCA COLA 2L"),
  produto("2", "REFRIG COCA COLA ZERO 2L"),
  produto("3", "ARROZ TIO JOAO BRANCO 5KG"),
  produto("4", "ARROZ TIO JOAO PARBOILIZADO 5KG"),
  produto("5", "SUCO FRISCO UVA 25G"),
  produto("6", "SUCO FRISCO LARANJA 25G"),
  produto("7", "LAVA ROUPAS BRILHANTE 800G"),
];

const processar = (nome: string) =>
  processarLinhasOfertas([{ PRODUTO: nome, OFERTA: "5,99" }], catalogo);

test("variantes confirmadas pelo catálogo são separadas e lembram a linha de origem", () => {
  const ofertas = processar("COCA COLA TRAD / ZERO 2L");
  assert.equal(ofertas.length, 2);
  assert.deepEqual(
    ofertas.map((o) => o.agrupamentoDetectado),
    ["split", "split"],
  );
  assert.ok(ofertas.every((o) => o.origemId === "linha-0"));
  assert.ok(ofertas.every((o) => o.nomeOriginal === "COCA COLA TRAD / ZERO 2L"));
});

test("arroz branco e parboilizado separados por barra viram duas ofertas", () => {
  const ofertas = processar("ARROZ TIO JOAO BRANCO / PARBOILIZADO 5KG");
  assert.deepEqual(
    ofertas.map((o) => o.codigos),
    [["7890000000003"], ["7890000000004"]],
  );
});

test("sabores continuam agrupados em uma linha", () => {
  const [oferta, ...resto] = processar("SUCO FRISCO SABORES 25G");
  assert.equal(resto.length, 0);
  assert.equal(oferta?.agrupamentoDetectado, "grouped");
  assert.equal(oferta?.codigos.length, 2);
});

test("produto sem variantes declaradas é único", () => {
  const ofertas = processar("BRILHANTE 800G");
  assert.equal(ofertas.length, 1);
  assert.equal(ofertas[0]?.agrupamentoDetectado, "single");
});

test("variantes sem confirmação no catálogo pedem revisão", () => {
  const ofertas = processar("LEITE TIROL 1L INTEGRAL E DESNATADO");
  assert.ok(ofertas.length >= 1);
  assert.ok(ofertas.every((o) => o.agrupamentoDetectado === "review"));
  assert.ok(ofertas.every((o) => Boolean(o.motivoRevisao)));
  assert.equal(
    classificarAgrupamento("X", [{ codigos: ["1"] }, { codigos: [] }]).classificacao,
    "review",
  );
});

test("manter agrupado reúne as variantes separadas em uma oferta com o nome original", () => {
  const ofertas = processar("COCA COLA TRAD / ZERO 2L");
  const { ofertas: unidas, erro } = alterarAgrupamentoOfertas(
    ofertas,
    ofertas[1]!,
    "grouped",
    catalogo,
  );
  assert.equal(erro, undefined);
  assert.equal(unidas.length, 1);
  assert.equal(unidas[0]?.nome, "COCA COLA TRAD / ZERO 2L");
  assert.deepEqual(unidas[0]?.codigos, ["7890000000001", "7890000000002"]);
  assert.equal(unidas[0]?.modoAgrupamento, "grouped");
  assert.equal(unidas[0]?.preco, 5.99);

  const { ofertas: separadas } = alterarAgrupamentoOfertas(unidas, unidas[0]!, "auto", catalogo);
  assert.deepEqual(
    separadas.map((o) => o.codigos),
    [["7890000000001"], ["7890000000002"]],
  );
  assert.ok(separadas.every((o) => o.modoAgrupamento === "auto"));
});

test("reagrupar mantém as outras ofertas na mesma posição", () => {
  const ofertas = processarLinhasOfertas(
    [
      { PRODUTO: "BRILHANTE 800G", OFERTA: "9,99" },
      { PRODUTO: "COCA COLA TRAD / ZERO 2L", OFERTA: "5,99" },
      { PRODUTO: "SUCO FRISCO SABORES 25G", OFERTA: "1,99" },
    ],
    catalogo,
  );
  assert.equal(ofertas.length, 4);
  const { ofertas: resultado } = alterarAgrupamentoOfertas(
    ofertas,
    ofertas[2]!,
    "grouped",
    catalogo,
  );
  assert.deepEqual(
    resultado.map((o) => o.nome),
    ["BRILHANTE 800G", "COCA COLA TRAD / ZERO 2L", "SUCO FRISCO SABORES 25G"],
  );
});

test("separar produtos sem variantes explícitas não altera a lista", () => {
  const ofertas = processar("BRILHANTE 800G");
  const resultado = alterarAgrupamentoOfertas(ofertas, ofertas[0]!, "split", catalogo);
  assert.ok(resultado.erro);
  assert.equal(resultado.ofertas, ofertas);
});
