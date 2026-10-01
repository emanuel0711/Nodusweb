import assert from "node:assert/strict";
import test from "node:test";
import {
  criarMedidorBuscaImagem,
  tamanhoJsonBytes,
} from "../src/modules/imagens/observabilidade-imagens";

test("observabilidade resume tempos, fontes e rejeições sem dados do produto", () => {
  let agora = 100;
  const emitidos: unknown[] = [];
  const medidor = criarMedidorBuscaImagem({
    buscaId: "busca-segura",
    etapa: "base",
    habilitado: true,
    agora: () => agora,
    emitir: (resumo) => emitidos.push(resumo),
  });
  const observar = medidor.observarDownload("https://cdn-cosmos.example/imagem", "cosmos");
  agora = 125;
  observar({ estado: "sucesso", duracaoMs: 25, bytesRecebidos: 512, statusHttp: 200 });
  medidor.registrarCandidatos("cosmos", 2);
  agora = 130;
  medidor.registrarValido("cosmos", true);
  medidor.registrarRejeicao("cosmos", "resolucao_baixa");
  agora = 140;
  const resumo = medidor.finalizar({
    candidatosFinais: 1,
    payloadCandidatosBytes: 64,
    fontesFinais: ["cosmos"],
  });

  assert.ok(resumo);
  assert.equal(resumo.duracaoTotalMs, 40);
  assert.equal(resumo.primeiroCandidatoMs, 25);
  assert.equal(resumo.primeiroAprovavelMs, 30);
  assert.deepEqual(resumo.fontes[0], {
    fonte: "cosmos",
    requisicoes: 1,
    duracaoRequisicoesMs: 25,
    bytesRecebidos: 512,
    candidatos: 2,
    validos: 1,
    rejeitados: 1,
    candidatosFinais: 1,
    contribuiuResultadoFinal: true,
    rejeicoes: { resolucao_baixa: 1 },
    timeouts: 0,
    cancelamentos: 0,
    erros: 0,
    primeiroRateLimitMs: null,
    requisicoesAposRateLimit: 0,
    validosAposRateLimit: 0,
    latenciaAposPrimeiroRateLimitMs: 0,
  });
  assert.equal(emitidos.length, 1);
  assert.equal(JSON.stringify(resumo).includes("token"), false);
  assert.equal(JSON.stringify(resumo).includes("descricao"), false);
});

test("observabilidade mede trabalho e candidatos válidos após rate limit", () => {
  let agora = 0;
  const medidor = criarMedidorBuscaImagem({
    buscaId: "rate-limit",
    etapa: "varejistas",
    habilitado: true,
    agora: () => agora,
    emitir: () => undefined,
  });
  const primeira = medidor.observarDownload("https://zaffari.example/busca", "zaffari");
  agora = 100;
  primeira({ estado: "sucesso", duracaoMs: 100, bytesRecebidos: 17, statusHttp: 429 });
  agora = 110;
  const posterior = medidor.observarDownload("https://zaffari.example/imagem", "zaffari");
  agora = 160;
  posterior({ estado: "sucesso", duracaoMs: 50, bytesRecebidos: 512, statusHttp: 200 });
  medidor.registrarValido("zaffari", false);
  agora = 200;

  const fonte = medidor.finalizar()?.fontes[0];
  assert.equal(fonte?.primeiroRateLimitMs, 100);
  assert.equal(fonte?.requisicoesAposRateLimit, 1);
  assert.equal(fonte?.validosAposRateLimit, 1);
  assert.equal(fonte?.latenciaAposPrimeiroRateLimitMs, 100);
});

test("observabilidade desativada não emite nem coleta", () => {
  let emitiu = false;
  const medidor = criarMedidorBuscaImagem({
    buscaId: "inativa",
    etapa: "pipeline",
    habilitado: false,
    emitir: () => {
      emitiu = true;
    },
  });
  medidor.registrarCandidatos("cosmos", 1);
  assert.equal(medidor.finalizar(), null);
  assert.equal(emitiu, false);
});

test("tamanho do payload usa bytes UTF oito", () => {
  assert.equal(tamanhoJsonBytes("á"), 4);
});
