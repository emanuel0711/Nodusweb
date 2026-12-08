/**
 * Testes de segurança: tokens de sessão nas server functions e cabeçalhos HTTP.
 *
 * Roda o middleware real `requireSupabaseAuth` com o transporte do TanStack e o
 * cliente Supabase substituídos por dublês. O dublê de `getClaims` simula o que
 * o Supabase Auth responde para tokens válidos, forjados e sem `sub`.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

const start = `export function createMiddleware() { return { server: fn => ({ run: fn }) }; }`;
const supabase = `export function createClient(url, key, options) {
  const registro = { url, key, options, claimsPedidas: [], rpcs: [] };
  globalThis.__clientes.push(registro);
  const token = options.global.headers.Authorization.slice(7);
  return { rpc: async nome => {
    registro.rpcs.push(nome);
    if (token === 'valido.token.ok') return { data: true, error: null };
    if (token === 'semfuncao.token.ok') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    if (token === 'rpcfora.token.ok') return { data: null, error: { status: 503, message: 'upstream' } };
    if (token === 'rpcerro.token.ok') throw new TypeError('fetch failed');
    return { data: false, error: null };
  }, auth: { getClaims: async token => {
    registro.claimsPedidas.push(token);
    if (token === 'valido.token.ok') return { data: { claims: { sub: 'usuario-a', role: 'authenticated' } }, error: null };
    if (token === 'semsub.token.ok') return { data: { claims: { role: 'authenticated' } }, error: null };
    if (['outraconta.token.ok', 'semfuncao.token.ok', 'rpcfora.token.ok', 'rpcerro.token.ok'].includes(token)) return { data: { claims: { sub: 'usuario-b', role: 'authenticated' } }, error: null };
    if (token === 'fora.do.ar') return { data: null, error: { name: 'AuthApiError', status: 503 } };
    return { data: null, error: { name: 'AuthApiError', status: 401, message: 'invalid JWT: signature is invalid' } };
  } } };
}`;
registerHooks({
  resolve(specifier, context, next) {
    const source =
      specifier === "@tanstack/react-start"
        ? start
        : specifier === "@tanstack/react-start/server"
          ? "export function getRequest() { return globalThis.__requisicao; }"
          : specifier === "@supabase/supabase-js"
            ? supabase
            : null;
    return source
      ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true }
      : next(specifier, context);
  },
});

type Cliente = {
  url: string;
  key: string;
  options: {
    global: { headers: Record<string, string> };
    auth: { persistSession: boolean; autoRefreshToken: boolean; storage: unknown };
  };
  claimsPedidas: string[];
  rpcs: string[];
};
const global = globalThis as unknown as { __clientes: Cliente[]; __requisicao?: Request };
global.__clientes = [];
process.env["SUPABASE_URL"] = "https://example.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "sb_publishable_teste";

const { requireSupabaseAuth } =
  (await import("../src/integrations/supabase/auth-middleware")) as unknown as {
    requireSupabaseAuth: {
      run: (args: {
        next: (opts: { context: Record<string, unknown> }) => Promise<unknown>;
      }) => Promise<unknown>;
    };
  };
const { aplicarCabecalhosSeguranca, CABECALHOS_SEGURANCA } =
  await import("../src/lib/cabecalhos-seguranca");

async function executar(authorization?: string) {
  global.__clientes = [];
  global.__requisicao = new Request("https://nodus.test/_serverFn/x", {
    method: "POST",
    headers: authorization === undefined ? {} : { authorization },
  });
  let contexto: Record<string, unknown> | undefined;
  await requireSupabaseAuth.run({
    next: async ({ context }) => {
      contexto = context;
      return "handler executado";
    },
  });
  return contexto!;
}

test("sessão: requisição sem Authorization não chega ao handler", async () => {
  await assert.rejects(executar(), /Unauthorized: No authorization header/);
  assert.equal(global.__clientes.length, 0);
});

test("sessão: só aceita esquema Bearer exato", async () => {
  await assert.rejects(executar("Basic dXNlcjpzZW5oYQ=="), /Only Bearer/);
  await assert.rejects(executar("bearer valido.token.ok"), /Only Bearer/);
  await assert.rejects(executar("Token valido.token.ok"), /Only Bearer/);
});

test("sessão: token vazio ou fora do formato JWT é recusado sem consultar o Auth", async () => {
  for (const header of [
    "Bearer ",
    "Bearer abc",
    "Bearer a.b",
    "Bearer a.b.c.d",
    "Bearer null",
    "Bearer undefined",
  ]) {
    await assert.rejects(executar(header), /Unauthorized/, header);
    assert.equal(global.__clientes.length, 0, header);
  }
});

test("sessão: token forjado, com assinatura inválida ou alg none é recusado", async () => {
  const semAssinatura =
    Buffer.from('{"alg":"none"}').toString("base64url") +
    "." +
    Buffer.from('{"sub":"usuario-b","role":"service_role"}').toString("base64url") +
    ".";
  for (const token of ["forjado.token.x", semAssinatura, "' OR 1=1 --.a.b"]) {
    await assert.rejects(executar(`Bearer ${token}`), /Unauthorized: Invalid token/, token);
  }
});

test("sessão: claims sem sub não viram identidade", async () => {
  await assert.rejects(executar("Bearer semsub.token.ok"), /No user ID/);
});

test("sessão: indisponibilidade do Auth não vaza detalhes nem libera acesso", async () => {
  await assert.rejects(executar("Bearer fora.do.ar"), (erro: Error) => {
    assert.match(erro.message, /Não foi possível validar sua sessão/);
    assert.doesNotMatch(erro.message, /fora\.do\.ar|503/);
    return true;
  });
});

test("sessão: identidade vem das claims validadas e o cliente usa o token do pedido", async () => {
  const contexto = await executar("Bearer valido.token.ok");
  assert.equal(contexto["userId"], "usuario-a");
  const [cliente] = global.__clientes;
  assert.ok(cliente);
  assert.deepEqual(cliente.claimsPedidas, ["valido.token.ok"]);
  assert.equal(cliente.options.global.headers["Authorization"], "Bearer valido.token.ok");
  // Cliente por requisição: nunca guarda nem renova sessão no servidor.
  assert.equal(cliente.options.auth.persistSession, false);
  assert.equal(cliente.options.auth.autoRefreshToken, false);
  assert.equal(cliente.options.auth.storage, undefined);
  // Usa a chave publicável (respeita RLS), não a service role.
  assert.equal(cliente.key, "sb_publishable_teste");
});

test("sessão: cada requisição cria um cliente isolado (sem vazamento entre usuários)", async () => {
  await executar("Bearer valido.token.ok");
  const primeiro = global.__clientes[0];
  await assert.rejects(executar("Bearer forjado.token.x"));
  const segundo = global.__clientes[0];
  assert.notEqual(primeiro, segundo);
  assert.equal(segundo?.options.global.headers["Authorization"], "Bearer forjado.token.x");
});

test("acesso: token válido de conta fora da lista não chega ao handler", async () => {
  await assert.rejects(
    executar("Bearer outraconta.token.ok"),
    /Forbidden: account is not authorized/,
  );
  assert.deepEqual(global.__clientes[0]?.rpcs, ["nodus_usuario_autorizado"]);
});

test("acesso: banco sem a função de acesso nega (falha fechada)", async () => {
  await assert.rejects(executar("Bearer semfuncao.token.ok"), /Forbidden/);
});

test("acesso: falha ao consultar a lista nega sem vazar detalhes", async () => {
  for (const token of ["rpcfora.token.ok", "rpcerro.token.ok"]) {
    await assert.rejects(executar(`Bearer ${token}`), (erro: Error) => {
      assert.match(erro.message, /Não foi possível validar sua sessão/);
      assert.doesNotMatch(erro.message, /upstream|503|fetch failed/);
      return true;
    });
  }
});

test("acesso: conta autorizada consulta a lista com o próprio token", async () => {
  await executar("Bearer valido.token.ok");
  assert.deepEqual(global.__clientes[0]?.rpcs, ["nodus_usuario_autorizado"]);
});

test("cabeçalhos: respostas recebem proteção contra clickjacking e sniffing", async () => {
  const resposta = aplicarCabecalhosSeguranca(new Response("<html></html>"));
  for (const [nome, valor] of Object.entries(CABECALHOS_SEGURANCA)) {
    assert.equal(resposta.headers.get(nome), valor, nome);
  }
  assert.equal(resposta.headers.get("x-frame-options"), "DENY");
  assert.match(resposta.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
});

test("cabeçalhos: não sobrescrevem valores definidos pela rota e funcionam com headers imutáveis", async () => {
  const propria = aplicarCabecalhosSeguranca(
    new Response("x", { headers: { "Referrer-Policy": "no-referrer" } }),
  );
  assert.equal(propria.headers.get("referrer-policy"), "no-referrer");

  const imutavel = Response.redirect("https://nodus.test/auth", 302);
  const resultado = aplicarCabecalhosSeguranca(imutavel);
  assert.equal(resultado.status, 302);
  assert.equal(resultado.headers.get("location"), "https://nodus.test/auth");
  assert.equal(resultado.headers.get("x-content-type-options"), "nosniff");
});
