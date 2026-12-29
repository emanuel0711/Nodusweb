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
  lerRetryAfter,
  MAX_POR_HOST,
  ocupacaoHost,
  requisitarExterno,
  statusDeLimite,
  statusTemporario,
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

test("limite é só 429/503; temporários incluem 403, 408 e 5xx, nunca 404", () => {
  for (const status of [429, 503]) assert.ok(statusDeLimite(status));
  for (const status of [200, 403, 404, 500, null]) assert.equal(statusDeLimite(status), false);
  for (const status of [403, 408, 429, 500, 502, 503, 504]) assert.ok(statusTemporario(status));
  for (const status of [200, 206, 400, 404, 410]) assert.equal(statusTemporario(status), false);
});

test("Retry-After aceita segundos e data HTTP", () => {
  const agora = Date.parse("Tue, 29 Dec 2026 20:00:00 GMT");
  assert.equal(lerRetryAfter("120", agora), 120_000);
  assert.equal(lerRetryAfter("Tue, 29 Dec 2026 20:00:30 GMT", agora), 30_000);
  assert.equal(lerRetryAfter("Tue, 29 Dec 2026 19:00:00 GMT", agora), 0);
  assert.equal(lerRetryAfter("qualquer", agora), null);
  assert.equal(lerRetryAfter("-1", agora), null);
  assert.equal(lerRetryAfter("1.5", agora), null);
  assert.equal(lerRetryAfter(null, agora), null);
});

test("sem Retry-After a espera cresce com teto; com ele vale o prazo do site", () => {
  assert.equal(esperaAntesDaTentativa(1, 100, null), 100);
  assert.equal(esperaAntesDaTentativa(2, 100, null), 200);
  assert.equal(esperaAntesDaTentativa(10, 1000, null), 4000);
  assert.equal(esperaAntesDaTentativa(1, 100, 2000), 2000);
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

test("503 persistente: repete uma vez e informa o limite", async () => {
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return new Response("", { status: 503 });
  };
  const { resposta, transitoria, limite } = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
    esperaBaseMs: 1,
  });
  assert.equal(chamadas, 2);
  assert.deepEqual(limite, { esperaMs: null });
  assert.equal(resposta?.status, 503);
  assert.equal(transitoria, true);
});

test("Retry-After longo: não repete antes do prazo e devolve a espera", async () => {
  let chamadas = 0;
  globalThis.fetch = async () => {
    chamadas += 1;
    return new Response("", { status: 429, headers: { "retry-after": "30" } });
  };
  const { transitoria, limite } = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
  });
  assert.equal(chamadas, 1);
  assert.equal(transitoria, true);
  assert.deepEqual(limite, { esperaMs: 30_000 });
});

test("403, 5xx e tempo esgotado são temporários, sem repetir nem virar limite", async () => {
  for (const status of [403, 500, 502, 504]) {
    let chamadas = 0;
    globalThis.fetch = async () => {
      chamadas += 1;
      return new Response("", { status });
    };
    const { transitoria, limite } = await requisitarExterno("https://loja.test/api", {
      timeoutMs: 1000,
      maxBytes: 1000,
    });
    assert.deepEqual([chamadas, transitoria, limite], [1, true, null], String(status));
  }
  globalThis.fetch = (_url, init) =>
    new Promise((_, recusar) => {
      init!.signal!.addEventListener("abort", () => recusar(init!.signal!.reason));
    });
  const lenta = await requisitarExterno("https://loja.test/api", { timeoutMs: 5, maxBytes: 1000 });
  assert.deepEqual([lenta.resposta, lenta.transitoria], [null, true]);
});

test("arquivo grande demais não é temporário", async () => {
  globalThis.fetch = async () => new Response("grande demais");
  const { resposta, transitoria } = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 3,
  });
  assert.deepEqual([resposta, transitoria], [null, false]);
});

test("cancelamento não é temporário", async () => {
  const controller = new AbortController();
  globalThis.fetch = async () => {
    controller.abort();
    throw new DOMException("cancelado", "AbortError");
  };
  const { transitoria } = await requisitarExterno("https://loja.test/api", {
    timeoutMs: 1000,
    maxBytes: 1000,
    init: { signal: controller.signal },
  });
  assert.equal(transitoria, false);
});

test("404 e erro de rede não são repetidos; só o erro de rede é temporário", async () => {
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
  assert.equal(rede.transitoria, true);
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
  const { resposta, transitoria } = await requisitarExterno("http://127.0.0.1/imagem.jpg", {
    timeoutMs: 1000,
    maxBytes: 1000,
  });
  assert.equal(resposta, null);
  assert.equal(chamadas, 0);
  assert.equal(transitoria, false);
});
