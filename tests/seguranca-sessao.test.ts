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

const start = `export function createMiddleware() {
  const partes = {
    client(fn) { partes.runClient = fn; return partes; },
    server(fn) { partes.run = fn; return partes; },
  };
  return partes;
}`;
const supabase = `export function createClient(url, key, options) {
  if (!url.startsWith('https://')) throw new Error('Invalid supabaseUrl: ' + url);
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
    if (token === 'json.invalido.ok') throw new SyntaxError('Unexpected token in JSON');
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
  // `import.meta.env` é preenchido pelo Vite no build; aqui o teste define o valor.
  load(url, context, next) {
    const modulo = next(url, context);
    return url.endsWith("/integrations/supabase/url.ts")
      ? { ...modulo, source: String(modulo.source).replace("import.meta.env", "globalThis.__env") }
      : modulo;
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
const global = globalThis as unknown as {
  __clientes: Cliente[];
  __requisicao?: Request;
  __env?: Record<string, string>;
};
global.__clientes = [];
process.env["SUPABASE_URL"] = "https://example.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "sb_publishable_teste";

const { requireSupabaseAuth } =
  (await import("../src/integrations/supabase/auth-middleware")) as unknown as {
    requireSupabaseAuth: {
      run: (args: {
        next: (opts: { context: Record<string, unknown> }) => Promise<unknown>;
      }) => Promise<unknown>;
      runClient: (args: { next: () => Promise<unknown> }) => Promise<unknown>;
    };
  };
const { aplicarCabecalhosSeguranca, montarCabecalhosSeguranca, montarCspRelatorio } =
  await import("../src/lib/cabecalhos-seguranca");
const CABECALHOS = montarCabecalhosSeguranca("https://example.supabase.co");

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

/** Executa esperando recusa e devolve a Response enviada a quem chamou. */
async function recusa(authorization?: string) {
  let resposta: unknown;
  let chegouAoHandler = false;
  try {
    await executar(authorization);
    chegouAoHandler = true;
  } catch (motivo) {
    resposta = motivo;
  }
  assert.equal(chegouAoHandler, false, "a recusa não pode chegar ao handler");
  assert.ok(resposta instanceof Response, `esperava Response, veio ${String(resposta)}`);
  return {
    status: resposta.status,
    corpo: await resposta.text(),
    cabecalhos: Object.fromEntries(resposta.headers),
  };
}

const CABECALHOS_RECUSA = {
  "cache-control": "no-store",
  "content-type": "text/plain; charset=utf-8",
};
const NAO_AUTENTICADO = { status: 401, corpo: "Unauthorized", cabecalhos: CABECALHOS_RECUSA };
const SEM_ACESSO = { status: 403, corpo: "Forbidden", cabecalhos: CABECALHOS_RECUSA };
const INDISPONIVEL = {
  status: 503,
  corpo: "Não foi possível validar sua sessão. Tente novamente em instantes.",
  cabecalhos: CABECALHOS_RECUSA,
};

test("sessão: requisição sem Authorization não chega ao handler", async () => {
  assert.deepEqual(await recusa(), NAO_AUTENTICADO);
  assert.equal(global.__clientes.length, 0);
});

test("sessão: só aceita esquema Bearer exato", async () => {
  assert.deepEqual(await recusa("Basic dXNlcjpzZW5oYQ=="), NAO_AUTENTICADO);
  assert.deepEqual(await recusa("bearer valido.token.ok"), NAO_AUTENTICADO);
  assert.deepEqual(await recusa("Token valido.token.ok"), NAO_AUTENTICADO);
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
    assert.deepEqual(await recusa(header), NAO_AUTENTICADO, header);
    assert.equal(global.__clientes.length, 0, header);
  }
});

test("sessão: token forjado, com assinatura inválida ou alg none é recusado", async () => {
  const semAssinatura =
    Buffer.from('{"alg":"none"}').toString("base64url") +
    "." +
    Buffer.from('{"sub":"usuario-b","role":"service_role"}').toString("base64url") +
    ".";
  for (const token of ["forjado.token.x", semAssinatura, "' OR 1=1 --.a.b", "json.invalido.ok"]) {
    assert.deepEqual(await recusa(`Bearer ${token}`), NAO_AUTENTICADO, token);
  }
});

test("sessão: claims sem sub não viram identidade", async () => {
  assert.deepEqual(await recusa("Bearer semsub.token.ok"), NAO_AUTENTICADO);
});

test("sessão: indisponibilidade do Auth não vaza detalhes nem libera acesso", async () => {
  assert.deepEqual(await recusa("Bearer fora.do.ar"), INDISPONIVEL);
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
  assert.deepEqual(await recusa("Bearer forjado.token.x"), NAO_AUTENTICADO);
  const segundo = global.__clientes[0];
  assert.notEqual(primeiro, segundo);
  assert.equal(segundo?.options.global.headers["Authorization"], "Bearer forjado.token.x");
});

test("acesso: token válido de conta fora da lista não chega ao handler", async () => {
  assert.deepEqual(await recusa("Bearer outraconta.token.ok"), SEM_ACESSO);
  assert.deepEqual(global.__clientes[0]?.rpcs, ["nodus_usuario_autorizado"]);
});

test("acesso: banco sem a função de acesso nega (falha fechada)", async () => {
  assert.deepEqual(await recusa("Bearer semfuncao.token.ok"), SEM_ACESSO);
});

test("acesso: falha ao consultar a lista nega sem vazar detalhes", async () => {
  for (const token of ["rpcfora.token.ok", "rpcerro.token.ok"]) {
    assert.deepEqual(await recusa(`Bearer ${token}`), INDISPONIVEL, token);
  }
});

test("acesso: conta autorizada consulta a lista com o próprio token", async () => {
  await executar("Bearer valido.token.ok");
  assert.deepEqual(global.__clientes[0]?.rpcs, ["nodus_usuario_autorizado"]);
});

/** Troca variáveis de ambiente e captura o console.error durante a execução. */
async function comAmbiente(
  ambiente: Record<string, string | undefined>,
  executarTeste: () => Promise<void>,
) {
  const original = { ...process.env };
  const consoleOriginal = console.error;
  const registros: unknown[][] = [];
  console.error = (...args: unknown[]) => void registros.push(args);
  try {
    for (const [nome, valor] of Object.entries(ambiente)) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
    await executarTeste();
  } finally {
    console.error = consoleOriginal;
    for (const nome of Object.keys(ambiente)) process.env[nome] = original[nome];
  }
  return registros;
}

test("configuração: variável ausente ou inválida responde 503 genérico e registra uma linha", async () => {
  for (const [ambiente, esperado] of [
    [{ SUPABASE_URL: undefined }, "SUPABASE_URL"],
    [{ SUPABASE_PUBLISHABLE_KEY: undefined }, "SUPABASE_PUBLISHABLE_KEY"],
    [
      { SUPABASE_URL: undefined, SUPABASE_PUBLISHABLE_KEY: undefined },
      "SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY",
    ],
    [{ SUPABASE_URL: "endereco-invalido" }, "SUPABASE_URL"],
  ] as const) {
    const registros = await comAmbiente(ambiente, async () => {
      // Comparação exata: o corpo não traz nome de variável nem detalhe do erro.
      assert.deepEqual(await recusa("Bearer valido.token.ok"), INDISPONIVEL);
    });
    assert.equal(registros.length, 1);
    assert.equal(registros[0]!.length, 1);
    const linha = registros[0]![0];
    // Texto simples: um objeto Error levaria a pilha para o log.
    assert.ok(typeof linha === "string");
    assert.ok(linha.endsWith(esperado), linha);
    assert.doesNotMatch(linha, /\n|valido\.token|endereco-invalido/);
  }
});

test("recusas: tentativas sem acesso não escrevem nada no log", async () => {
  const registros = await comAmbiente({}, async () => {
    for (const header of [
      undefined,
      "Bearer abc",
      "Bearer forjado.token.x",
      "Bearer json.invalido.ok",
      "Bearer outraconta.token.ok",
      "Bearer rpcerro.token.ok",
    ]) {
      await recusa(header);
    }
  });
  assert.deepEqual(registros, []);
});

test("navegador: recusa do servidor vira erro com mensagem clara", async () => {
  for (const [status, mensagem] of [
    [401, "Sessão expirada. Entre novamente."],
    [403, "Esta conta não tem acesso ao Nódus."],
    [503, INDISPONIVEL.corpo],
  ] as const) {
    await assert.rejects(
      requireSupabaseAuth.runClient({
        next: async () => ({ result: new Response("x", { status }) }),
      }),
      (erro: unknown) => erro instanceof Error && erro.message === mensagem,
      String(status),
    );
  }
});

test("navegador: resultado normal e Response de sucesso passam sem alteração", async () => {
  for (const result of [{ candidatos: [] }, undefined, new Response("ok")]) {
    const retorno = { result };
    assert.equal(await requireSupabaseAuth.runClient({ next: async () => retorno }), retorno);
  }
});

test("cabeçalhos: respostas recebem proteção contra clickjacking e sniffing", async () => {
  const resposta = aplicarCabecalhosSeguranca(new Response("<html></html>"), CABECALHOS);
  for (const [nome, valor] of Object.entries(CABECALHOS)) {
    assert.equal(resposta.headers.get(nome), valor, nome);
  }
  assert.equal(resposta.headers.get("x-frame-options"), "DENY");
  assert.equal(resposta.headers.get("content-security-policy"), "frame-ancestors 'none'");
  assert.equal(
    resposta.headers.get("content-security-policy-report-only"),
    "connect-src 'self' https://example.supabase.co; img-src 'self' https: data:; object-src 'none'; base-uri 'self'",
  );
});

test("cabeçalhos: não sobrescrevem valores definidos pela rota e funcionam com headers imutáveis", async () => {
  const propria = aplicarCabecalhosSeguranca(
    new Response("x", {
      headers: {
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy-Report-Only": "default-src 'self'",
      },
    }),
    CABECALHOS,
  );
  assert.equal(propria.headers.get("referrer-policy"), "no-referrer");
  assert.equal(propria.headers.get("content-security-policy-report-only"), "default-src 'self'");

  const imutavel = Response.redirect("https://nodus.test/auth", 302);
  const resultado = aplicarCabecalhosSeguranca(imutavel, CABECALHOS);
  assert.equal(resultado.status, 302);
  assert.equal(resultado.headers.get("location"), "https://nodus.test/auth");
  assert.equal(resultado.headers.get("x-content-type-options"), "nosniff");
  assert.equal(
    resultado.headers.get("content-security-policy-report-only"),
    CABECALHOS["Content-Security-Policy-Report-Only"],
  );
});

test("CSP de relatório: libera só a origem do Supabase configurado", () => {
  const conexoes = (endereco: string) => montarCspRelatorio(endereco).split("; ")[0];
  assert.equal(
    conexoes("https://example.supabase.co/rest/v1/?a=1"),
    "connect-src 'self' https://example.supabase.co",
  );
  assert.equal(conexoes("http://127.0.0.1:54321"), "connect-src 'self' http://127.0.0.1:54321");
});

test("CSP de relatório: endereço inválido do Supabase é registrado e não derruba a resposta", (t) => {
  const erro = t.mock.method(console, "error", () => {});
  for (const endereco of ["", "endereco-invalido", "javascript:alert(1)"]) {
    assert.equal(
      montarCspRelatorio(endereco),
      "connect-src 'self'; img-src 'self' https: data:; object-src 'none'; base-uri 'self'",
    );
    assert.match(String(erro.mock.calls.at(-1)?.arguments[0]), /VITE_SUPABASE_URL inválida/);
  }
  assert.equal(erro.mock.callCount(), 3);
});

test("urlSupabase: usa o endereço do build e, sem ele, o do projeto", async () => {
  const { urlSupabase } = await import("../src/integrations/supabase/url");
  global.__env = { VITE_SUPABASE_URL: "https://outro.supabase.co" };
  assert.equal(urlSupabase(), "https://outro.supabase.co");
  for (const ausente of [{}, { VITE_SUPABASE_URL: "" }]) {
    global.__env = ausente;
    assert.equal(urlSupabase(), "https://amcfgvgyaqwkoxmoncwo.supabase.co");
  }
});
