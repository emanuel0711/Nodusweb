import assert from "node:assert/strict";
import test from "node:test";
import {
  aprovavelAutomaticamente,
  CONCORRENCIA_FILA_IMAGENS,
  decidirResultadoBusca,
  escolherAprovacaoAutomatica,
  LADO_MINIMO_APROVACAO_AUTOMATICA,
} from "../src/modules/imagens/aprovacao-automatica";
import type { DiagnosticoIdentidadeImagem } from "../src/modules/imagens/identidade-imagem";

const compativel = { estado: "COMPATIBLE" } as DiagnosticoIdentidadeImagem;
const contraditorio = { estado: "CONTRADICTORY" } as DiagnosticoIdentidadeImagem;

function candidato(
  url: string,
  extra: Partial<Parameters<typeof aprovavelAutomaticamente>[0]> = {},
) {
  return {
    url,
    score: 80,
    eanExato: false,
    width: 800,
    height: 800,
    identidade: compativel,
    ...extra,
  };
}

test("fila do navegador pesquisa 4 produtos por vez", () => {
  assert.equal(CONCORRENCIA_FILA_IMAGENS, 4);
});

test("aprovação automática exige menor lado de 300 px", () => {
  assert.equal(LADO_MINIMO_APROVACAO_AUTOMATICA, 300);
  assert.equal(aprovavelAutomaticamente(candidato("a", { width: 299, height: 900 }), 50), false);
  assert.equal(aprovavelAutomaticamente(candidato("a", { width: 900, height: 299 }), 50), false);
  assert.equal(aprovavelAutomaticamente(candidato("a", { width: 300, height: 300 }), 50), true);
  assert.equal(
    aprovavelAutomaticamente(candidato("a", { eanExato: true, width: 200, height: 200 }), 50),
    false,
  );
});

test("score, identidade e EAN exato continuam valendo", () => {
  assert.equal(aprovavelAutomaticamente(candidato("a", { score: 49 }), 50), false);
  assert.equal(aprovavelAutomaticamente(candidato("a", { identidade: contraditorio }), 50), false);
  assert.equal(
    aprovavelAutomaticamente(candidato("a", { eanExato: true, identidade: contraditorio }), 50),
    true,
  );
});

test("URL já rejeitada nunca é aprovada sozinha; segue para a próxima", () => {
  const lista = [candidato("rejeitada"), candidato("boa")];
  assert.equal(escolherAprovacaoAutomatica(lista, 50, new Set(["rejeitada"]))?.url, "boa");
  assert.equal(escolherAprovacaoAutomatica(lista, 50, new Set(["rejeitada", "boa"])), undefined);
});

test("decisão: aprovar, revisar, tentar depois ou sem resultado", () => {
  assert.deepEqual(decidirResultadoBusca([candidato("a")], false, 50), {
    tipo: "aprovar",
    candidato: candidato("a"),
  });
  // Pequena demais para aprovar sozinha, mas continua para revisão.
  assert.deepEqual(
    decidirResultadoBusca([candidato("a", { width: 200, height: 200 })], false, 50),
    { tipo: "revisar" },
  );
  assert.deepEqual(decidirResultadoBusca([], false, 50), { tipo: "sem_resultado" });
  // 429/503 sem candidato aprovável: volta para pending, não "sem resultado".
  assert.deepEqual(decidirResultadoBusca([], true, 50), { tipo: "tentar_depois" });
  assert.deepEqual(decidirResultadoBusca([candidato("a", { score: 30 })], true, 50), {
    tipo: "tentar_depois",
  });
  // Com candidato aprovável, a falha temporária de outro site não impede a aprovação.
  assert.equal(decidirResultadoBusca([candidato("a")], true, 50).tipo, "aprovar");
});

test("só candidatos já rejeitados não geram revisão vazia", () => {
  const pequena = candidato("rejeitada", { width: 200, height: 200 });
  assert.deepEqual(decidirResultadoBusca([pequena], false, 50, new Set(["rejeitada"])), {
    tipo: "sem_resultado",
  });
  assert.deepEqual(
    decidirResultadoBusca(
      [pequena, candidato("nova", { score: 30 })],
      false,
      50,
      new Set(["rejeitada"]),
    ),
    { tipo: "revisar" },
  );
});
