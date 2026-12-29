import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

// Executa validator/handler e middleware reais; substitui transporte TanStack e verificação JWT.
// Não é um teste HTTP nem substitui a validação do provedor em produção.
const start = `
export function createMiddleware() {
  const partes = { client: () => partes, server: fn => ({ run: fn }) };
  return partes;
}
export function createServerFn() {
  let validar = x => x; let guards = [];
  const builder = {
    inputValidator(fn) { validar = fn; return builder; },
    middleware(items) { guards = items; return builder; },
    handler(fn) { return async ({data}) => {
      let i = 0;
      const next = async () => i < guards.length ? guards[i++].run({next}) : fn({data: validar(data)});
      return next();
    }; }
  }; return builder;
}`;
const auth = `export function createClient() { return { rpc: async () => ({ data: true, error: null }), auth: { getClaims: async token =>
  token === 'network.test.token' ? {data:null,error:{name:'AuthRetryableFetchError',status:0}} : token === 'valid.test.token' ? {data:{claims:{sub:'test-user'}},error:null} : {data:null,error:{message:'expired'}}
} }; }`;
registerHooks({
  resolve(specifier, context, next) {
    const source =
      specifier === "@tanstack/react-start"
        ? start
        : specifier === "@tanstack/react-start/server"
          ? "export function getRequest() { return globalThis.__auditRequest; }"
          : specifier === "@supabase/supabase-js"
            ? auth
            : null;
    return source
      ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
      : next(specifier, context);
  },
});
process.env["SUPABASE_URL"] = "https://example.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-publishable-key";
const { buscarCandidatosWeb } = await import("../src/modules/imagens/busca-web-imagens.functions");
const { buscarCandidatosImagem } = await import("../src/modules/imagens/busca-imagens.functions");
const { buscarCandidatosFabricante } =
  await import("../src/modules/imagens/busca-fabricantes.functions");
function request(token?: string) {
  Object.assign(globalThis, {
    __auditRequest: new Request("https://example.test", {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }),
  });
}
/** Espera que a busca seja recusada com a Response do middleware. */
async function assertRecusa(busca: Promise<unknown>, status: number, corpo: string) {
  const motivo: unknown = await busca.then(
    () => assert.fail("a busca deveria ter sido recusada"),
    (erro: unknown) => erro,
  );
  assert.ok(motivo instanceof Response, String(motivo));
  assert.equal(motivo.status, status);
  assert.equal(await motivo.text(), corpo);
}
test("busca de imagem recusa usuário sem autenticação", async () => {
  request();
  await assertRecusa(buscarCandidatosWeb({ data: { descricao: "##" } }), 401, "Unauthorized");
});
test("busca de imagem recusa sessão expirada", async () => {
  request("expired.test.token");
  await assertRecusa(buscarCandidatosWeb({ data: { descricao: "##" } }), 401, "Unauthorized");
});
test("busca de imagem aceita identidade validada", async () => {
  request("valid.test.token");
  assert.deepEqual(await buscarCandidatosWeb({ data: { descricao: "##" } }), {
    candidatos: [],
    falhaTransitoria: false,
    limite: null,
  });
});
test("busca de imagem valida entrada após autenticação", async () => {
  request("valid.test.token");
  await assert.rejects(buscarCandidatosWeb({ data: { descricao: "" } }));
});

for (const [nome, buscar] of Object.entries({
  base: buscarCandidatosImagem,
  fabricante: buscarCandidatosFabricante,
})) {
  test(nome + " recusa ausência de autenticação", async () => {
    request();
    await assertRecusa(buscar({ data: { descricao: "##" } }), 401, "Unauthorized");
  });
  test(nome + " recusa sessão expirada", async () => {
    request("expired.test.token");
    await assertRecusa(buscar({ data: { descricao: "##" } }), 401, "Unauthorized");
  });
}

test("falha de rede não é apresentada como token inválido e não libera handler", async () => {
  request("network.test.token");
  await assertRecusa(
    buscarCandidatosWeb({ data: { descricao: "##" } }),
    503,
    "Não foi possível validar sua sessão. Tente novamente em instantes.",
  );
});
