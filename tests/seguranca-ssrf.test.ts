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
import { brotliCompressSync, gzipSync } from "node:zlib";
import { enderecoIpPublico, urlExternaPermitida } from "../src/shared/url-externa";
import {
  criarBuscaSegura,
  criarLookupPublico,
  type ResolverNome,
} from "../src/modules/imagens/conexao-segura";
import {
  baixarRespostaLimitada,
  DestinoRecusadoError,
  type ResultadoDownloadLimitado,
} from "../src/modules/imagens/download-limitado";

test("SSRF: aceita URLs públicas http/https nas portas 80 e 443", () => {
  for (const url of [
    "https://cdn-cosmos.bluesoft.com.br/products/7894900011517",
    "https://exemplo.com.br:443/a.png",
    "http://exemplo.com.br:80/a.png",
    "http://exemplo.com.br:443/a.png",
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
    "http://127.1.2.3/",
    "http://localhost/",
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
    "http://[64:ff9b::7f00:1]/", // NAT64 para 127.0.0.1
    "http://[::ffff:7f00:1]/", // 127.0.0.1 mapeado, em hexadecimal
    "http://[0:0:0:0:0:ffff:127.0.0.1]/",
    "http://[::ffff:0:7f00:1]/", // 127.0.0.1 traduzido (SIIT)
    "http://[::ffff:0:808:808]/", // a faixa traduzida inteira é recusada
    "http://[2002:7f00:1::]/", // 6to4 de 127.0.0.1
    "http://[2002:808:808::1]/", // a faixa 6to4 inteira é recusada
    "http://[fec0::1]/", // site-local
    "http://[feff::1]/", // fim de fec0::/10
    "http://localhost./",
  ]) {
    assert.equal(urlExternaPermitida(url), false, url);
  }
});

test("SSRF: recusa portas fora de 80 e 443", () => {
  for (const url of [
    "https://www.eanpictures.com.br:9000/api/gtin/7894900011517",
    "http://exemplo.com.br:8080/",
    "http://exemplo.com.br:22/",
    "https://exemplo.com.br:8443/",
    "https://8.8.8.8:6379/",
    "http://[2606:4700:4700::1111]:5432/",
    "http://exemplo.com.br:0/",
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

/** DNS simulado: cada nome devolve os endereços da lista; registra as consultas. */
function dnsSimulado(nomes: Record<string, string[]>) {
  const consultas: string[] = [];
  const resolver: ResolverNome = (nome, _opcoes, retorno) => {
    consultas.push(nome);
    const enderecos = nomes[nome] ?? [];
    retorno(
      null,
      enderecos.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
    );
  };
  return { resolver, consultas };
}

test("SSRF: nome público que resolve para IP interno é bloqueado na conexão", async () => {
  const nomes = {
    "127.0.0.1.nip.io": ["127.0.0.1"],
    "169.254.169.254.nip.io": ["169.254.169.254"],
    "localtest.me": ["::1", "127.0.0.1"],
    "mapeado.exemplo.com": ["::ffff:127.0.0.1"],
    "misto.exemplo.com": ["8.8.8.8", "10.0.0.5"], // basta um interno
    "zona.exemplo.com": ["fe80::1%eth0"],
    "vazio.exemplo.com": [],
  };
  const { resolver, consultas } = dnsSimulado(nomes);
  for (const nome of Object.keys(nomes)) {
    // A URL sozinha parece pública: só o DNS revela o destino.
    assert.equal(urlExternaPermitida(`http://${nome}/a.png`), true, nome);
    let observado: ResultadoDownloadLimitado | undefined;
    const resposta = await baixarRespostaLimitada(
      `http://${nome}/a.png`,
      2000,
      1024,
      undefined,
      (r) => (observado = r),
      { validarUrl: urlExternaPermitida, buscar: criarBuscaSegura(resolver) },
    );
    assert.equal(resposta, null, nome);
    assert.equal(observado?.estado, "bloqueado", nome);
  }
  assert.deepEqual(consultas, Object.keys(nomes));
});

test("SSRF: DNS rebinding não passa, porque o DNS é conferido em cada conexão", async () => {
  // Público na primeira consulta, interno na segunda.
  const respostas = ["8.8.8.8", "127.0.0.1"];
  const lookup = criarLookupPublico((_nome, _opcoes, retorno) =>
    retorno(null, [{ address: respostas.shift()!, family: 4 }]),
  );
  const consultar = () =>
    new Promise((resolve, reject) =>
      lookup("troca.exemplo.com", { all: false }, (erro, endereco) =>
        erro ? reject(erro) : resolve(endereco),
      ),
    );
  // O socket conecta no endereço devolvido aqui, sem consultar o DNS de novo.
  assert.equal(await consultar(), "8.8.8.8");
  await assert.rejects(consultar, DestinoRecusadoError);
});

test("SSRF: lookup entrega endereços públicos nos dois formatos do Node e repassa erro de DNS", () => {
  const { resolver } = dnsSimulado({ "exemplo.com": ["2606:4700:4700::1111", "8.8.8.8"] });
  const recebidos: unknown[] = [];
  const lookup = criarLookupPublico(resolver);
  lookup("exemplo.com", { all: true }, (...dados) => recebidos.push(dados));
  lookup("exemplo.com", { all: false }, (...dados) => recebidos.push(dados));
  assert.deepEqual(recebidos, [
    [
      null,
      [
        { address: "2606:4700:4700::1111", family: 6 },
        { address: "8.8.8.8", family: 4 },
      ],
    ],
    [null, "2606:4700:4700::1111", 6],
  ]);

  const falha = Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
  let erroRecebido: unknown;
  criarLookupPublico((_nome, _opcoes, retorno) => retorno(falha, []))(
    "nao-existe.com",
    { all: true },
    (erro) => (erroRecebido = erro),
  );
  assert.equal(erroRecebido, falha);
});

test("SSRF: redirecionamento para nome que resolve para IP interno é bloqueado", async () => {
  const { resolver, consultas } = dnsSimulado({ "localtest.me": ["127.0.0.1"] });
  await servidor(
    (_, res) => {
      res.writeHead(302, { location: "http://localtest.me/segredo" });
      res.end();
    },
    async (url) => {
      let observado: ResultadoDownloadLimitado | undefined;
      const resposta = await baixarRespostaLimitada(
        url,
        2000,
        1024,
        undefined,
        (r) => (observado = r),
        // Só o servidor de teste é liberado além das URLs públicas.
        {
          validarUrl: (alvo) => alvo.startsWith(url) || urlExternaPermitida(alvo),
          buscar: criarBuscaSegura(resolver),
        },
      );
      assert.equal(resposta, null);
      assert.equal(observado?.estado, "bloqueado");
      assert.deepEqual(consultas, ["localtest.me"]);
    },
  );
});

test("SSRF: enderecoIpPublico recusa o que não é IP", () => {
  for (const valor of ["", "exemplo.com", "fe80::1%eth0", "1.2.3", "::ffff:999.1.1.1"]) {
    assert.equal(enderecoIpPublico(valor), false, valor);
  }
  assert.equal(enderecoIpPublico("8.8.8.8"), true);
  assert.equal(enderecoIpPublico("2606:4700:4700::1111"), true);
});

// O IP literal do servidor local não passa pelo DNS; aqui vale o comportamento HTTP.
const buscaLocal = criarBuscaSegura();
const baixarLocal = (
  url: string,
  maxBytes = 1024,
  observar?: (resultado: ResultadoDownloadLimitado) => void,
  init?: RequestInit,
  timeoutMs = 2000,
) =>
  baixarRespostaLimitada(url, timeoutMs, maxBytes, init, observar, {
    validarUrl: () => true,
    buscar: buscaLocal,
  });

test("conexão segura: envia os cabeçalhos informados e completa os padrões do fetch", async () => {
  await servidor(
    (req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(req.headers));
    },
    async (url) => {
      const comum = await (
        await baixarLocal(url, 1024, undefined, { headers: { "User-Agent": "NodusImageBot" } })
      )?.json();
      assert.equal(comum["user-agent"], "NodusImageBot");
      assert.equal(comum["accept-encoding"], "gzip, br");
      assert.equal(comum.host, new URL(url).host);
      const comRange = await (
        await baixarLocal(url, 1024, undefined, { headers: { Range: "resources=0-9" } })
      )?.json();
      assert.equal(comRange.range, "resources=0-9");
      assert.equal(comRange["accept-encoding"], "identity");
    },
  );
});

test("conexão segura: descomprime gzip e br e aplica o limite ao conteúdo descomprimido", async () => {
  const texto = "a".repeat(50_000);
  await servidor(
    (req, res) => {
      const br = req.url === "/br";
      res.setHeader("content-encoding", br ? "br" : "gzip");
      res.end(br ? brotliCompressSync(texto) : gzipSync(texto));
    },
    async (url) => {
      for (const caminho of ["/br", "/gzip"]) {
        assert.equal(await (await baixarLocal(url + caminho, 60_000))?.text(), texto);
        let observado: ResultadoDownloadLimitado | undefined;
        assert.equal(await baixarLocal(url + caminho, 10_000, (r) => (observado = r)), null);
        assert.equal(observado?.estado, "limite");
      }
    },
  );
});

test("conexão segura: compressão desconhecida ou corrompida vira erro, não conteúdo", async () => {
  await servidor(
    (req, res) => {
      res.setHeader("content-encoding", req.url === "/zstd" ? "zstd" : "gzip");
      res.end("isto não é um arquivo comprimido");
    },
    async (url) => {
      for (const caminho of ["/zstd", "/gzip"]) {
        let observado: ResultadoDownloadLimitado | undefined;
        assert.equal(await baixarLocal(url + caminho, 1024, (r) => (observado = r)), null);
        assert.equal(observado?.estado, "erro", caminho);
      }
    },
  );
});

test("conexão segura: aceita resposta sem corpo e respeita o tempo limite no meio do corpo", async () => {
  await servidor(
    (req, res) => {
      if (req.url === "/204") {
        res.writeHead(204);
        res.end();
        return;
      }
      res.write("começo"); // nunca termina
    },
    async (url) => {
      const vazia = await baixarLocal(`${url}/204`);
      assert.equal(vazia?.status, 204);
      assert.equal(vazia?.body, null);
      let observado: ResultadoDownloadLimitado | undefined;
      const lenta = await baixarLocal(`${url}/lenta`, 1024, (r) => (observado = r), undefined, 100);
      assert.equal(lenta, null);
      assert.equal(observado?.estado, "timeout");
    },
  );
});
