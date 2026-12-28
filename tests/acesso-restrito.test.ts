/**
 * Acesso restrito a uma única conta interna.
 *
 * Trava: sem login com Google, sem cadastro público, sem página pública de
 * apresentação, rotas e server functions recusando quem não está na lista de
 * acesso do banco, e a migração que aplica a mesma regra no Supabase.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";

const raiz = new URL("../", import.meta.url);
const ler = (caminho: string) => readFile(new URL(caminho, raiz), "utf8");
const existe = (caminho: string) => existsSync(new URL(caminho, raiz));

async function arquivos(pasta: string): Promise<string[]> {
  const entradas = await readdir(new URL(pasta, raiz), { withFileTypes: true });
  const lista: string[] = [];
  for (const entrada of entradas) {
    const caminho = `${pasta}/${entrada.name}`;
    if (entrada.isDirectory()) lista.push(...(await arquivos(caminho)));
    else if (/\.tsx?$/.test(entrada.name)) lista.push(caminho);
  }
  return lista;
}

// Dublê do cliente Supabase do navegador, controlado por globalThis.__supabase.
const clienteFalso = `
const estado = () => globalThis.__supabase;
export const supabase = {
  rpc: async (nome) => { estado().rpcs.push(nome); return estado().rpc(); },
  auth: {
    getUser: async () => { estado().validacoes++; return estado().getUser(); },
    getSession: async () => {
      const { data } = await estado().getUser();
      return { data: { session: data.user ? { user: data.user } : null }, error: null };
    },
    signOut: async () => { estado().saidas++; return { error: null }; },
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    mfa: {
      getAuthenticatorAssuranceLevel: async () => {
        const currentLevel = estado().nivel;
        return currentLevel
          ? { data: { currentLevel }, error: null }
          : { data: null, error: { message: "x" } };
      },
    },
  },
};`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/integrations/supabase/client") {
      return {
        url: `data:text/javascript,${encodeURIComponent(clienteFalso)}`,
        shortCircuit: true,
      };
    }
    return next(specifier, context);
  },
});

type UsuarioFalso = { id: string; factors?: { factor_type: string; status: string }[] };
type EstadoSupabase = {
  /** `aal` da sessão; `null` simula falha ao ler o nível. */
  nivel: string | null;
  rpcs: string[];
  saidas: number;
  validacoes: number;
  rpc: () => Promise<{ data: unknown; error: unknown }>;
  getUser: () => Promise<{ data: { user: UsuarioFalso | null }; error: unknown }>;
};
const global = globalThis as unknown as { __supabase: EstadoSupabase };

const {
  verificarAcesso,
  motivoAcessoNegado,
  RPC_ACESSO,
  VALIDADE_ACESSO_MS,
  lembrarAcessoAprovado,
  acessoAprovadoRecente,
  esquecerAcessoAprovado,
} = await import("../src/shared/acesso");

// ---------------------------------------------------------------------------
// Regra de acesso (falha fechada)
// ---------------------------------------------------------------------------

test("acesso: só `true` autoriza; qualquer outra resposta nega", async () => {
  assert.equal(RPC_ACESSO, "nodus_usuario_autorizado");
  assert.equal(await verificarAcesso(async () => ({ data: true, error: null })), "autorizado");
  for (const data of [false, null, undefined, "true", 1, {}, [true]]) {
    assert.equal(
      await verificarAcesso(async () => ({ data, error: null })),
      "negado",
      String(data),
    );
  }
  // Erro com data=true continua negado.
  assert.equal(
    await verificarAcesso(async () => ({ data: true, error: { code: "42501" } })),
    "negado",
  );
});

test("acesso: migração ausente, rede fora e 5xx são distinguidos, mas nunca autorizam", async () => {
  assert.equal(
    await verificarAcesso(async () => ({ data: null, error: { code: "PGRST202" } })),
    "nao_configurado",
  );
  assert.equal(
    await verificarAcesso(async () => ({ data: null, error: { code: "42883" } })),
    "nao_configurado",
  );
  assert.equal(
    await verificarAcesso(async () => ({ data: null, error: { status: 503 } })),
    "indisponivel",
  );
  assert.equal(
    await verificarAcesso(async () => {
      throw new TypeError("fetch failed");
    }),
    "indisponivel",
  );
});

test("acesso: motivo da recusa na URL aceita só valores conhecidos", () => {
  assert.equal(motivoAcessoNegado("?acesso=negado"), "negado");
  assert.equal(motivoAcessoNegado("?acesso=nao_configurado"), "nao_configurado");
  assert.equal(motivoAcessoNegado("?acesso=<script>"), null);
  assert.equal(motivoAcessoNegado("?acesso=autorizado"), null);
  assert.equal(motivoAcessoNegado(""), null);
});

// ---------------------------------------------------------------------------
// Login interno: sem Google, sem cadastro
// ---------------------------------------------------------------------------

test("login: tela só oferece e-mail e senha de conta existente", async () => {
  const tela = await ler("src/routes/auth.tsx");
  assert.match(tela, /signInWithPassword/);
  assert.match(tela, /resetPasswordForEmail/);
  for (const proibido of [
    /google/i,
    /signInWithOAuth/,
    /signInWithIdToken/,
    /signUp\b/,
    /signInAnonymously/,
    /Criar conta/i,
    /cadastr(ar|e-se)/i,
    /TabsTrigger/,
    /provider:/,
  ]) {
    assert.doesNotMatch(tela, proibido, String(proibido));
  }
});

test("login: nenhum código do app cria conta ou usa login social", async () => {
  const fontes = await arquivos("src");
  const fluxos =
    /\b(signUp|signInWithOAuth|signInWithIdToken|signInAnonymously|linkIdentity|signInWithOtp)\s*\(/;
  for (const caminho of fontes) {
    assert.doesNotMatch(await ler(caminho), fluxos, caminho);
  }
  assert.equal(existe("src/shared/aceite-oauth.ts"), false);
});

// ---------------------------------------------------------------------------
// Sem página pública: login é a única entrada
// ---------------------------------------------------------------------------

test("rotas: a raiz redireciona para o login e não renderiza conteúdo", async () => {
  const { Route } = (await import("../src/routes/index.tsx")) as unknown as {
    Route: { options: { beforeLoad: () => void; component?: unknown } };
  };
  assert.equal(Route.options.component, undefined);
  assert.throws(
    () => Route.options.beforeLoad(),
    (redirecionamento: { options?: { to?: string } }) => {
      assert.equal(redirecionamento.options?.to, "/auth");
      return true;
    },
  );
});

test("rotas: páginas públicas de apresentação e textos legais foram removidas", async () => {
  for (const removido of [
    "src/routes/termos.tsx",
    "src/routes/privacidade.tsx",
    "src/nodus-public.css",
  ]) {
    assert.equal(existe(removido), false, removido);
  }
  const arvore = await ler("src/routeTree.gen.ts");
  assert.doesNotMatch(arvore, /'\/termos'|'\/privacidade'/);
  // Toda rota de conteúdo está sob o layout protegido.
  const publicas = (await readdir(new URL("src/routes", raiz))).filter((nome) =>
    /\.tsx$/.test(nome),
  );
  assert.deepEqual(publicas.sort(), ["__root.tsx", "auth.tsx", "index.tsx"]);
});

// ---------------------------------------------------------------------------
// Rotas protegidas
// ---------------------------------------------------------------------------

const { Route: RotaProtegida } =
  (await import("../src/routes/_authenticated/route.tsx")) as unknown as {
    Route: {
      options: {
        ssr: boolean;
        beforeLoad: (args: { context: { queryClient: QueryClientFalso } }) => Promise<unknown>;
      };
    };
  };

type QueryClientFalso = { limpezas: number; cancelQueries: () => Promise<void>; clear: () => void };
function queryClientFalso(): QueryClientFalso {
  const qc: QueryClientFalso = {
    limpezas: 0,
    cancelQueries: async () => undefined,
    clear: () => void qc.limpezas++,
  };
  return qc;
}

function prepararSupabase(
  usuario: UsuarioFalso | null,
  rpc: EstadoSupabase["rpc"] = async () => ({ data: true, error: null }),
) {
  esquecerAcessoAprovado();
  global.__supabase = {
    nivel: "aal1",
    rpcs: [],
    saidas: 0,
    validacoes: 0,
    rpc,
    getUser: async () => ({ data: { user: usuario }, error: usuario ? null : { message: "x" } }),
  };
}

test("rotas protegidas: não renderizam no servidor", () => {
  assert.equal(RotaProtegida.options.ssr, false);
});

test("rotas protegidas: sem sessão vão para o login sem consultar dados", async () => {
  prepararSupabase(null);
  await assert.rejects(
    RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }),
    (r: { options?: { to?: string } }) => r.options?.to === "/auth",
  );
  assert.deepEqual(global.__supabase.rpcs, []);
});

test("rotas protegidas: conta fora da lista é desconectada e volta ao login", async () => {
  prepararSupabase({ id: "intruso" }, async () => ({ data: false, error: null }));
  const qc = queryClientFalso();
  await assert.rejects(
    RotaProtegida.options.beforeLoad({ context: { queryClient: qc } }),
    (r: { options?: { href?: string } }) => r.options?.href === "/auth?acesso=negado",
  );
  assert.deepEqual(global.__supabase.rpcs, ["nodus_usuario_autorizado"]);
  assert.equal(global.__supabase.saidas, 1);
  assert.ok(qc.limpezas >= 1);
});

test("rotas protegidas: banco sem a configuração de acesso também nega", async () => {
  prepararSupabase({ id: "dono" }, async () => ({ data: null, error: { code: "PGRST202" } }));
  await assert.rejects(
    RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }),
    (r: { options?: { href?: string } }) => r.options?.href === "/auth?acesso=nao_configurado",
  );
});

test("rotas protegidas: falha de rede mostra erro e não libera nem desconecta", async () => {
  prepararSupabase({ id: "dono" }, async () => {
    throw new TypeError("fetch failed");
  });
  await assert.rejects(
    RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }),
    /Não foi possível validar seu acesso/,
  );
  assert.equal(global.__supabase.saidas, 0);
});

test("rotas protegidas: conta autorizada entra", async () => {
  prepararSupabase({ id: "dono" });
  const contexto = (await RotaProtegida.options.beforeLoad({
    context: { queryClient: queryClientFalso() },
  })) as { user: { id: string } };
  assert.equal(contexto.user.id, "dono");
});

// Troca de abas (10/12/2026): cada troca de tela esperava getUser + RPC de
// acesso, em sequência, antes de mostrar a página nova.
test("rotas protegidas: troca de tela usa o acesso aprovado há pouco", async () => {
  prepararSupabase({ id: "dono" });
  const entrar = () =>
    RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }) as Promise<{
      user: { id: string };
    }>;
  for (let vez = 0; vez < 3; vez++) assert.equal((await entrar()).user.id, "dono");
  assert.equal(global.__supabase.validacoes, 1);
  assert.deepEqual(global.__supabase.rpcs, ["nodus_usuario_autorizado"]);
});

test("rotas protegidas: outra conta ou aprovação vencida passam pela checagem completa", async () => {
  prepararSupabase({ id: "outro" }, async () => ({ data: false, error: null }));
  lembrarAcessoAprovado("dono");
  await assert.rejects(
    RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }),
    (r: { options?: { href?: string } }) => r.options?.href === "/auth?acesso=negado",
  );
  assert.equal(global.__supabase.validacoes, 1);
  assert.equal(acessoAprovadoRecente("dono"), false);

  prepararSupabase({ id: "dono" });
  lembrarAcessoAprovado("dono", Date.now() - VALIDADE_ACESSO_MS - 1);
  await RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } });
  assert.equal(global.__supabase.validacoes, 1);
});

test("rotas protegidas: recusa e falha de rede nunca ficam lembradas", async () => {
  prepararSupabase({ id: "dono" }, async () => ({ data: false, error: null }));
  await assert.rejects(
    RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }),
  );
  assert.equal(acessoAprovadoRecente("dono"), false);
  prepararSupabase({ id: "dono" }, async () => {
    throw new TypeError("fetch failed");
  });
  await assert.rejects(
    RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }),
  );
  assert.equal(acessoAprovadoRecente("dono"), false);
});

test("aprovação de acesso dura 5 minutos e vale só para a mesma conta", () => {
  esquecerAcessoAprovado();
  lembrarAcessoAprovado("dono", 1_000);
  assert.equal(acessoAprovadoRecente("dono", 1_000 + VALIDADE_ACESSO_MS - 1), true);
  assert.equal(acessoAprovadoRecente("dono", 1_000 + VALIDADE_ACESSO_MS), false);
  assert.equal(acessoAprovadoRecente("outro", 1_001), false);
  esquecerAcessoAprovado();
  assert.equal(acessoAprovadoRecente("dono", 1_001), false);
});

test("sair da conta ou trocar de conta apaga a aprovação lembrada", async () => {
  const rota = await ler("src/routes/_authenticated/route.tsx");
  const encerrar = rota.slice(rota.indexOf("const encerrar = () =>"));
  assert.match(encerrar.slice(0, encerrar.indexOf("};")), /esquecerAcessoAprovado\(\)/);
});

const COM_AUTENTICADOR = {
  id: "dono",
  factors: [{ factor_type: "totp", status: "verified" }],
};

test("segundo fator: sessão só com a senha volta ao login sem sair nem consultar a lista", async () => {
  for (const nivel of ["aal1", null]) {
    prepararSupabase(COM_AUTENTICADOR);
    global.__supabase.nivel = nivel;
    // Nem a aprovação lembrada dispensa o código.
    lembrarAcessoAprovado("dono");
    await assert.rejects(
      RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } }),
      (r: { options?: { to?: string; href?: string } }) => r.options?.to === "/auth",
    );
    assert.deepEqual(global.__supabase.rpcs, []);
    assert.equal(global.__supabase.saidas, 0);
    assert.equal(acessoAprovadoRecente("dono"), false);
  }
});

test("segundo fator: sessão com o código entra", async () => {
  prepararSupabase(COM_AUTENTICADOR);
  global.__supabase.nivel = "aal2";
  const contexto = (await RotaProtegida.options.beforeLoad({
    context: { queryClient: queryClientFalso() },
  })) as { user: { id: string } };
  assert.equal(contexto.user.id, "dono");
});

test("segundo fator: conta sem autenticador confirmado não depende do nível da sessão", async () => {
  prepararSupabase({ id: "dono", factors: [{ factor_type: "totp", status: "unverified" }] });
  global.__supabase.nivel = null;
  await RotaProtegida.options.beforeLoad({ context: { queryClient: queryClientFalso() } });
  assert.deepEqual(global.__supabase.rpcs, ["nodus_usuario_autorizado"]);
});

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

test("server functions: todas exigem o middleware de autenticação e acesso", async () => {
  const fontes = (await arquivos("src")).filter((c) => !c.endsWith("routeTree.gen.ts"));
  let total = 0;
  for (const caminho of fontes) {
    const codigo = await ler(caminho);
    const funcoes = codigo.match(/createServerFn\([^)]*\)[\s\S]{0,80}/g) ?? [];
    for (const trecho of funcoes) {
      total++;
      assert.match(trecho, /\.middleware\(\[requireSupabaseAuth\]\)/, caminho);
    }
    // Nenhuma rota de API (server route) pública.
    assert.doesNotMatch(codigo, /createServerFileRoute|server:\s*\{\s*handlers/, caminho);
  }
  assert.ok(total >= 3, "esperava as server functions de busca de imagem");
  const middleware = await ler("src/integrations/supabase/auth-middleware.ts");
  assert.match(middleware, /verificarAcesso\(\(\) => supabase\.rpc\(RPC_ACESSO\)\)/);
});

// O cliente administrativo (service role, ignora RLS) foi removido: sem ele,
// nenhum código do app consegue passar por cima da conta única.
test("server functions: service role não existe no código do app", async () => {
  for (const caminho of await arquivos("src")) {
    assert.doesNotMatch(await ler(caminho), /supabaseAdmin|SERVICE_ROLE/, caminho);
  }
});

// ---------------------------------------------------------------------------
// Banco: migração de acesso restrito
// ---------------------------------------------------------------------------

test("banco: migração restringe todas as tabelas, bloqueia cadastro e não expõe a lista", async () => {
  const sql = await ler("supabase/migrations/20261208190000_acesso_restrito_conta_unica.sql");
  const normal = sql.replace(/\s+/g, " ").toLowerCase();
  // Lista fora da API e sem acesso dos papéis públicos.
  assert.match(normal, /create table if not exists private\.usuarios_autorizados/);
  assert.match(normal, /revoke all on schema private from public, anon, authenticated/);
  assert.match(
    normal,
    /revoke all on table private\.usuarios_autorizados from public, anon, authenticated/,
  );
  assert.match(normal, /alter table private\.usuarios_autorizados enable row level security/);
  assert.match(normal, /alter table private\.cadastros_permitidos enable row level security/);
  // Função de acesso: definer com search_path vazio, só para autenticados.
  assert.match(
    normal,
    /function public\.nodus_usuario_autorizado\(\) returns boolean language sql stable security definer set search_path = ''/,
  );
  assert.match(
    normal,
    /revoke all on function public\.nodus_usuario_autorizado\(\) from public, anon/,
  );
  assert.match(
    normal,
    /grant execute on function public\.nodus_usuario_autorizado\(\) to authenticated/,
  );
  // Política restritiva aplicada a toda tabela com RLS.
  assert.match(normal, /as restrictive for all to authenticated/);
  assert.match(
    normal,
    /where n\.nspname = 'public' and c\.relkind in \('r', 'p'\) and c\.relrowsecurity/,
  );
  // Anônimo sem tabelas e cadastro bloqueado no banco.
  assert.match(normal, /revoke all on all tables in schema public from anon/);
  assert.match(
    normal,
    /before insert on auth\.users for each row execute function private\.bloquear_novas_contas\(\)/,
  );
  assert.match(normal, /raise exception 'cadastro desativado no nódus'/);
  // Nada concedido ao anônimo e nenhum e-mail no repositório público.
  assert.doesNotMatch(normal, /grant [^;]* to anon/);
  assert.doesNotMatch(normal, /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/);
});

test("banco: tabelas do app estão todas com RLS por usuário nas migrações", async () => {
  const pasta = "supabase/migrations";
  const sql = (
    await Promise.all((await readdir(new URL(pasta, raiz))).map((nome) => ler(`${pasta}/${nome}`)))
  )
    .join("\n")
    .toLowerCase();
  const tabelas = [...sql.matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map(
    (m) => m[1],
  );
  assert.ok(tabelas.length >= 5);
  for (const tabela of tabelas) {
    assert.match(
      sql,
      new RegExp(`alter table public\\.${tabela} enable row level security`),
      tabela,
    );
  }
});

test("expiração da sessão: prazo longo não estoura o setTimeout e derruba o login na hora", async () => {
  const { atrasoAteExpirar } = await import("../src/shared/acesso.ts");
  const agora = Date.UTC(2026, 11, 9);
  assert.equal(atrasoAteExpirar(agora / 1000 + 3600, agora), 3_600_000);
  assert.equal(atrasoAteExpirar(agora / 1000 - 10, agora), 0);
  // 60 dias passa do limite do setTimeout (2^31 - 1 ms): antes virava 1 ms.
  assert.equal(atrasoAteExpirar(agora / 1000 + 60 * 86400, agora), 2 ** 31 - 1);
});
