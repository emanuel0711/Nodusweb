/**
 * Testes de segurança: SSRF nas buscas de imagem.
 *
 * As server functions baixam URLs vindas de páginas de terceiros. Estes testes
 * garantem que endereços internos (loopback, rede privada, metadados de nuvem)
 * e redirecionamentos para eles são recusados antes de qualquer requisição.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createServer, type RequestListener } from "node:http";
import { urlExternaPermitida } from "../src/shared/url-externa";
import {
  baixarRespostaLimitada,
  type ResultadoDownloadLimitado,
} from "../src/modules/imagens/download-limitado";

test("SSRF: aceita URLs públicas http/https, inclusive com porta", () => {
  for (const url of [
    "https://cdn-cosmos.bluesoft.com.br/products/7894900011517",
    "https://www.eanpictures.com.br:9000/api/gtin/7894900011517",
    "http://exemplo.com.br/imagem.png?x=1",
    "https://8.8.8.8/a.png",
    "https://[2606:4700:4700::1111]/a.png",
    "https://172.32.0.1/fora-da-faixa-privada.png",
  ]) {
    assert.equal(urlExternaPermitida(url), true, url);
  }
});

test("SSRF: recusa loopback, rede privada e metadados de nuvem", () => {
  for (const url of [
    "http://127.0.0.1/",
    "http://127.1.2.3:8080/",
    "http://localhost:3000/",
    "http://app.localhost/",
    "http://0.0.0.0/",
    "http://10.0.0.5/",
    "http://172.16.0.1/",
    "http://172.31.255.255/",
    "http://192.168.1.1/",
    "http://100.64.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://metadata/",
    "http://impressora.local/",
    "http://224.0.0.1/",
    "http://255.255.255.255/",
  ]) {
    assert.equal(urlExternaPermitida(url), false, url);
  }
});

test("SSRF: recusa formas alternativas de IPv4 e IPv6 interno", () => {
  for (const url of [
    "http://2130706433/", // 127.0.0.1 em decimal
    "http://0x7f000001/", // hexadecimal
    "http://0177.0.0.1/", // octal
    "http://127.1/", // forma curta
    "http://[::1]/",
    "http://[::]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:a9fe:a9fe]/", // 169.254.169.254 mapeado
    "http://[fd00::1]/",
    "http://[fe80::1]/",
    "http://[ff02::1]/",
    "http://[64:ff9b::a9fe:a9fe]/", // NAT64 para metadados
    "http://localhost./",
  ]) {
    assert.equal(urlExternaPermitida(url), false, url);
  }
});

test("SSRF: recusa esquemas não HTTP, credenciais embutidas e lixo", () => {
  for (const url of [
    "file:///etc/passwd",
    "ftp://exemplo.com/a.png",
    "gopher://exemplo.com/",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "https://usuario:senha@exemplo.com/a.png",
    "https://@exemplo.com@127.0.0.1/",
    "não é url",
    "",
  ]) {
    assert.equal(urlExternaPermitida(url), false, url);
  }
});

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

test("SSRF: download com validação não toca a rede quando a URL inicial é interna", async () => {
  let chamadas = 0;
  await servidor(
    (_, res) => {
      chamadas++;
      res.end("segredo");
    },
    async (url) => {
      let observado: ResultadoDownloadLimitado | undefined;
      const resposta = await baixarRespostaLimitada(
        url,
        2000,
        1024,
        undefined,
        (r) => (observado = r),
        { validarUrl: urlExternaPermitida },
      );
      assert.equal(resposta, null);
      assert.equal(observado?.estado, "bloqueado");
      assert.equal(chamadas, 0);
    },
  );
});

test("SSRF: redirecionamento para destino recusado é interrompido antes de segui-lo", async () => {
  const visitados: string[] = [];
  await servidor(
    (req, res) => {
      visitados.push(req.url ?? "");
      if (req.url === "/publico") {
        res.writeHead(302, { location: "/interno" });
        res.end();
        return;
      }
      res.end("segredo interno");
    },
    async (url) => {
      // Simula: a URL inicial é "pública"; o destino do redirecionamento não.
      const validar = (alvo: string) => !alvo.endsWith("/interno");
      let observado: ResultadoDownloadLimitado | undefined;
      const resposta = await baixarRespostaLimitada(
        `${url}/publico`,
        2000,
        1024,
        undefined,
        (r) => (observado = r),
        { validarUrl: validar },
      );
      assert.equal(resposta, null);
      assert.equal(observado?.estado, "bloqueado");
      assert.deepEqual(visitados, ["/publico"]);
    },
  );
});

test("SSRF: redirecionamento permitido continua funcionando e é revalidado", async () => {
  const validados: string[] = [];
  await servidor(
    (req, res) => {
      if (req.url === "/a") {
        res.writeHead(301, { location: "/b" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
    },
    async (url) => {
      const resposta = await baixarRespostaLimitada(`${url}/a`, 2000, 1024, undefined, undefined, {
        validarUrl: (alvo) => {
          validados.push(new URL(alvo).pathname);
          return true;
        },
      });
      assert.equal(resposta?.status, 200);
      assert.equal(await resposta?.text(), "ok");
      assert.deepEqual(validados, ["/a", "/b"]);
    },
  );
});

test("SSRF: laço de redirecionamentos é cortado no limite configurado", async () => {
  let chamadas = 0;
  await servidor(
    (_, res) => {
      chamadas++;
      res.writeHead(302, { location: "/de-novo" });
      res.end();
    },
    async (url) => {
      const resposta = await baixarRespostaLimitada(`${url}/x`, 2000, 1024, undefined, undefined, {
        validarUrl: () => true,
        maxRedirecionamentos: 3,
      });
      assert.equal(resposta, null);
      assert.equal(chamadas, 4);
    },
  );
});
