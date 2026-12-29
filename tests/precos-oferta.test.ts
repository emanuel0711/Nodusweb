/**
 * Preço normal e preço Clube lado a lado na tabela de ofertas (pedido do
 * emanuel, 2026-12-09): o preço Clube ausente ou sem desconto tem que saltar
 * aos olhos sem abrir a oferta.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { formatarPreco, situacaoPrecoClube } from "../src/modules/ofertas/precos.ts";

test("formata em reais com vírgula, e traço quando não há preço", () => {
  assert.equal(formatarPreco(4.09).replace(/\s/g, " "), "R$ 4,09");
  assert.equal(formatarPreco(22.9).replace(/\s/g, " "), "R$ 22,90");
  assert.equal(formatarPreco(1234.5).replace(/\s/g, " "), "R$ 1.234,50");
  assert.equal(formatarPreco(null), "—");
  assert.equal(formatarPreco(Number.NaN), "—");
});

test("preço Clube igual ou maior que o da oferta é apontado; menor, não", () => {
  assert.equal(situacaoPrecoClube({ preco: 18.99, precoClube: 18.99 }), "igual");
  assert.equal(situacaoPrecoClube({ preco: 18.99, precoClube: 19.99 }), "maior");
  assert.equal(situacaoPrecoClube({ preco: 18.99, precoClube: 17.99 }), null);
  // Um centavo já decide.
  assert.equal(situacaoPrecoClube({ preco: 18.99, precoClube: 19 }), "maior");
  assert.equal(situacaoPrecoClube({ preco: 18.99, precoClube: 18.98 }), null);
});

test("compara em centavos: resto binário não vira diferença de preço", () => {
  assert.notEqual(0.1 + 0.2, 0.3);
  assert.equal(situacaoPrecoClube({ preco: 0.3, precoClube: 0.1 + 0.2 }), "igual");
  assert.equal(situacaoPrecoClube({ preco: 0.1 + 0.2, precoClube: 0.3 }), "igual");
  assert.equal(situacaoPrecoClube({ preco: 18.99, precoClube: 18.990000001 }), "igual");
});

test("aceita preço em texto, com vírgula ou ponto", () => {
  assert.equal(situacaoPrecoClube({ preco: "18,99", precoClube: "18.99" }), "igual");
  assert.equal(situacaoPrecoClube({ preco: "R$ 18,99", precoClube: 19.99 }), "maior");
  assert.equal(situacaoPrecoClube({ preco: "18,99", precoClube: "17,99" }), null);
  assert.equal(situacaoPrecoClube({ preco: "1.234,56", precoClube: "1234,56" }), "igual");
});

test("sem um dos preços, ou com preço zerado ou ilegível, não compara", () => {
  for (const vazio of [null, undefined, "", 0, "0,00", 0.004, -5, "a combinar", Number.NaN]) {
    assert.equal(situacaoPrecoClube({ preco: vazio, precoClube: 18.99 }), null, String(vazio));
    assert.equal(situacaoPrecoClube({ preco: 18.99, precoClube: vazio }), null, String(vazio));
  }
});

test("tabela de ofertas mostra o preço Clube abaixo do normal, na mesma coluna", async () => {
  const tela = await readFile(
    new URL("../src/routes/_authenticated/ofertas.tsx", import.meta.url),
    "utf8",
  );
  assert.match(tela, /<TableHead className="ofertas-col--preco">Preço \/ Clube<\/TableHead>/);
  assert.match(tela, /formatarPreco\(item\.precoClube\)/);
  assert.match(tela, /situacaoPrecoClube\(item\)/);
  // 9 colunas desde que "Confiança" saiu: nada de coluna nova que estoure a largura.
  assert.equal((tela.match(/<TableHead[ >]/g) ?? []).length, 9);
});
