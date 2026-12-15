/**
 * Preço normal e preço Clube lado a lado na tabela de ofertas (pedido do
 * emanuel, 2026-12-09): o preço Clube ausente ou sem desconto tem que saltar
 * aos olhos sem abrir a oferta.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { clubeSemDesconto, formatarPreco } from "../src/modules/ofertas/precos.ts";

test("formata em reais com vírgula, e traço quando não há preço", () => {
  assert.equal(formatarPreco(4.09).replace(/\s/g, " "), "R$ 4,09");
  assert.equal(formatarPreco(22.9).replace(/\s/g, " "), "R$ 22,90");
  assert.equal(formatarPreco(1234.5).replace(/\s/g, " "), "R$ 1.234,50");
  assert.equal(formatarPreco(null), "—");
  assert.equal(formatarPreco(Number.NaN), "—");
});

test("preço Clube igual ou acima do normal é divergente; sem um dos dois, não compara", () => {
  assert.equal(clubeSemDesconto({ preco: 4.09, precoClube: 3.99 }), false);
  assert.equal(clubeSemDesconto({ preco: 4.09, precoClube: 4.09 }), true);
  assert.equal(clubeSemDesconto({ preco: 4.09, precoClube: 4.19 }), true);
  assert.equal(clubeSemDesconto({ preco: null, precoClube: 3.99 }), false);
  assert.equal(clubeSemDesconto({ preco: 4.09, precoClube: null }), false);
});

test("tabela de ofertas mostra o preço Clube abaixo do normal, na mesma coluna", async () => {
  const tela = await readFile(
    new URL("../src/routes/_authenticated/ofertas.tsx", import.meta.url),
    "utf8",
  );
  assert.match(tela, /<TableHead className="ofertas-col--preco">Preço \/ Clube<\/TableHead>/);
  assert.match(tela, /formatarPreco\(item\.precoClube\)/);
  assert.match(tela, /clubeSemDesconto\(item\)/);
  // 9 colunas desde que "Confiança" saiu: nada de coluna nova que estoure a largura.
  assert.equal((tela.match(/<TableHead[ >]/g) ?? []).length, 9);
});
