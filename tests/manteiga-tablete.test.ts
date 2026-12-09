/**
 * Manteiga: "TABLETE" na oferta = "BARRA" ou "TAB" no ERP (mesma embalagem).
 * "PT" é pote, outra embalagem, e não entra. Fora da manteiga, TABLETE
 * continua sendo só TABLETE (chocolate, goiabada, pastilha sanitária).
 *
 * Descrições reais do catálogo; códigos e estoque fictícios (repo público).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, codigo: string): Produto {
  return {
    id: codigo,
    description,
    ean: codigo,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: 10,
  };
}

const catalogo = [
  produto("MANTEIGA ELEGE 200G C/SAL PT", "1"),
  produto("MANTEIGA ELEGE 200G EXTRA C/SAL BARRA", "2"),
  produto("MANTEIGA ELEGE 200G EXTRA S/SAL BARRA", "3"),
  produto("MANTEIGA PRESIDENT 200G GASTRONOMIQUE S/SAL TAB", "4"),
  produto("MANTEIGA PRESIDENT 200G GASTRONOMIQUE TAB C/SAL", "5"),
  produto("MANTEIGA TIROL 200G C/SAL TABLETE", "6"),
  produto("CHOCOLATE GAROTO 80G BARRA CROCANTE TABLETE", "7"),
  produto("CHOCOLATE LACTA 34G AO LEITE TABLETE", "8"),
  produto("GOIABADA FUGINI 300G TABLETE", "9"),
];
const sel = (oferta: string) => selecionarCodigosOferta(oferta, catalogo, false);
const candidatos = (oferta: string) => (sel(oferta).candidatos ?? []).map((p) => p.ean).sort();

test("MANTEIGA TABLETE encontra a BARRA, nunca o pote", () => {
  assert.deepEqual(sel("MANTEIGA ELEGÊ 200G TABLETE COM SAL").codigos, ["2"]);
  assert.deepEqual(sel("MANTEIGA ELEGÊ 200G TABLETE SEM SAL").codigos, ["3"]);
  assert.deepEqual(sel("MANTEIGA PRESIDENT 200G TABLETE COM SAL").codigos, ["5"]);
  assert.deepEqual(sel("MANTEIGA TIROL 200G TABLETE COM SAL").codigos, ["6"]);
});

test("TABLETE COM E SEM SAL fica em revisão com as duas barras", () => {
  const r = sel("MANTEIGA ELEGÊ 200G TABLETE COM E SEM SAL");
  assert.deepEqual(r.codigos, []);
  assert.deepEqual(candidatos("MANTEIGA ELEGÊ 200G TABLETE COM E SEM SAL"), ["2", "3"]);
});

test("COM E SEM SAL sem embalagem nunca escolhe sozinho", () => {
  const tirol = [
    produto("MANTEIGA TIROL 200G C/SAL TABLETE", "41"),
    produto("MANTEIGA TIROL 200G C/SAL POTE", "42"),
    produto("MANTEIGA TIROL 200G S/SAL TABLETE", "43"),
  ];
  const r = selecionarCodigosOferta("MANTEIGA TIROL 200G COM E SEM SAL", tirol, false);
  assert.deepEqual(r.codigos, []);
  assert.deepEqual((r.candidatos ?? []).map((p) => p.ean).sort(), ["41", "42", "43"]);
});

test("manteiga sem embalagem citada continua como antes", () => {
  assert.ok(sel("MANTEIGA ELEGÊ 200G COM SAL").codigos.length > 0);
});

test("fora da manteiga, BARRA e TABLETE não se misturam", () => {
  assert.deepEqual(sel("CHOCOLATE LACTA 34G AO LEITE TABLETE").codigos, ["8"]);
  assert.deepEqual(sel("GOIABADA FUGINI 300G TABLETE").codigos, ["9"]);
  assert.deepEqual(sel("CHOCOLATE LACTA 34G AO LEITE BARRA").codigos, []);
});
