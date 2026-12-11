/**
 * Tipo, marca e medida batem e só o código da variante está escrito de outro
 * jeito: "ESPAGUETTE NISSIN 500G T3/T5 MIN" na oferta e "ESPAGUETTE NISSIN
 * 500G T3MIN" / "... T5MIN" no ERP. Antes a linha ficava sem nenhum
 * candidato; agora os itens aparecem desmarcados para escolha manual.
 *
 * Descrições reais do catálogo; códigos e estoque fictícios.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import { processarLinhasOfertas } from "../src/modules/ofertas/processar-ofertas.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, codigo: string, estoque = 10): Produto {
  return {
    id: codigo,
    description,
    ean: codigo,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: 7.99,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: estoque,
  };
}

const NISSIN = [
  produto("ESPAGUETTE NISSIN 500G T3MIN", "301", 79),
  produto("ESPAGUETTE NISSIN 500G T5MIN", "302", 51),
  produto("ESPAGUETTE NISSIN 500G YAKISSOBA DESIDRATADO", "303", 0),
  produto("MACARRAO NISSIN 500G ESPAGUETTE T5MIN INTEGRAL", "304", 0),
  produto("ESPAGUETTE NISSIN 1KG T3MIN", "305"),
  produto("ESPAGUETTE RENATA 500G T3MIN", "306"),
  produto("ESPAGUETTE NISSIN 500G T3MIN KIT 2UN", "307"),
];

const OUTROS = Array.from({ length: 320 }, (_, i) =>
  produto(`DETERGENTE MARCA${i} 500ML NEUTRO`, String(9000 + i)),
);

const candidatos = (oferta: string, catalogo: Produto[]) => {
  const selecao = selecionarCodigosOferta(oferta, catalogo, false);
  return {
    codigos: selecao.codigos,
    candidatos: (selecao.candidatos ?? []).map((p) => p.ean),
    motivo: selecao.motivo,
  };
};

for (const [rotulo, extra] of [
  ["catálogo pequeno", []],
  ["catálogo indexado", OUTROS],
] as const) {
  test(`${rotulo}: T3/T5 MIN lista T3MIN e T5MIN desmarcados`, () => {
    const r = candidatos("ESPAGUETTE NISSIN 500G T3/T5 MIN", [...NISSIN, ...extra]);
    assert.deepEqual(r.codigos, []);
    assert.deepEqual(r.candidatos, ["301", "302"]);
    assert.match(r.motivo ?? "", /variante está escrita de outro jeito/);
  });

  test(`${rotulo}: T3 MIN separado também acha T3MIN, sem marcar`, () => {
    const r = candidatos("ESPAGUETTE NISSIN 500G T3 MIN", [...NISSIN, ...extra]);
    assert.deepEqual(r.codigos, []);
    assert.deepEqual(r.candidatos, ["301"]);
  });
}

test("o contrário também vale: oferta junta (T3MIN) e cadastro separa (T3 MIN)", () => {
  const catalogo = [produto("ESPAGUETTE MARCAX 500G T3 MIN", "1")];
  const r = candidatos("ESPAGUETTE MARCAX 500G T3MIN", catalogo);
  assert.deepEqual(r.codigos, []);
  assert.deepEqual(r.candidatos, ["1"]);
});

test("item com zero estoque continua listado: estoque não decide", () => {
  const catalogo = [
    produto("ESPAGUETTE NISSIN 500G T3MIN", "1", 0),
    produto("ESPAGUETTE NISSIN 500G T5MIN", "2", 0),
  ];
  assert.deepEqual(candidatos("ESPAGUETTE NISSIN 500G T3/T5 MIN", catalogo).candidatos, ["1", "2"]);
});

test("outra medida, outra marca, kit e outra variante não entram", () => {
  const r = candidatos("ESPAGUETTE NISSIN 500G T3/T5 MIN", NISSIN);
  for (const codigo of ["303", "304", "305", "306", "307"])
    assert.ok(!r.candidatos.includes(codigo));
  // Sem medida na oferta não há o que conferir: nada é sugerido por aqui.
  assert.deepEqual(candidatos("ESPAGUETTE NISSIN T3/T5 MIN", NISSIN).candidatos, []);
});

test("palavra que não é junção das partes da oferta não vira candidato", () => {
  const catalogo = [produto("ESPAGUETTE NISSIN 500G T7MIN", "1")];
  assert.deepEqual(candidatos("ESPAGUETTE NISSIN 500G T3/T5 MIN", catalogo).candidatos, []);
});

test("nome do ERP completo continua selecionado automaticamente", () => {
  assert.deepEqual(candidatos("ESPAGUETTE NISSIN 500G T3MIN", NISSIN).codigos, ["301"]);
});

test("pipeline completo: a linha da planilha chega à revisão com os dois candidatos", () => {
  const [oferta] = processarLinhasOfertas(
    [{ DESCRICAO: "ESPAGUETTE NISSIN 500G T3/T5 MIN", PRECO: "7,99", CLUBE: "6,49" }],
    [...NISSIN, ...OUTROS],
  );
  assert.ok(oferta);
  assert.deepEqual(oferta.codigos, []);
  assert.match(oferta.motivoRevisao ?? "", /variante está escrita de outro jeito/);
  assert.deepEqual(Object.keys(oferta.nomesPorCodigo ?? {}), ["301", "302"]);
});

test('linhas "X E Y" continuam no caminho das variantes listadas', () => {
  const catalogo = [
    produto("ESPAGUETTE NISSIN 500G T3MIN", "1"),
    produto("ESPAGUETTE NISSIN 500G T5MIN", "2"),
  ];
  const r = candidatos("ESPAGUETTE NISSIN 500G T3MIN E T5MIN", catalogo);
  assert.deepEqual(r.codigos, []);
  assert.deepEqual(r.candidatos, ["1", "2"]);
  assert.match(r.motivo ?? "", /lista mais de uma variante/);
});
