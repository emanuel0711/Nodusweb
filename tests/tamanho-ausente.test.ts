/**
 * Quando o tamanho da oferta não existe no catálogo (ex.: MAT INSET 420ML, só
 * há 270ML e 360ML), a revisão mostra a mesma marca/tipo em outros tamanhos,
 * todos desmarcados. Nenhum tamanho diferente é escolhido automaticamente
 * (decisão do emanuel, 2026-12-09).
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
  produto("INSETICIDA MAT INSET AERO 360ML M INSET 33%GTS", "1"),
  produto("INSETICIDA MAT INSET AERO 360ML CITRONELA 33%GTS", "2"),
  produto("INSETICIDA MAT INSET AERO 270ML S/CHEIRO", "3"),
  produto("INSETICIDA GEL MAT INSET 10G BARATAS", "4"),
  produto("INSETICIDA RAID AERO 420ML MULTI INSETOS LMPM", "5"),
  produto("INSETICIDA MAT INSET 28ML LIQ 45NOITES REFIL", "6"),
];

test("MAT INSET 420ML sem cadastro mostra os outros tamanhos do aerossol, desmarcados", () => {
  const r = selecionarCodigosOferta("INSETICIDA AERO MAT INSET 420ML ORIGINAL", catalogo, false);
  assert.deepEqual(r.codigos, []);
  assert.deepEqual((r.candidatos ?? []).map((p) => p.ean).sort(), ["1", "2", "3"]);
  assert.match(r.motivo ?? "", /tamanho/i);
  for (const decisao of Object.values(r.decisoesPorCodigo ?? {}))
    assert.equal(decisao.status, "descartado");
});

test("o tamanho certo continua automático e não traz outros tamanhos", () => {
  const r = selecionarCodigosOferta("INSETICIDA MAT INSET AERO 360ML CITRONELA", catalogo, false);
  assert.deepEqual(r.codigos, ["2"]);
});

test("Raid 420ML não aparece para Mat Inset: a marca tem que bater", () => {
  const r = selecionarCodigosOferta("INSETICIDA AERO MAT INSET 420ML ORIGINAL", catalogo, false);
  assert.ok(!(r.candidatos ?? []).some((p) => p.ean === "5"));
});

test("outra marca ou outro tipo nunca aparece como outro tamanho", () => {
  const itens = [
    produto("LING AURORA 700G SUINA CHURRASCO", "11"),
    produto("LING LEBON 800G CONG FRANGO PCT", "12"),
    produto("NATA DEALE 300G POTE", "21"),
    produto("REQUEIJAO BAKY 180G CREMOSO TRADICIONAL POTE", "22"),
    produto("REQUEIJAO DEALE 180G TRADICIONAL", "23"),
  ];
  const eans = (oferta: string) =>
    (selecionarCodigosOferta(oferta, itens, false).candidatos ?? []).map((p) => p.ean).sort();
  assert.ok(!eans("LINGUIÇA LEBON CHURRASCO 600G CONG").includes("11"));
  assert.deepEqual(eans("REQUEIJÃO DEALE 400G POTE"), ["23"]);
});
