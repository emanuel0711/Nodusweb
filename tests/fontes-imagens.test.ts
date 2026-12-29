import assert from "node:assert/strict";
import test, { afterEach, before } from "node:test";
import { registerHooks } from "node:module";
import sharp from "sharp";

// Servidor TanStack e autenticação substituídos; fetch simulado por host.
const startMock = `
export function createServerFn() {
  let validar = valor => valor;
  const builder = {
    inputValidator(fn) { validar = fn; return builder; },
    middleware() { return builder; },
    handler(fn) { return async ({ data }) => fn({ data: validar(data) }); },
  };
  return builder;
}`;
// A rede é simulada em globalThis.fetch; a conexão real tem testes em seguranca-ssrf.test.ts.
const conexaoMock =
  "export const buscarComDnsConferido = (url, init) => globalThis.fetch(url, init);";
registerHooks({
  resolve(specifier, context, next) {
    const source =
      specifier === "@tanstack/react-start"
        ? startMock
        : specifier === "@tanstack/react-start/server"
          ? "export function getRequest() { return globalThis.__fontesRequest; }"
          : specifier === "@/integrations/supabase/auth-middleware"
            ? "export const requireSupabaseAuth = {};"
            : specifier === "./conexao-segura"
              ? conexaoMock
              : null;
    return source
      ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
      : next(specifier, context);
  },
});
Object.assign(globalThis, { __fontesRequest: new Request("https://teste.local") });

const fetchOriginal = globalThis.fetch;
let grande: Buffer;
let media: Buffer;
let pequena: Buffer;
before(async () => {
  const criar = (lado: number) =>
    sharp({ create: { width: lado, height: lado, channels: 3, background: "white" } })
      .png()
      .toBuffer();
  [grande, media, pequena] = await Promise.all([criar(600), criar(200), criar(100)]);
});
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

const hosts: string[] = [];
function simular(rotas: (url: string) => Response | Promise<Response>) {
  hosts.length = 0;
  globalThis.fetch = async (entrada) => {
    const url = String(entrada);
    hosts.push(new URL(url).hostname);
    return rotas(url);
  };
}
const png = (buffer: Buffer) =>
  new Response(buffer, { status: 200, headers: { "content-type": "image/png" } });

const { buscarCandidatosImagem } = await import("../src/modules/imagens/busca-imagens.functions");
const { buscarCandidatosWeb } = await import("../src/modules/imagens/busca-web-imagens.functions");
const { analisarImagem } = await import("../src/modules/imagens/analise-imagem");

const REMOVIDOS = /google|upcitemdb|eanpictures|carrefour/;

test("etapa base consulta só a Cosmos pelo EAN", async () => {
  simular((url) => (url.includes("cdn-cosmos") ? png(grande) : new Response("", { status: 404 })));
  const resultado = await buscarCandidatosImagem({
    data: { ean: "7897395031626", descricao: "ENERGETICO TNT 473ML ORIGINAL LT" },
  });
  assert.deepEqual([...new Set(hosts)], ["cdn-cosmos.bluesoft.com.br"]);
  assert.equal(resultado.candidatos[0]?.source, "cosmos");
  assert.equal(resultado.candidatos[0]?.eanExato, true);
  assert.equal(resultado.estrategia, "ean");
  assert.equal(resultado.falhaTransitoria, false);
});

test("etapa base sem EAN público não faz nenhuma requisição (texto fica para as etapas seguintes)", async () => {
  simular(() => new Response("", { status: 404 }));
  const resultado = await buscarCandidatosImagem({
    data: { ean: "", descricao: "ALCATRA BOVINA KG", categoria: "ACOUGUE" },
  });
  assert.equal(hosts.length, 0);
  assert.equal(resultado.candidatos.length, 0);
  assert.equal(resultado.estrategia, "texto");
  assert.equal(resultado.tipoProduto, "variavel");
});

test("etapa base: Cosmos com 429 persistente vira falha transitória", async () => {
  simular(() => new Response("", { status: 429, headers: { "retry-after": "0" } }));
  const resultado = await buscarCandidatosImagem({
    data: { ean: "7897395031626", descricao: "ENERGETICO TNT 473ML ORIGINAL LT" },
  });
  assert.equal(resultado.candidatos.length, 0);
  assert.equal(resultado.falhaTransitoria, true);
  assert.equal(hosts.length, 2);
});

test("varejistas: só o Zaffari é consultado", async () => {
  simular((url) => {
    if (url.includes("/api/catalog_system/")) {
      return Response.json([
        {
          productName: "Energético TNT Original 473ml",
          items: [
            { images: [{ imageUrl: "https://zaffari.vteximg.com.br/arquivos/ids/1/tnt.jpg" }] },
          ],
        },
      ]);
    }
    if (url.includes("vteximg")) return png(grande);
    return new Response("", { status: 404 });
  });
  const resultado = await buscarCandidatosWeb({
    data: { descricao: "ENERGETICO TNT 473ML ORIGINAL LT" },
  });
  assert.ok(
    hosts.every((host) => !REMOVIDOS.test(host)),
    hosts.join(","),
  );
  assert.ok(hosts.includes("www.zaffari.com.br"));
  assert.equal(resultado.candidatos[0]?.source, "zaffari");
  assert.equal(resultado.falhaTransitoria, false);
});

test("varejistas: 503 persistente no catálogo vira falha transitória", async () => {
  simular(() => new Response("", { status: 503, headers: { "retry-after": "0" } }));
  const resultado = await buscarCandidatosWeb({
    data: { descricao: "ENERGETICO TNT 473ML", consultas: ["energetico tnt", "energetico"] },
  });
  assert.equal(resultado.candidatos.length, 0);
  assert.equal(resultado.falhaTransitoria, true);
  assert.deepEqual(resultado.limite, { esperaMs: 0 });
  // Uma repetição e para: nem a outra forma nem a consulta curta insistem.
  assert.equal(hosts.length, 2);
});

test("análise única: 160 px ou mais vira candidato, menor é recusado, 404 não é transitório", async () => {
  simular((url) =>
    url.endsWith("media.png")
      ? png(media)
      : url.endsWith("pequena.png")
        ? png(pequena)
        : new Response("", { status: 404 }),
  );
  const opcoes = { timeoutMs: 1000, maxBytes: 1024 * 1024 };
  const boa = await analisarImagem("https://img.test/media.png", opcoes);
  assert.equal(boa.analise?.width, 200);
  assert.equal(boa.analise?.backgroundScore, 1);
  const baixa = await analisarImagem("https://img.test/pequena.png", opcoes);
  assert.equal(baixa.motivo, "resolucao_baixa");
  const ausente = await analisarImagem("https://img.test/nada.png", opcoes);
  assert.equal(ausente.motivo, "http_404");
  assert.equal(ausente.transitoria, false);
});

test("análise única recusa SVG mesmo com extensão de imagem", async () => {
  simular(
    () =>
      new Response('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"/>', {
        status: 200,
        headers: { "content-type": "image/svg+xml" },
      }),
  );
  const resultado = await analisarImagem("https://img.test/falsa.jpg", {
    timeoutMs: 1000,
    maxBytes: 1024 * 1024,
  });
  assert.equal(resultado.motivo, "formato_nao_permitido");
});

test("varejistas: consulta curta (tipo + marca) só roda quando a completa não acha nada", async () => {
  const consultas: string[] = [];
  simular((url) => {
    if (url.includes("/api/catalog_system/")) {
      const termo = decodeURIComponent(url.split(/search[/?](?:ft=)?/)[1] ?? "");
      consultas.push(termo);
      if (termo !== "shampoo pretos seda") return Response.json([]);
      return Response.json([
        {
          productName: "Shampoo Seda Pretos Luminosos 325ml",
          items: [
            { images: [{ imageUrl: "https://zaffari.vteximg.com.br/arquivos/ids/2/s.jpg" }] },
          ],
        },
      ]);
    }
    if (url.includes("vteximg")) return png(grande);
    return new Response("", { status: 404 });
  });
  const resultado = await buscarCandidatosWeb({
    data: {
      descricao: "SH SEDA 325ML PRETOS LUMINOSOS",
      consultas: ["shampoo seda pretos luminosos", "shampoo pretos seda"],
    },
  });
  assert.deepEqual(
    [...new Set(consultas)],
    ["shampoo seda pretos luminosos", "shampoo pretos seda"],
  );
  assert.equal(resultado.candidatos[0]?.titulo, "Shampoo Seda Pretos Luminosos 325ml");
});

test("varejistas: uma forma vazia não esconde a falha temporária da outra", async () => {
  for (const vazia of ["?ft=", "/search/"]) {
    simular((url) => (url.includes(vazia) ? Response.json([]) : new Response("", { status: 500 })));
    const resultado = await buscarCandidatosWeb({ data: { descricao: "ENERGETICO TNT 473ML" } });
    assert.equal(resultado.falhaTransitoria, true, vazia);
    assert.equal(resultado.limite, null);
  }
});

test("varejistas: vazio seguido de limite é temporário, pois a consulta curta não rodou", async () => {
  simular((url) =>
    url.includes("?ft=")
      ? new Response("", { status: 429, headers: { "retry-after": "30" } })
      : Response.json([]),
  );
  const resultado = await buscarCandidatosWeb({
    data: { descricao: "ENERGETICO TNT 473ML", consultas: ["energetico tnt", "energetico"] },
  });
  assert.equal(resultado.falhaTransitoria, true);
  assert.deepEqual(resultado.limite, { esperaMs: 30_000 });
  assert.equal(hosts.length, 2);
});

test("varejistas: sem resposta das duas formas, não gasta a consulta curta", async () => {
  simular(() => new Response("", { status: 403 }));
  const resultado = await buscarCandidatosWeb({
    data: { descricao: "ENERGETICO TNT 473ML", consultas: ["energetico tnt", "energetico"] },
  });
  assert.equal(resultado.falhaTransitoria, true);
  assert.equal(hosts.length, 2);
});

test("varejistas: página no lugar da lista não vira sem resultado", async () => {
  simular(() => new Response("<html>verificação</html>"));
  const resultado = await buscarCandidatosWeb({ data: { descricao: "ENERGETICO TNT 473ML" } });
  assert.equal(resultado.falhaTransitoria, true);
});

test("varejistas: limite nas imagens interrompe os outros downloads", async () => {
  simular((url) => {
    if (url.includes("/api/catalog_system/"))
      return Response.json([
        {
          productName: "Energético TNT Original 473ml",
          items: [
            {
              images: Array.from({ length: 12 }, (_, i) => ({
                imageUrl: `https://zaffari.vteximg.com.br/arquivos/ids/${i}/tnt.jpg`,
              })),
            },
          ],
        },
      ]);
    return new Response("", { status: 429, headers: { "retry-after": "20" } });
  });
  const resultado = await buscarCandidatosWeb({ data: { descricao: "ENERGETICO TNT 473ML" } });
  assert.deepEqual(resultado.limite, { esperaMs: 20_000 });
  assert.equal(resultado.falhaTransitoria, true);
  const imagens = hosts.filter((host) => host.includes("vteximg")).length;
  assert.ok(imagens <= 3, `${imagens} downloads`);
});

test("análise única: erro de rede e 403 são temporários", async () => {
  const opcoes = { timeoutMs: 1000, maxBytes: 1024 };
  simular(() => {
    throw new TypeError("rede");
  });
  assert.equal((await analisarImagem("https://img.test/a.png", opcoes)).transitoria, true);
  simular(() => new Response("", { status: 403 }));
  assert.equal((await analisarImagem("https://img.test/a.png", opcoes)).transitoria, true);
});
