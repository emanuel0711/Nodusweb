import test from "node:test";
import assert from "node:assert/strict";
import { lerEntradaLegada } from "../src/shared/recuperar-ofertas";
test("recuperação preserva entrada mas não transfere códigos ou revisões sem dono", () => {
  const r = lerEntradaLegada(
    JSON.stringify({
      nomeArquivo: "ofertas.xlsx",
      ofertas: [
        {
          nome: "LEITE 1L",
          preco: 5,
          precoClube: 4,
          limiteBruto: "12 UN",
          codigos: ["999"],
          revisadoManualmente: true,
        },
      ],
    }),
  );
  assert.deepEqual(r, {
    nomeArquivo: "ofertas.xlsx",
    linhas: [{ PRODUTO: "LEITE 1L", OFERTA: 5, CLUBE: 4, LIMITE: "12 UN" }],
  });
});
test("rascunho inválido não quebra a tela nem oferece recuperação", () => {
  for (const valor of [
    null,
    "{",
    "{}",
    '{"ofertas":null}',
    '{"nomeArquivo":"x","ofertas":[{"nome":"x"}]}',
  ])
    assert.equal(lerEntradaLegada(valor), null);
});
