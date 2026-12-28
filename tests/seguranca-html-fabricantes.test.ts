import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import test, { afterEach } from "node:test";
import sharp from "sharp";

// Servidor TanStack e autenticação substituídos; fetch simulado por URL.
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
          ? "export function getRequest() { return globalThis.__fabricantesRequest; }"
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
Object.assign(globalThis, { __fabricantesRequest: new Request("https://teste.local") });

const { buscarCandidatosFabricante, extrairImagensHtml, extrairJsonLd } =
  await import("../src/modules/imagens/busca-fabricantes.functions");

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

const PAGINA = "https://www.lar.ind.br/produtos/";
const UM_MB = 1024 * 1024;
const LIMITE_MS = 2_000;
const imagens = (html: string) => extrairImagensHtml(html, PAGINA, "linguica toscana", "oficial");
const jsonLd = (html: string) => extrairJsonLd(html, PAGINA, "linguica toscana", "oficial");
const urls = (candidatos: { url: string }[]) => candidatos.map(({ url }) => url);
const encher = (trecho: string) => trecho.repeat(Math.floor(UM_MB / trecho.length));
const produto = (imagem: unknown) =>
  JSON.stringify({ "@type": "Product", name: "Linguiça Toscana", image: imagem });

const LD = '<script type="application/ld+json">';
const hostis: Record<string, string> = {
  "<img sem fechamento": encher("<img "),
  "<script sem fechamento": encher("<script"),
  "ld+json sem </script>": encher(LD),
  "script comum sem </script>": encher("<script>"),
  "<img gigante cheia de <script": `<img src="/a.jpg" ${encher("<script")}>`,
  "<img gigante cheia de <style": `<img src="/a.jpg" ${encher("<style")}>`,
  "<img gigante cheia de src": `<img ${encher("src ")}>`,
  "<img gigante com espaços após src": `<img src${encher(" ")}>`,
  "<img gigante com aspas sem par": `<img ${encher("src=")}">`,
  "<script gigante cheia de type": `<script ${encher('type="application/ld+json ')}>`,
  "muitas <img válidas sem relação": encher('<img src="/a.jpg">'),
  "ld+json com muitos itens": `${LD}[${Array(8)
    .fill(`[${Array(60_000).fill("0").join()}]`)
    .join()}]</script>`,
};
for (const [nome, html] of Object.entries(hostis)) {
  test(`HTML hostil de ~1 MB não trava a extração: ${nome}`, () => {
    const inicio = performance.now();
    imagens(html);
    jsonLd(html);
    const duracao = performance.now() - inicio;
    assert.ok(duracao < LIMITE_MS, `${Math.round(duracao)} ms`);
  });
}

test("imagens: atributos, maiúsculas, contexto e <image ignorada", () => {
  const html = `
    <image src="/ignorada.jpg" alt="Linguiça Toscana">
    <img src="/a.jpg" alt="Linguiça Toscana">
    <IMG DATA-SRC='/b.jpg?x=1&amp;y=2' TITLE='Linguiça Toscana'>
    <div>${"x".repeat(600)}</div>
    <img src="/outro.jpg" alt="Sabonete">
    <div>${"x".repeat(600)}</div>
    <img
      src="/c.jpg"><h3>Linguiça&nbsp;Toscana</h3>`;
  const candidatos = imagens(html);
  assert.deepEqual(urls(candidatos), [
    "https://www.lar.ind.br/a.jpg",
    "https://www.lar.ind.br/b.jpg?x=1&y=2",
    "https://www.lar.ind.br/c.jpg",
  ]);
  assert.equal(candidatos[0]?.titulo, "Linguiça Toscana");
  assert.match(candidatos[2]?.titulo ?? "", /Linguiça Toscana$/);
});

test("imagens: tag final truncada e caracteres que mudam de tamanho não perdem as válidas", () => {
  const html = `${"İ".repeat(500)}<img src="/a.jpg" alt="Linguiça Toscana"><img src="/b.jpg" alt="Lin`;
  assert.deepEqual(urls(imagens(html)), ["https://www.lar.ind.br/a.jpg"]);
});

test("imagens: para em 12 candidatos", () => {
  const html = Array.from({ length: 20 }, (_, i) => `<img src="/${i}.jpg" alt="Linguiça Toscana">`);
  assert.equal(imagens(html.join("")).length, 12);
});

test("JSON-LD: aspas simples, maiúsculas, aninhado e blocos inválidos", () => {
  const html = `İİİ
    <script>var x = "<script type='text/plain'>";</script>
    <script type="application/ld+json">{inválido</script>
    <script type="application/ld+json">${produto("/a.jpg")}</script>
    <SCRIPT id="x" TYPE='application/ld+json' defer>{"@graph":[[${produto(["/b.jpg", "/c.jpg"])}]]}</SCRIPT>
    <script type="application/ld+json">${produto("/truncado.jpg")}`;
  assert.deepEqual(urls(jsonLd(html)), [
    "https://www.lar.ind.br/a.jpg",
    "https://www.lar.ind.br/b.jpg",
    "https://www.lar.ind.br/c.jpg",
  ]);
});

test("página acima de 1 MB é recusada; imagem acima de 1 MB continua aceita", async () => {
  const lado = 800;
  const foto = await sharp(randomBytes(lado * lado * 3), {
    raw: { width: lado, height: lado, channels: 3 },
  })
    .png()
    .toBuffer();
  assert.ok(foto.length > UM_MB);
  const buscar = (pagina: string) => {
    globalThis.fetch = async (entrada) =>
      String(entrada).endsWith("/foto.png")
        ? new Response(new Uint8Array(foto), { headers: { "content-type": "image/png" } })
        : new Response(pagina, { headers: { "content-type": "text/html" } });
    return buscarCandidatosFabricante({ data: { descricao: "LINGUICA TOSCANA LAR KG" } });
  };
  const pagina = '<img src="/foto.png" alt="Linguiça Toscana">';
  const aceita = await buscar(pagina);
  assert.deepEqual(urls(aceita.candidatos), ["https://www.lar.ind.br/foto.png"]);
  const recusada = await buscar(pagina + " ".repeat(UM_MB));
  assert.deepEqual(recusada.candidatos, []);
});
