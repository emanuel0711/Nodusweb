import assert from "node:assert/strict";
import test from "node:test";
import {
  processarLinhasOfertas,
  processarLinhasOfertasEmLotes,
} from "../src/modules/ofertas/processar-ofertas";
import type { Produto } from "../src/modules/catalogo/catalogo";

test("cancelamento interrompe matching antes da próxima linha", async () => {
  const controller = new AbortController();
  const linhas = Array.from({ length: 50 }, () => ({ DESCRICAO: "ARROZ 1KG" }));
  setTimeout(() => controller.abort(), 0);
  await assert.rejects(processarLinhasOfertasEmLotes(linhas, [], controller.signal), {
    name: "AbortError",
  });
});

test("processamento incremental mantém resultado e permite executar timers", async () => {
  const catalogo: Produto[] = ["TRADICIONAL", "ZERO"].map((tipo, i) => ({
    id: String(i),
    description: `REFRIGERANTE PEPSI 2L ${tipo}`,
    ean: `789123456789${i}`,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: 10,
    cost: 5,
    category: "BEBIDAS",
    image_url: null,
  }));
  const linhas = [
    { DESCRICAO: "REFRIGERANTE PEPSI 2L TRAD E ZERO", VENDA: "10", CLUBE: "9" },
    { DESCRICAO: "PRODUTO AUSENTE 500G", VENDA: "3", CLUBE: "2" },
  ];
  let timerExecutou = false;
  setTimeout(() => {
    timerExecutou = true;
  }, 0);
  const resultado = await processarLinhasOfertasEmLotes(linhas, catalogo);
  assert.equal(timerExecutou, true);
  assert.deepEqual(resultado, processarLinhasOfertas(linhas, catalogo));
});
