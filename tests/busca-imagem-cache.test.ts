import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
process.env.NODUS_IMAGE_OBSERVABILITY = "true";
const chamadas: string[] = [];
let cancelar: AbortController | undefined;
let falhaTransitoriaFabricante = false;
let candidatosBase: object[] = [];
Object.assign(globalThis, {
  __fonteAuditoria: async (fonte: string) => {
    chamadas.push(fonte);
    if (fonte === "base") cancelar?.abort();
    return {
      candidatos: fonte === "base" ? candidatosBase : [],
      limite: null,
      falhaTransitoria: fonte === "fabricante" && falhaTransitoriaFabricante,
    };
  },
});
registerHooks({
  resolve(specifier, context, next) {
    const nome =
      specifier === "./busca-imagens.functions"
        ? "buscarCandidatosImagem"
        : specifier === "./busca-fabricantes.functions"
          ? "buscarCandidatosFabricante"
          : specifier === "./busca-web-imagens.functions"
            ? "buscarCandidatosWeb"
            : null;
    if (!nome) return next(specifier, context);
    const fonte =
      nome === "buscarCandidatosImagem"
        ? "base"
        : nome === "buscarCandidatosFabricante"
          ? "fabricante"
          : "web";
    return {
      url: `data:text/javascript,${encodeURIComponent(`export const ${nome}=()=>globalThis.__fonteAuditoria('${fonte}');`)}`,
      shortCircuit: true,
    };
  },
});
const { buscarCandidatosImagem } = await import("../src/modules/imagens/buscar-imagem.functions");
const { RitmoVarejista } = await import("../src/modules/imagens/ritmo-varejista");
test("cancelamento após base impede fallback e não grava resultado em cache", async () => {
  cancelar = new AbortController();
  await assert.rejects(
    buscarCandidatosImagem({ data: { descricao: "cancelamento" }, signal: cancelar.signal }),
    { name: "AbortError" },
  );
  assert.deepEqual(chamadas, ["base"]);
  cancelar = undefined;
  chamadas.length = 0;
  await buscarCandidatosImagem({ data: { descricao: "cancelamento" } });
  assert.deepEqual(chamadas, ["base", "fabricante", "web"]);
});
test("consultas simultâneas compartilham busca; repetição usa cache", async () => {
  chamadas.length = 0;
  const [nova, compartilhada] = await Promise.all([
    buscarCandidatosImagem({ data: { descricao: "cache" } }),
    buscarCandidatosImagem({ data: { descricao: "cache" } }),
  ]);
  assert.deepEqual(chamadas, ["base", "fabricante", "web"]);
  assert.equal(nova.observabilidade?.pipeline.origem, "nova");
  assert.equal(compartilhada.observabilidade?.pipeline.origem, "compartilhada");
  const cache = await buscarCandidatosImagem({ data: { descricao: "cache" } });
  assert.equal(cache.observabilidade?.pipeline.origem, "cache");
  assert.equal(chamadas.length, 3);
});

test("falha transitória (429/503) chega ao resultado e não entra no cache", async () => {
  chamadas.length = 0;
  falhaTransitoriaFabricante = true;
  const primeira = await buscarCandidatosImagem({ data: { descricao: "transitoria" } });
  assert.equal(primeira.falhaTransitoria, true);
  assert.deepEqual(chamadas, ["base", "fabricante", "web"]);

  falhaTransitoriaFabricante = false;
  const segunda = await buscarCandidatosImagem({ data: { descricao: "transitoria" } });
  assert.equal(segunda.falhaTransitoria, false);
  assert.equal(segunda.observabilidade?.pipeline.origem, "nova");
  assert.deepEqual(chamadas, ["base", "fabricante", "web", "base", "fabricante", "web"]);
});

const URL_COSMOS = "https://cdn-cosmos.bluesoft.com.br/products/7897395031626";
const candidatoEan = (extra: object = {}) => ({
  url: URL_COSMOS,
  titulo: "7897395031626",
  source: "cosmos",
  score: 0,
  scoreDetails: [],
  width: 800,
  height: 800,
  backgroundScore: 1,
  eanExato: true,
  ...extra,
});
const DADOS_EAN = { ean: "7897395031626", descricao: "ENERGETICO TNT 473ML" };

test("EAN exato aprovável encerra a busca depois da Cosmos", async () => {
  chamadas.length = 0;
  candidatosBase = [candidatoEan()];
  const resultado = await buscarCandidatosImagem({ data: DADOS_EAN });
  assert.deepEqual(chamadas, ["base"]);
  assert.equal(resultado.candidatos[0]?.url, URL_COSMOS);
});

test("EAN exato já rejeitado continua a busca, mesmo com o resultado anterior em cache", async () => {
  chamadas.length = 0;
  candidatosBase = [candidatoEan()];
  await buscarCandidatosImagem({ data: { ...DADOS_EAN, urlsRejeitadas: [URL_COSMOS] } });
  assert.deepEqual(chamadas, ["base", "fabricante", "web"]);
});

test("EAN exato pequeno demais ou candidato sem EAN não encerram a busca", async () => {
  for (const [descricao, extra] of [
    ["ENERGETICO PEQUENO 473ML", { width: 200, height: 200 }],
    ["ENERGETICO SEM EAN 473ML", { eanExato: false }],
  ] as const) {
    chamadas.length = 0;
    candidatosBase = [candidatoEan(extra)];
    await buscarCandidatosImagem({ data: { ...DADOS_EAN, descricao } });
    assert.deepEqual(chamadas, ["base", "fabricante", "web"], descricao);
  }
});

test("candidato descartado ou rejeitado não tira do corte o que serve para revisão", async () => {
  const achado = (id: string, titulo: string) =>
    candidatoEan({
      url: `https://loja.test/${id}.jpg`,
      titulo,
      source: "zaffari",
      eanExato: false,
    });
  // Sem metade das palavras: quarentena, mas com prioridade de identidade maior
  // que a do multipack, que é conflito e mesmo assim fica na revisão.
  const descartados = [1, 2, 3, 4].map((n) => achado(`d${n}`, "Energético"));
  const rejeitado = achado("rejeitado", "Energético Marca Forte");
  const multipack = achado("multipack", "Energético Marca Forte Grande 473ml pack 6");
  candidatosBase = [...descartados, rejeitado, multipack];
  const { candidatos } = await buscarCandidatosImagem({
    data: { descricao: "ENERGETICO MARCA FORTE GRANDE 473ML", urlsRejeitadas: [rejeitado.url] },
  });
  assert.equal(candidatos.length, 5);
  assert.equal(candidatos[0]?.url, multipack.url);
});

test("varejista esgotado no lote: etapa pulada é falha temporária", async () => {
  chamadas.length = 0;
  candidatosBase = [];
  const ritmo = new RitmoVarejista();
  await ritmo.executar(async () => ({
    candidatos: [],
    falhaTransitoria: true,
    limite: { esperaMs: 120_000 },
  }));
  assert.equal(ritmo.esgotado, true);
  const resultado = await buscarCandidatosImagem({ data: { descricao: "esgotado" }, ritmo });
  assert.deepEqual(chamadas, ["base", "fabricante"]);
  assert.equal(resultado.falhaTransitoria, true);
  assert.deepEqual(resultado.etapasTransitorias, ["zaffari"]);
});
