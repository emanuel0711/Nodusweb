import assert from "node:assert/strict";
import test from "node:test";
import type { CandidatoImagemServidor } from "../src/modules/imagens/busca-imagens.functions";
import { aprovavelAutomaticamente } from "../src/modules/imagens/aprovacao-automatica";
import { expandirDescricaoImagem } from "../src/modules/imagens/consulta-imagem";
import {
  avisosIdentidade,
  recalcularScoreImagem,
  ROTULO_PROTECAO_MARCA_AUSENTE,
  ROTULO_PROTECAO_MARCA_OU_MEDIDA,
} from "../src/modules/imagens/score-imagem";

// Caso real (21/12/2026): sem imagem na Cosmos, o Zaffari devolveu outra marca
// e outro peso com nota 71 na revisão.
const PRODUTO = "MASSA MOSMANN 750G SEMOLA PARAFUSO";
const LEXICO = new Set(["mosmann", "isabela"]);
const COM_LEXICO = { marca: ["mosmann"], marcasConhecidas: LEXICO };

function pontuar(
  titulo: string,
  opcoes: Parameters<typeof recalcularScoreImagem>[3] = COM_LEXICO,
  eanExato = false,
  source = eanExato ? "cosmos" : "zaffari",
): CandidatoImagemServidor {
  return recalcularScoreImagem(
    {
      url: "https://zaffari.vteximg.com.br/arquivos/ids/329817/1108606-00.jpg",
      titulo,
      source,
      score: 0,
      scoreDetails: [],
      width: 1980,
      height: 1980,
      backgroundScore: 1,
      eanExato,
    },
    expandirDescricaoImagem(PRODUTO),
    "industrializado",
    opcoes,
  );
}

const rotulos = (candidato: CandidatoImagemServidor) =>
  candidato.scoreDetails.map((item) => item.rotulo);

test("Mosmann 750g contra Isabela 400g fica abaixo do mínimo de aprovação", () => {
  for (const opcoes of [COM_LEXICO, {}]) {
    const candidato = pontuar("Massa Parafuso Sêmola Isabela 400g", opcoes);
    assert.equal(candidato.score, 49);
    assert.equal(candidato.identidade?.estado, "CONTRADICTORY");
    assert.ok(candidato.identidade?.conflitos.includes("medida"));
    assert.ok(rotulos(candidato).includes(ROTULO_PROTECAO_MARCA_OU_MEDIDA));
    assert.equal(aprovavelAutomaticamente(candidato, 50), false);
    assert.deepEqual(avisosIdentidade(candidato.scoreDetails), [
      "Marca diferente",
      "Peso/volume diferente",
    ]);
  }
});

test("só o peso diferente também limita a nota (Orquídea 500g, marca fora do léxico)", () => {
  const candidato = pontuar("Massa Sêmola Parafuso Orquídea 500g");
  assert.equal(candidato.score, 49);
  assert.deepEqual(candidato.identidade?.conflitos, ["medida"]);
  assert.deepEqual(avisosIdentidade(candidato.scoreDetails), ["Peso/volume diferente"]);
});

test("marca conhecida do produto ausente no achado limita a nota", () => {
  const candidato = pontuar("Massa Sêmola Parafuso 750g");
  assert.equal(candidato.score, 49);
  assert.equal(candidato.identidade?.dimensoes.marca.estado, "UNKNOWN");
  assert.ok(rotulos(candidato).includes(ROTULO_PROTECAO_MARCA_AUSENTE));
  assert.deepEqual(avisosIdentidade(candidato.scoreDetails), ["Sem a marca do produto"]);
});

test("mesma marca e mesmo peso não perdem pontos", () => {
  const candidato = pontuar("Massa Sêmola Parafuso Mosmann 750g");
  assert.ok(candidato.score > 49, `nota ${candidato.score}`);
  assert.equal(candidato.identidade?.estado, "COMPATIBLE");
  assert.equal(
    rotulos(candidato).some((rotulo) => rotulo.startsWith("Proteção")),
    false,
  );
  assert.deepEqual(avisosIdentidade(candidato.scoreDetails), []);
});

test("EAN exato não é limitado pela marca ou peso do título", () => {
  const candidato = pontuar("7896324232059", COM_LEXICO, true);
  assert.ok(candidato.score > 49, `nota ${candidato.score}`);
  assert.equal(
    rotulos(candidato).some((rotulo) => rotulo.startsWith("Proteção")),
    false,
  );
});

test("avisos ignoram score_details antigo ou malformado", () => {
  assert.deepEqual(avisosIdentidade(null), []);
  assert.deepEqual(avisosIdentidade({ rotulo: "x" }), []);
  assert.deepEqual(avisosIdentidade([{ pontos: 10 }, "texto", null]), []);
  assert.deepEqual(avisosIdentidade([{ rotulo: "Identidade · conflito em marca", pontos: 0 }]), [
    "Marca diferente",
  ]);
});

test("site oficial sem a marca no título não perde pontos por marca ausente", () => {
  const candidato = pontuar("Massa Sêmola Parafuso 750g", COM_LEXICO, false, "oficial_mosmann");
  assert.ok(candidato.score > 49, `nota ${candidato.score}`);
  assert.equal(rotulos(candidato).includes(ROTULO_PROTECAO_MARCA_AUSENTE), false);
  // Peso diferente continua limitando, mesmo no site oficial.
  const outroPeso = pontuar("Massa Sêmola Parafuso 500g", COM_LEXICO, false, "oficial_mosmann");
  assert.equal(outroPeso.score, 49);
});
