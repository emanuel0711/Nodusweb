import assert from "node:assert/strict";
import test from "node:test";
import { decidirResultadoBusca } from "../src/modules/imagens/aprovacao-automatica";
import type { CandidatoImagemServidor } from "../src/modules/imagens/busca-imagens.functions";
import { expandirDescricaoImagem } from "../src/modules/imagens/consulta-imagem";
import {
  emQuarentena,
  motivosQuarentena,
  recalcularScoreImagem,
  restaurarDaQuarentena,
  restauradoDaQuarentena,
  ROTULO_QUARENTENA,
} from "../src/modules/imagens/score-imagem";

const LEXICO = new Set(["mosmann", "isabela", "yoki", "nonna", "elma", "mangiare", "frimesa"]);

type Ajustes = {
  marca?: string[];
  semLexico?: boolean;
  eanExato?: boolean;
  tipo?: "industrializado" | "variavel";
  source?: string;
};

function pontuar(produto: string, titulo: string, ajustes: Ajustes = {}): CandidatoImagemServidor {
  return recalcularScoreImagem(
    {
      url: "https://zaffari.vteximg.com.br/arquivos/ids/1/foto.jpg",
      titulo,
      source: ajustes.source ?? "zaffari",
      score: 0,
      scoreDetails: [],
      width: 1000,
      height: 1000,
      backgroundScore: 1,
      eanExato: ajustes.eanExato ?? false,
    },
    expandirDescricaoImagem(produto),
    ajustes.tipo ?? "industrializado",
    ajustes.semLexico ? {} : { marca: ajustes.marca ?? [], marcasConhecidas: LEXICO },
  );
}
const motivos = (...argumentos: Parameters<typeof pontuar>) =>
  motivosQuarentena(pontuar(...argumentos).scoreDetails);

test("caso real: Della Nonna 80g contra Yoki 195g sai da revisão com os motivos", () => {
  const candidato = pontuar(
    "BATATA PALHA DELLA NONNA 80G TEMP CEBOLA SALSA",
    "Batata Palha Yoki Tradicional 195g",
    { marca: ["nonna"] },
  );
  assert.ok(emQuarentena(candidato.scoreDetails));
  assert.deepEqual(motivosQuarentena(candidato.scoreDetails), [
    "Marca diferente",
    "Peso/volume mais de 5% diferente",
    "Menos da metade das palavras",
  ]);
  assert.deepEqual(decidirResultadoBusca([candidato], false, 50), { tipo: "quarentena" });
});

test("marca diferente descarta; sem o léxico do catálogo só avisa", () => {
  const produto = "MASSA MOSMANN 500G SEMOLA PARAFUSO";
  const titulo = "Massa Sêmola Parafuso Isabela 500g";
  assert.deepEqual(motivos(produto, titulo, { marca: ["mosmann"] }), ["Marca diferente"]);
  const semLexico = pontuar(produto, titulo, { semLexico: true });
  assert.ok(semLexico.identidade?.conflitos.includes("marca"));
  assert.equal(emQuarentena(semLexico.scoreDetails), false);
});

test("peso/volume: até 5% fica na revisão, acima disso é descartado", () => {
  const comparar = (produto: string, achado: string) =>
    motivos(`SALGADINHO ELMA ${produto} QUEIJO`, `Salgadinho Elma Queijo ${achado}`, {
      marca: ["elma"],
    });
  const descartado = ["Peso/volume mais de 5% diferente"];
  assert.deepEqual(comparar("100G", "100g"), []);
  assert.deepEqual(comparar("100G", "105g"), []);
  assert.deepEqual(comparar("100G", "95g"), []);
  assert.deepEqual(comparar("100G", "105,1g"), descartado);
  assert.deepEqual(comparar("100G", "106g"), descartado);
  assert.deepEqual(comparar("100G", "94g"), descartado);
  assert.deepEqual(comparar("1KG", "1000g"), []);
  assert.deepEqual(comparar("1L", "1,04 litro"), []);
  assert.deepEqual(comparar("1L", "500ml"), descartado);
  // Grama contra mililitro não se compara: a pessoa decide.
  assert.deepEqual(comparar("500G", "500ml"), []);
  // Com duas medidas no nome, vale a mais próxima.
  assert.deepEqual(comparar("100G", "300g com 3 de 102g"), []);
});

test("até 5% de diferença o candidato vai para revisão, sem aprovação automática", () => {
  const candidato = pontuar("SALGADINHO ELMA 100G QUEIJO", "Salgadinho Elma Queijo 105g", {
    marca: ["elma"],
  });
  assert.equal(candidato.score, 49);
  assert.deepEqual(decidirResultadoBusca([candidato], false, 50), { tipo: "revisar" });
});

test("sabor, variante e tipo de produto diferentes são descartados", () => {
  assert.deepEqual(
    motivos("IOGURTE FRIMESA 450G MORANGO", "Iogurte Frimesa Coco 450g", { marca: ["frimesa"] }),
    ["Sabor diferente"],
  );
  assert.deepEqual(
    motivos("LEITE FRIMESA 1L INTEGRAL", "Leite Frimesa Desnatado 1l", { marca: ["frimesa"] }),
    ["Variante diferente"],
  );
  assert.deepEqual(
    motivos("SHAMPOO FRIMESA 300ML BRILHO", "Amaciante Frimesa Brilho 300ml", {
      marca: ["frimesa"],
    }),
    ["Tipo de produto diferente"],
  );
});

test("palavra a mais no achado não é outro produto: vai para revisão", () => {
  const casos: Array<[string, string]> = [
    ["BISCOITO ISABELA MARIA 400G", "Biscoito Isabela Maria Leite 400g"],
    ["ENERGETICO ISABELA ZERO 473ML", "Energético Isabela Original Zero Açúcar 473ml"],
    ["SALGADINHO ISABELA FRANGO 100G", "Salgadinho Isabela Tradicional Frango 100g"],
    ["ARROZ ISABELA BRANCO 1KG", "Arroz Branco Isabela 1.000g"],
  ];
  for (const [produto, titulo] of casos) {
    const candidato = pontuar(produto, titulo, { marca: ["isabela"] });
    // A aprovação automática continua exigindo identidade sem conflito.
    assert.equal(candidato.identidade?.estado, "CONTRADICTORY", titulo);
    assert.deepEqual(decidirResultadoBusca([candidato], false, 50), { tipo: "revisar" }, titulo);
  }
  assert.deepEqual(
    motivos("ARROZ ISABELA BRANCO 1KG", "Arroz Branco Isabela 2.000g", { marca: ["isabela"] }),
    ["Peso/volume mais de 5% diferente"],
  );
});

test("menos da metade das palavras descarta; exatamente metade não", () => {
  assert.deepEqual(motivos("ESPONJA MACIA GRANDE ROSA", "Esponja de Aço"), [
    "Menos da metade das palavras",
  ]);
  assert.deepEqual(motivos("ESPONJA MACIA GRANDE ROSA", "Esponja Macia"), []);
});

test("marca conhecida ausente descarta, menos no site oficial", () => {
  const produto = "MASSA MOSMANN 750G SEMOLA PARAFUSO";
  const titulo = "Massa Sêmola Parafuso 750g";
  assert.deepEqual(motivos(produto, titulo, { marca: ["mosmann"] }), ["Sem a marca do produto"]);
  assert.deepEqual(motivos(produto, titulo, { marca: ["mosmann"], source: "oficial_mosmann" }), []);
});

test("EAN exato nunca entra em quarentena", () => {
  const candidato = pontuar("BATATA PALHA DELLA NONNA 80G", "Biscoito Yoki Chocolate 500g", {
    marca: ["nonna"],
    eanExato: true,
    source: "cosmos",
  });
  assert.equal(emQuarentena(candidato.scoreDetails), false);
  // Pequena demais para aprovar sozinha: continua na revisão.
  assert.deepEqual(decidirResultadoBusca([{ ...candidato, width: 200 }], false, 50), {
    tipo: "revisar",
  });
});

test("multipack, embalagem e apresentação diferentes continuam na revisão", () => {
  const multipack = pontuar("BARQUETES MANGIARE 110G", "Barquetes Mangiare 110g 26 unidades", {
    marca: ["mangiare"],
  });
  assert.deepEqual(multipack.identidade?.conflitos, ["multipack"]);
  assert.deepEqual(decidirResultadoBusca([multipack], false, 50), { tipo: "revisar" });

  const embalagem = pontuar("MOLHO FRIMESA 300G SACHE LATA", "Molho Frimesa 300g Vácuo Lata Pote", {
    marca: ["frimesa"],
  });
  assert.deepEqual(embalagem.identidade?.conflitos, ["embalagem", "apresentacao"]);
  assert.equal(emQuarentena(embalagem.scoreDetails), false);
});

test("nota 49 sem conflito vai para revisão (caso real: bergamota)", () => {
  const candidato = pontuar("BERGAMOTA MORGOTE KG", "Bergamota Morgote", { tipo: "variavel" });
  assert.equal(candidato.score, 49);
  assert.equal(emQuarentena(candidato.scoreDetails), false);
  assert.deepEqual(decidirResultadoBusca([candidato], false, 50), { tipo: "revisar" });
});

const quarentenado = (url: string) => ({
  url,
  score: 90,
  eanExato: false,
  width: 800,
  height: 800,
  scoreDetails: [
    { rotulo: ROTULO_QUARENTENA, pontos: 0 },
    { rotulo: "Quarentena · Marca diferente", pontos: 0 },
  ],
});

test("decisão: um sobrevivente leva o produto à revisão", () => {
  const bom = { ...quarentenado("bom"), scoreDetails: [] };
  assert.deepEqual(decidirResultadoBusca([quarentenado("a"), bom], false, 50), { tipo: "revisar" });
  // O sobrevivente já rejeitado não conta.
  assert.deepEqual(decidirResultadoBusca([quarentenado("a"), bom], false, 50, new Set(["bom"])), {
    tipo: "quarentena",
  });
});

test("decisão: só quarentena com falha temporária tenta de novo depois", () => {
  assert.deepEqual(decidirResultadoBusca([quarentenado("a")], true, 50), {
    tipo: "tentar_depois",
  });
});

test("decisão: quarentena já rejeitada é sem resultado", () => {
  assert.deepEqual(decidirResultadoBusca([quarentenado("a")], false, 50, new Set(["a"])), {
    tipo: "sem_resultado",
  });
});

test("decisão: com endereço restaurado o produto segue em revisão, achado de novo ou não", () => {
  const restauradas = new Set(["a"]);
  for (const achados of [[quarentenado("a")], [quarentenado("b")], []])
    assert.deepEqual(decidirResultadoBusca(achados, false, 50, new Set(), restauradas), {
      tipo: "revisar",
    });
});

test("restaurar tira a marca, guarda os motivos e não duplica o rótulo", () => {
  const { scoreDetails } = quarentenado("a");
  const restaurado = restaurarDaQuarentena(scoreDetails);
  assert.equal(emQuarentena(restaurado), false);
  assert.equal(restauradoDaQuarentena(restaurado), true);
  assert.equal(restauradoDaQuarentena(scoreDetails), false);
  assert.deepEqual(motivosQuarentena(restaurado), ["Marca diferente"]);
  assert.deepEqual(restaurarDaQuarentena(restaurado), restaurado);
});

test("score_details antigo, vazio ou inválido não é quarentena", () => {
  for (const valor of [null, undefined, "Quarentena", [], [null, 1, { pontos: 0 }]]) {
    assert.equal(emQuarentena(valor), false);
    assert.deepEqual(motivosQuarentena(valor), []);
  }
  const antigo = [{ rotulo: "Identidade · conflito em marca", pontos: 0 }];
  assert.equal(emQuarentena(antigo), false);
});
