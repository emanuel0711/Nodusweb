import assert from "node:assert/strict";
import test from "node:test";
import { createServer, type RequestListener } from "node:http";
import { baixarRespostaLimitada } from "../src/modules/imagens/download-limitado";

async function servidor(handler: RequestListener, executar: (url: string) => Promise<void>) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await executar(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("download mantém status, conteúdo e cabeçalhos de resposta válida", async () => {
  await servidor(
    (_, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"imagem":"ok"}');
    },
    async (url) => {
      const response = await baixarRespostaLimitada(url, 2000, 1024);
      assert.equal(response?.status, 200);
      assert.equal(response?.headers.get("content-type"), "application/json");
      assert.deepEqual(await response?.json(), { imagem: "ok" });
    },
  );
});

test("timeout HTTP também interrompe corpo parado após cabeçalhos", async () => {
  await servidor(
    (_, res) => {
      res.writeHead(200);
      res.flushHeaders();
      res.write("inicio");
    },
    async (url) => {
      const inicio = performance.now();
      assert.equal(await baixarRespostaLimitada(url, 100, 1024), null);
      assert.ok(performance.now() - inicio < 2000);
    },
  );
});

test("limite interrompe corpo chunked sem Content-Length", async () => {
  await servidor(
    (_, res) => {
      res.writeHead(200);
      res.write("123456789");
    },
    async (url) => {
      assert.equal(await baixarRespostaLimitada(url, 2000, 8), null);
    },
  );
});

test("limite recusa Content-Length excessivo sem aguardar corpo", async () => {
  await servidor(
    (_, res) => {
      res.writeHead(200, { "content-length": "9999" });
      res.flushHeaders();
    },
    async (url) => {
      assert.equal(await baixarRespostaLimitada(url, 2000, 8), null);
    },
  );
});

test("cancelamento do chamador permanece respeitado", async () => {
  const controller = new AbortController();
  controller.abort();
  assert.equal(
    await baixarRespostaLimitada("http://127.0.0.1:1", 2000, 1024, { signal: controller.signal }),
    null,
  );
});

test("observador recebe sucesso e tamanho sem alterar a resposta", async () => {
  await servidor(
    (_, res) => res.end("imagem"),
    async (url) => {
      const observados: Array<{ estado: string; bytesRecebidos: number }> = [];
      const response = await baixarRespostaLimitada(url, 2000, 1024, undefined, (resultado) =>
        observados.push(resultado),
      );
      assert.equal(await response?.text(), "imagem");
      assert.equal(observados.length, 1);
      assert.equal(observados[0]?.estado, "sucesso");
      assert.equal(observados[0]?.bytesRecebidos, 6);
    },
  );
});
