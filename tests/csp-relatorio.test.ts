/** CSP em modo de relatório: política exata, nonce por requisição e entrega em `src/server.ts`. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const global = globalThis as unknown as {
  __env: Record<string, string>;
  __atender: (requisicao: Request, opcoes: { context: { nonceCsp: string } }) => Response;
};

registerHooks({
  resolve(specifier, context, next) {
    return specifier === "@tanstack/react-start/server-entry"
      ? {
          url: "data:text/javascript,export default { fetch: (...args) => globalThis.__atender(...args) }",
          shortCircuit: true,
        }
      : next(specifier, context);
  },
  // `import.meta.env` é preenchido pelo Vite no build; aqui o teste define o valor.
  load(url, context, next) {
    const modulo = next(url, context);
    return url.endsWith("/integrations/supabase/url.ts")
      ? { ...modulo, source: String(modulo.source).replace("import.meta.env", "globalThis.__env") }
      : modulo;
  },
});

const { gerarNonceCsp, prepararCabecalhosSeguranca } =
  await import("../src/lib/cabecalhos-seguranca");

const RELATORIO = "Content-Security-Policy-Report-Only";
const SUPABASE = "https://example.supabase.co";
const PRODUCAO =
  "default-src 'self'; script-src 'self' 'nonce-bm9uY2U='; style-src 'self' 'unsafe-inline'; " +
  "connect-src 'self' https://example.supabase.co; img-src 'self' https: data:; font-src 'self'; " +
  "frame-src 'none'; form-action 'self'; object-src 'none'; base-uri 'self'";
const PREVIA =
  "default-src 'self'; script-src 'self' 'nonce-bm9uY2U=' https://vercel.live; " +
  "style-src 'self' 'unsafe-inline' https://vercel.live; " +
  "connect-src 'self' https://example.supabase.co https://vercel.live wss://ws-us3.pusher.com; " +
  "img-src 'self' https: data: blob:; font-src 'self' https://vercel.live https://assets.vercel.com; " +
  "frame-src https://vercel.live; form-action 'self'; object-src 'none'; base-uri 'self'";

const politica = (endereco: string, previa = false) =>
  prepararCabecalhosSeguranca(endereco, previa)("bm9uY2U=")[RELATORIO]!;

test("CSP de relatório: política exata em produção e na prévia", () => {
  assert.equal(politica(SUPABASE), PRODUCAO);
  assert.equal(politica(SUPABASE, true), PREVIA);
});

test("CSP de relatório: a CSP aplicada continua só com frame-ancestors", () => {
  for (const previa of [false, true]) {
    const cabecalhos = prepararCabecalhosSeguranca(SUPABASE, previa)("bm9uY2U=");
    assert.equal(cabecalhos["Content-Security-Policy"], "frame-ancestors 'none'");
  }
});

test("CSP de relatório: sem eval, strict-dynamic, curinga nem script inline liberado", () => {
  for (const valor of [politica(SUPABASE), politica(SUPABASE, true)]) {
    assert.doesNotMatch(valor, /unsafe-eval|strict-dynamic|\*/);
    assert.doesNotMatch(valor, /script-src[^;]*unsafe-inline/);
  }
});

test("CSP de relatório: libera só a origem do Supabase configurado", () => {
  assert.equal(politica(`${SUPABASE}/rest/v1/?a=1`), PRODUCAO);
  assert.match(
    politica("http://127.0.0.1:54321"),
    /connect-src 'self' http:\/\/127\.0\.0\.1:54321;/,
  );
});

test("CSP de relatório: endereço inválido do Supabase é registrado uma vez, na preparação", (t) => {
  const erro = t.mock.method(console, "error", () => {});
  for (const endereco of ["", "endereco-invalido", "javascript:alert(1)"]) {
    erro.mock.resetCalls();
    const montar = prepararCabecalhosSeguranca(endereco, false);
    for (const nonce of ["YQ==", "Yg==", "bm9uY2U="]) montar(nonce);
    assert.equal(montar("bm9uY2U=")[RELATORIO], PRODUCAO.replace(` ${SUPABASE}`, ""));
    assert.equal(erro.mock.callCount(), 1);
    assert.match(String(erro.mock.calls[0]?.arguments[0]), /VITE_SUPABASE_URL inválida/);
  }
});

test("nonce: 16 bytes em base64, diferente a cada chamada", () => {
  const nonces = Array.from({ length: 200 }, gerarNonceCsp);
  assert.equal(new Set(nonces).size, nonces.length);
  for (const nonce of nonces) {
    assert.match(nonce, /^[A-Za-z0-9+/]{22}==$/);
    assert.equal(Buffer.from(nonce, "base64").length, 16);
  }
});

test("servidor: o nonce entregue ao TanStack é o do cabeçalho, inclusive em redirecionamento e erro", async (t) => {
  const erro = t.mock.method(console, "error", () => {});
  global.__env = { VITE_SUPABASE_URL: "endereco-invalido" };
  const { default: servidor } = await import("../src/server");
  const nonces: string[] = [];
  const respostas = [
    () => new Response("<html></html>"),
    () => Response.redirect("https://nodus.test/auth", 302),
    () => Response.json({ unhandled: true, message: "HTTPError" }, { status: 500 }),
    () => {
      throw new Error("falha fictícia");
    },
  ];
  for (const [indice, responder] of respostas.entries()) {
    global.__atender = (_requisicao, { context }) => {
      nonces.push(context.nonceCsp);
      return responder();
    };
    const resposta = await servidor.fetch(new Request("https://nodus.test/"));
    assert.equal(resposta.status, [200, 302, 500, 500][indice]);
    assert.ok(resposta.headers.get(RELATORIO)?.includes(`'nonce-${nonces[indice]}'`));
    assert.equal(resposta.headers.get("content-security-policy"), "frame-ancestors 'none'");
    assert.equal(resposta.headers.get("x-frame-options"), "DENY");
  }
  assert.equal(new Set(nonces).size, respostas.length);
  const avisos = erro.mock.calls.filter(({ arguments: [linha] }) =>
    String(linha).includes("VITE_SUPABASE_URL"),
  );
  assert.equal(avisos.length, 1);
});
