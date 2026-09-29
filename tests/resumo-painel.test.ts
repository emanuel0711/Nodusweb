import assert from "node:assert/strict";
import test from "node:test";
import { resumirPainel } from "../src/modules/catalogo/resumo-painel";

test("painel distingue sucesso de catálogo vazio", () => {
  const ok = { count: 10, error: null };
  assert.deepEqual(resumirPainel(ok, ok, ok, { data: [{ id: "a" }], error: null }), {
    totalProducts: 10,
    withImage: 10,
    runsThisWeek: 10,
    recent: [{ id: "a" }],
  });
  const vazio = { count: 0, error: null };
  assert.deepEqual(resumirPainel(vazio, vazio, vazio, { data: [], error: null }), {
    totalProducts: 0,
    withImage: 0,
    runsThisWeek: 0,
    recent: [],
  });
});

test("falha em qualquer consulta do painel não vira zero", () => {
  for (let indice = 0; indice < 4; indice++) {
    const resultados = Array.from({ length: 4 }, (_, i) => ({
      count: null,
      data: null,
      error: i === indice ? { message: "Falha de acesso" } : null,
    }));
    assert.throws(
      () => resumirPainel(resultados[0]!, resultados[1]!, resultados[2]!, resultados[3]!),
      /Falha de acesso/,
    );
  }
});
