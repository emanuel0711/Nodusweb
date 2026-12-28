import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { afterEach } from "node:test";

// A rede é simulada em globalThis.fetch; a conexão real tem testes em seguranca-ssrf.test.ts.
const conexaoMock =
  "export const buscarComDnsConferido = (url, init) => globalThis.fetch(url, init);";
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "./conexao-segura"
      ? { url: `data:text/javascript,${encodeURIComponent(conexaoMock)}`, shortCircuit: true }
      : next(specifier, context),
});

const {
  comLimitePorHost,
  esperaAntesDaTentativa,
  MAX_POR_HOST,
  ocupacaoHost,
  requisitarExterno,
  statusTransitorio,
} = await import("../src/modules/imagens/requisicao-externa");

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

function adiar() {
  let liberar!: () => void;
  const promessa = new Promise<void>((resolver) => (liberar = resolver));
  return { promessa, liberar };
}

test("limite por host: no máximo MAX_POR_HOST tarefas simultâneas no mesmo site", async () => {
  let ativas = 0;
  let pico = 0;
  const travas = Array.from({ length: 5 }, adiar);
  const tarefas = travas.map((trava) =>
    comLimitePorHost("https://loja.test/a.jpg", async () => {
      ativas += 1;
      pico = Math.max(pico, ativas);
      await trava.promessa;
      ativas -= 1;
    }),
  );
  await new Promise((resolver) => setTimeout(resolver, 5));
  assert.equal(ativas, MAX_POR_HOST);
  assert.equal(ocupacaoHost("https://loja.test/b.jpg"), MAX_POR_HOST);
  for (const trava of travas) {
    trava.liberar();
    await new Promise((resolver) => setTimeout(resolver, 1));
  }
  await Promise.all(tarefas);
  assert.equal(pico, MAX_POR_HOST);
  assert.equal(ocupacaoHost("https://loja.test/"), 0);
});

test("limite por host não bloqueia outro site", async () => {
  const trava = adiar();
  const ocupadas = [1, 2].map(() => comLimitePorHost("https://lento.test/x", () => trava.promessa));
  let outroRodou = false;
  await comLimitePorHost("https://rapido.test/x", async () => {
    outroRodou = true;
  });
  assert.ok(outroRodou);
  trava.liberar();
  await Promise.all(ocupadas);
});

test("limite por host libera a vaga mesmo quando a tarefa falha", async () => {
  await assert.rejects(
    comLimitePorHost("https://falha.test/x", async () => {
      throw new Error("falhou");
    }),
  );
  assert.equal(ocupacaoHost("https://falha.test/x"), 0);
});

test("só 429 e 503 são transitórios", () => {
  assert.ok(statusTransitorio(429));
  assert.ok(statusTransitorio(503));
  for (const status of [200, 404, 500, 502, null]) assert.equal(statusTransitorio(status), false);
});

test("espera cresce a cada tentativa, respeita Retry-After e tem teto", () => {
  assert.equal(esperaAntesDaTentativa(1, 100, null), 100);
  assert.equal(esperaAntesDaTentativa(2, 100, null), 200);
  assert.equal(esperaAntesDaTentativa(3, 100, null), 400);
  assert.equal(esperaAntesDaTentativa(1, 100, "2"), 2000);
  assert.equal(esperaAntesDaTentativa(1, 100, "120"), 4000);
  assert.equal(esperaAntesDaTentativa(10, 1000, null), 4000);
  assert.equal(esperaAntesDaTentativa(1, 100, "data"), 100);
});

test("429 seguido de sucesso: repete e devolve a resposta boa", async () => {
  const status = [429, 200];
  let chamadas = 0;
  globalThis.fetch = async () => new Response("ok", { status: status[chamadas++]! });
  const { resposta, transitoria } = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
    esperaBaseMs: 1,
  });
  assert.equal(chamadas, 2);
  assert.equal(resposta?.status, 200);
  assert.equal(transitoria, false);
});

test("503 persistente: esgota as tentativas e marca como transitória", async () => {
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return new Response("", { status: 503 });
  };
  const { resposta, transitoria } = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
    esperaBaseMs: 1,
    tentativas: 3,
  });
  assert.equal(chamadas, 3);
  assert.equal(resposta?.status, 503);
  assert.equal(transitoria, true);
});

test("404 e erro de rede não são repetidos", async () => {
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return new Response("", { status: 404 });
  };
  const nao = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
    esperaBaseMs: 1,
  });
  assert.equal(chamadas, 1);
  assert.equal(nao.transitoria, false);

  chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    throw new TypeError("rede");
  };
  const rede = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
    esperaBaseMs: 1,
  });
  assert.equal(chamadas, 1);
  assert.equal(rede.resposta, null);
  assert.equal(rede.transitoria, false);
});

test("cancelamento interrompe as novas tentativas", async () => {
  const controller = new AbortController();
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    controller.abort();
    return new Response("", { status: 429 });
  };
  await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
    esperaBaseMs: 1000,
    init: { signal: controller.signal },
  });
  assert.equal(chamadas, 1);
});

test("destino interno continua bloqueado (SSRF)", async () => {
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return new Response("", { status: 200 });
  };
  const { resposta } = await requisitarExterno("http://127.0.0.1/imagem.jpg", {
    timeoutMs: 1000,
    maxBytes: 1000,
  });
  assert.equal(resposta, null);
  assert.equal(chamadas, 0);
});
