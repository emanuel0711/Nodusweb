/**
 * Nome editado no modal: o cruzamento (sem regra nova) roda com o nome editado
 * e sugere os produtos do catálogo, sem marcar nada na oferta.
 * Caso real: planilha "TALHARIM", nome editado para "ESPAGUETE".
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  processarLinhasOfertas,
  renomearOferta,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";
import { sugerirPeloNomeEditado } from "../src/modules/ofertas/sugestoes-nome-editado.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, ean: string, internal_code: string): Produto {
  return {
    id: ean,
    description,
    ean,
    internal_code,
    promotion_code: null,
    unit: "UN",
    unit_price: 5.99,
    cost: 3.6,
    category: "MASSA RESFRIADA E CONGELADA",
    image_url: "",
    stock_quantity: 100,
  };
}

const catalogo = [
  produto("MASSA FRESCA NONANELLA 400G PASTEL DL", "7898013651387", "66047"),
  produto("MASSA FRESCA NONANELLA 400G ESPAGUETE", "7898013651585", "65974"),
  produto("MASSA FRESCA NONANELLA 400G TALHARIM", "7898013651592", "65976"),
];

function oferta(nome: string): Oferta {
  const [primeira] = processarLinhasOfertas(
    [{ PRODUTO: nome, OFERTA: 5.99, CLUBE: 4.99, LIMITE: "" }],
    catalogo,
  );
  return primeira!;
}

test("renomear para ESPAGUETE sugere o espaguete sem mexer nos códigos da oferta", () => {
  const original = oferta("MASSA FRESCA NONANELLA 400G TALHARIM");
  assert.deepEqual(original.codigos, ["7898013651592"]);
  const renomeada = renomearOferta(original, "MASSA FRESCA NONANELLA 400G ESPAGUETE")!;
  // O nome editado só muda o que aparece: os códigos continuam os da planilha.
  assert.deepEqual(renomeada.codigos, ["7898013651592"]);

  const sugestoes = sugerirPeloNomeEditado(renomeada, catalogo);
  assert.deepEqual(
    sugestoes.filter((s) => s.escolhidoPeloCruzamento).map((s) => [s.codigo, s.descricao]),
    [["7898013651585", "MASSA FRESCA NONANELLA 400G ESPAGUETE"]],
  );
  assert.ok(!sugestoes.some((s) => s.codigo === "7898013651592" && s.escolhidoPeloCruzamento));
});

test("sem nome editado não há sugestões", () => {
  assert.deepEqual(
    sugerirPeloNomeEditado(oferta("MASSA FRESCA NONANELLA 400G TALHARIM"), catalogo),
    [],
  );
});

test("as sugestões são as mesmas do cruzamento de uma planilha com o nome editado", () => {
  const renomeada = renomearOferta(
    oferta("MASSA FRESCA NONANELLA 400G TALHARIM"),
    "MASSA FRESCA NONANELLA 400G ESPAGUETE",
  )!;
  const direto = oferta("MASSA FRESCA NONANELLA 400G ESPAGUETE");
  assert.deepEqual(
    sugerirPeloNomeEditado(renomeada, catalogo)
      .filter((s) => s.escolhidoPeloCruzamento)
      .map((s) => s.codigo),
    direto.codigos,
  );
});

test("oferta antiga sem a linha da planilha também recebe sugestões", () => {
  const { linhaOrigem: _linha, ...semLinha } = renomearOferta(
    oferta("MASSA FRESCA NONANELLA 400G TALHARIM"),
    "MASSA FRESCA NONANELLA 400G ESPAGUETE",
  )!;
  assert.deepEqual(
    sugerirPeloNomeEditado(semLinha, catalogo)
      .filter((s) => s.escolhidoPeloCruzamento)
      .map((s) => s.codigo),
    ["7898013651585"],
  );
});
