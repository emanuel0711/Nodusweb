import type { Page, Route } from "@playwright/test";

/**
 * Supabase simulado para os testes de interface: sessão de um único usuário
 * autorizado, catálogo em memória e registro do que o app gravou. Qualquer
 * pedido a um Supabase real é bloqueado e falha o teste.
 */
export const USUARIO_ID = "00000000-0000-4000-8000-000000000001";
const URL_FALSA = "https://mock.supabase.co";

export interface ProdutoFalso {
  id: string;
  internal_code: string | null;
  promotion_code?: string | null;
  ean: string | null;
  additional_eans?: string[];
  description: string;
  unit: string | null;
  unit_price: number | null;
  cost: number | null;
  category: string | null;
  image_url?: string | null;
  image_status?: string;
  stock_quantity?: number | null;
}

/** Tabelas da conta guardadas pelo Supabase falso (compartilháveis entre navegadores). */
export interface BancoFalso {
  rascunho: { payload: Record<string, unknown>; revision: number } | null;
  /** "tipo|chave" -> valor */
  memorias: Map<string, unknown>;
}

export function criarBancoFalso(): BancoFalso {
  return { rascunho: null, memorias: new Map() };
}

type NivelSessao = "aal1" | "aal2";

export interface FatorFalso {
  id: string;
  friendly_name: string;
  factor_type: "totp";
  status: "verified" | "unverified";
  created_at: string;
  updated_at: string;
}

/** Conta do Supabase Auth: autenticadores e o que o app pediu. */
export interface ContaFalsa {
  fatores: FatorFalso[];
  /** Senhas novas aceitas em `updateUser`. */
  senhasNovas: string[];
  /** Quantas vezes o app consultou a lista de acesso. */
  consultasAcesso: number;
  /** Simula o Auth fora do ar ao ler o usuário. */
  foraDoAr: boolean;
}

/** Único código aceito pelo autenticador falso. */
export const CODIGO_CERTO = "123456";
export const SEGREDO_FALSO = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

export function fatorFalso(nome: string, status: FatorFalso["status"] = "verified"): FatorFalso {
  return {
    id: crypto.randomUUID(),
    friendly_name: nome,
    factor_type: "totp",
    status,
    created_at: "2026-12-01T12:00:00Z",
    updated_at: "2026-12-01T12:00:00Z",
  };
}

export interface SupabaseFalso {
  conta: ContaFalsa;
  /** Rascunho e memórias na conta. */
  banco: BancoFalso;
  /** Linhas inseridas em `offer_runs` (histórico de planilhas processadas). */
  execucoes: Record<string, unknown>[];
  /** Escolhas de códigos enviadas para `save_offer_match_memory`. */
  escolhasDeCodigos: Record<string, unknown>[];
  /** Pedidos a hosts do Supabase que não são o falso (devem ficar vazios). */
  bloqueados: string[];
  /** Linhas de image_candidates em memória. */
  candidatosImagem: Record<string, unknown>[];
  /** Escritas em products e image_candidates, na ordem (método, tabela, filtros, corpo). */
  escritasImagem: Array<{
    metodo: string;
    tabela: string;
    filtros: Record<string, string>;
    corpo: unknown;
  }>;
  /** Query string de cada leitura de products (GET e HEAD), na ordem. */
  consultasProdutos: string[];
}

const usuario = {
  id: USUARIO_ID,
  aud: "authenticated",
  role: "authenticated",
  email: "teste@example.test",
  app_metadata: { provider: "email" },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

/** Token no formato JWT: o app lê o nível da sessão (`aal`) de dentro dele. */
export function tokenFalso(nivel: NivelSessao): string {
  const parte = (dados: object) => Buffer.from(JSON.stringify(dados)).toString("base64url");
  const agora = Math.floor(Date.now() / 1000);
  return [
    parte({ alg: "HS256", typ: "JWT" }),
    parte({ sub: USUARIO_ID, role: "authenticated", aal: nivel, iat: agora, exp: agora + 3600 }),
    parte({ assinatura: "falsa" }),
  ].join(".");
}

function nivelDoPedido(route: Route): NivelSessao {
  const token = route.request().headers()["authorization"]?.replace("Bearer ", "") ?? "";
  const corpo = Buffer.from(token.split(".")[1] ?? "", "base64url").toString();
  return (JSON.parse(corpo) as { aal: NivelSessao }).aal;
}

function sessao(nivel: NivelSessao, fatores: FatorFalso[]) {
  const expira = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: tokenFalso(nivel),
    refresh_token: "refresh-de-teste",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: expira,
    user: { ...usuario, factors: fatores },
  };
}

function json(route: Route, corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}) {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: {
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "content-range",
      ...cabecalhos,
    },
    body: JSON.stringify(corpo),
  });
}

export async function prepararSupabaseFalso(
  page: Page,
  {
    produtos,
    banco = criarBancoFalso(),
    fatores = [],
    conectado = true,
  }: {
    produtos: ProdutoFalso[];
    banco?: BancoFalso;
    fatores?: FatorFalso[];
    /** `false` começa na tela de login; `true`, com a sessão da senha já salva. */
    conectado?: boolean;
  },
): Promise<SupabaseFalso> {
  const conta: ContaFalsa = { fatores, senhasNovas: [], consultasAcesso: 0, foraDoAr: false };
  const estado: SupabaseFalso = {
    conta,
    banco,
    execucoes: [],
    escolhasDeCodigos: [],
    bloqueados: [],
    candidatosImagem: [],
    escritasImagem: [],
    consultasProdutos: [],
  };
  const catalogo = produtos.map((produto) => ({
    promotion_code: null,
    additional_eans: [],
    image_url: null,
    image_status: "pending",
    image_last_checked_at: null,
    stock_quantity: null,
    stock_updated_at: null,
    updated_at: "2026-12-01T00:00:00Z",
    ...produto,
  }));

  // Sessão já salva, como depois de um login.
  if (conectado)
    await page.addInitScript(([chave, valor]) => window.localStorage.setItem(chave, valor), [
      "sb-mock-auth-token",
      JSON.stringify(sessao("aal1", fatores)),
    ] as const);

  await page.route(/^https:\/\/[^/]*supabase\.co\//, (route) => {
    const url = route.request().url();
    if (url.startsWith(URL_FALSA)) return route.fallback();
    estado.bloqueados.push(url);
    return route.abort("blockedbyclient");
  });

  await page.route(`${URL_FALSA}/**`, async (route) => {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const caminho = url.pathname;
    const metodo = pedido.method();
    if (metodo === "OPTIONS") return json(route, {});

    if (caminho === "/auth/v1/user") return rotaUsuario(route, conta);
    if (caminho === "/auth/v1/token") return json(route, sessao("aal1", conta.fatores));
    if (caminho.startsWith("/auth/v1/factors")) return rotaFatores(route, caminho, conta);
    if (caminho === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (caminho === "/rest/v1/rpc/nodus_usuario_autorizado") {
      conta.consultasAcesso++;
      return json(route, true);
    }
    if (caminho === "/rest/v1/rpc/save_offer_match_memory") {
      estado.escolhasDeCodigos.push(pedido.postDataJSON() as Record<string, unknown>);
      return json(route, new Date().toISOString());
    }
    if (caminho === "/rest/v1/products" && metodo === "GET" && filtroIgual(url, "id")) {
      const linhas = catalogo.filter((produto) => produto.id === filtroIgual(url, "id"));
      return responderLinhas(route, linhas);
    }
    if (caminho === "/rest/v1/products" && metodo === "PATCH") {
      const corpo = pedido.postDataJSON() as Record<string, unknown>;
      estado.escritasImagem.push({
        metodo,
        tabela: "products",
        filtros: filtrosDe(url),
        corpo,
      });
      const linhas = catalogo.filter((produto) => produto.id === filtroIgual(url, "id"));
      for (const produto of linhas) Object.assign(produto, corpo);
      return json(route, linhas);
    }
    if (caminho === "/rest/v1/products" && metodo === "DELETE") {
      estado.escritasImagem.push({
        metodo,
        tabela: "products",
        filtros: filtrosDe(url),
        corpo: null,
      });
      // Exclusão de um produto pelo id some do catálogo, como no banco.
      const id = filtroIgual(url, "id");
      if (id)
        catalogo.splice(0, catalogo.length, ...catalogo.filter((produto) => produto.id !== id));
      return json(route, []);
    }
    if (caminho === "/rest/v1/image_candidates") {
      return rotaCandidatos(route, url, estado);
    }
    if (caminho === "/rest/v1/products" && (metodo === "GET" || metodo === "HEAD")) {
      estado.consultasProdutos.push(url.search);
      const filtrados = catalogo.filter((produto) => atendeFiltros(produto, url));
      const inicio = Number(url.searchParams.get("offset") ?? 0);
      const limite = Number(url.searchParams.get("limit") ?? filtrados.length);
      const pagina = filtrados.slice(inicio, inicio + limite);
      const fim = inicio + Math.max(pagina.length - 1, 0);
      const intervalo = filtrados.length
        ? `${inicio}-${fim}/${filtrados.length}`
        : `*/${filtrados.length}`;
      if (metodo === "HEAD")
        return route.fulfill({
          status: 200,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-expose-headers": "content-range",
            "content-range": intervalo,
          },
        });
      return json(route, pagina, 200, { "content-range": intervalo });
    }
    if (caminho === "/rest/v1/offer_runs" && metodo === "POST") {
      const corpo = pedido.postDataJSON() as Record<string, unknown> | Record<string, unknown>[];
      estado.execucoes.push(...(Array.isArray(corpo) ? corpo : [corpo]));
      return json(route, null, 201);
    }
    if (caminho === "/rest/v1/offer_drafts") return rotaRascunho(route, url, banco);
    if (caminho === "/rest/v1/offer_memories") return rotaMemorias(route, url, banco);
    if (caminho.startsWith("/rest/v1/rpc/") && /memorias_ofertas$/.test(caminho))
      return json(route, 0);
    if (caminho.startsWith("/rest/v1/")) return json(route, [], 200, { "content-range": "*/0" });
    return json(route, {});
  });

  return estado;
}

function erroAuth(route: Route, status: number, codigo: string) {
  return json(route, { code: status, error_code: codigo, msg: codigo }, status);
}

const temFatorConfirmado = (conta: ContaFalsa) =>
  conta.fatores.some((fator) => fator.status === "verified");

/** `/user`: com autenticador confirmado, trocar a senha exige `aal2`, como no Supabase. */
function rotaUsuario(route: Route, conta: ContaFalsa) {
  if (conta.foraDoAr) return erroAuth(route, 500, "unexpected_failure");
  if (route.request().method() === "PUT") {
    if (temFatorConfirmado(conta) && nivelDoPedido(route) !== "aal2")
      return erroAuth(route, 401, "insufficient_aal");
    const { password } = route.request().postDataJSON() as { password: string };
    conta.senhasNovas.push(password);
  }
  return json(route, { ...usuario, factors: conta.fatores });
}

/** `/factors`: cadastro, desafio, verificação e remoção de autenticadores. */
function rotaFatores(route: Route, caminho: string, conta: ContaFalsa) {
  const pedido = route.request();
  const [, , , , id, acao] = caminho.split("/");
  if (!id) {
    const { friendly_name: nome } = pedido.postDataJSON() as { friendly_name: string };
    if (conta.fatores.some((fator) => fator.friendly_name === nome))
      return erroAuth(route, 422, "mfa_factor_name_conflict");
    if (temFatorConfirmado(conta) && nivelDoPedido(route) !== "aal2")
      return erroAuth(route, 403, "insufficient_aal");
    const fator = fatorFalso(nome, "unverified");
    conta.fatores = [...conta.fatores, fator];
    return json(route, {
      id: fator.id,
      type: "totp",
      friendly_name: nome,
      totp: {
        qr_code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 3"><path d="M0 0h1v1H0zM2 0h1v1H2zM1 1h1v1H1zM0 2h1v1H0z"/></svg>`,
        secret: SEGREDO_FALSO,
        uri: `otpauth://totp/Nodus?secret=${SEGREDO_FALSO}`,
      },
    });
  }
  const fator = conta.fatores.find((item) => item.id === id);
  if (!fator) return erroAuth(route, 404, "mfa_factor_not_found");
  if (acao === "challenge")
    return json(route, { id: crypto.randomUUID(), type: "totp", expires_at: 0 });
  if (acao === "verify") {
    const { code } = pedido.postDataJSON() as { code: string };
    if (code !== CODIGO_CERTO) return erroAuth(route, 422, "mfa_verification_failed");
    fator.status = "verified";
    conta.fatores = conta.fatores.filter((item) => item.status === "verified");
    return json(route, sessao("aal2", conta.fatores));
  }
  if (fator.status === "verified" && nivelDoPedido(route) !== "aal2")
    return erroAuth(route, 422, "insufficient_aal");
  conta.fatores = conta.fatores.filter((item) => item !== fator);
  return json(route, { id });
}

function filtrosDe(url: URL): Record<string, string> {
  const filtros: Record<string, string> = {};
  for (const [chave, valor] of url.searchParams) if (chave !== "select") filtros[chave] = valor;
  return filtros;
}

/** Responde lista ou objeto único (`.single()` / `.maybeSingle()`), como o PostgREST. */
function responderLinhas(route: Route, linhas: unknown[]) {
  const objeto = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
  if (!objeto) return json(route, linhas);
  return linhas.length === 1
    ? json(route, linhas[0])
    : json(route, { code: "PGRST116", message: `${linhas.length} rows` }, 406);
}

async function rotaCandidatos(route: Route, url: URL, estado: SupabaseFalso) {
  const pedido = route.request();
  const metodo = pedido.method();
  const confere = (linha: Record<string, unknown>) =>
    ["id", "product_id", "url", "status"].every((coluna) => {
      const valor = url.searchParams.get(coluna);
      if (!valor) return true;
      if (valor.startsWith("eq.")) return String(linha[coluna]) === valor.slice(3);
      if (valor.startsWith("neq.")) return String(linha[coluna]) !== valor.slice(4);
      if (valor.startsWith("in.")) return filtroLista(url, coluna).includes(String(linha[coluna]));
      return true;
    });
  if (metodo === "GET") return responderLinhas(route, estado.candidatosImagem.filter(confere));
  const corpo = metodo === "DELETE" ? null : pedido.postDataJSON();
  estado.escritasImagem.push({
    metodo,
    tabela: "image_candidates",
    filtros: filtrosDe(url),
    corpo,
  });
  if (metodo === "POST") {
    const linhas = (Array.isArray(corpo) ? corpo : [corpo]) as Record<string, unknown>[];
    for (const linha of linhas)
      estado.candidatosImagem.push({ id: `c-${estado.candidatosImagem.length + 1}`, ...linha });
    return json(route, null, 201);
  }
  const alvo = estado.candidatosImagem.filter(confere);
  if (metodo === "PATCH") {
    for (const linha of alvo) Object.assign(linha, corpo as Record<string, unknown>);
    return json(
      route,
      alvo.map((linha) => ({ id: linha["id"] })),
    );
  }
  if (metodo === "DELETE") {
    estado.candidatosImagem = estado.candidatosImagem.filter((linha) => !alvo.includes(linha));
    return json(route, []);
  }
  return json(route, []);
}

/** Divide por vírgulas fora de aspas e de parênteses. */
function dividirCondicoes(texto: string): string[] {
  const partes: string[] = [];
  let atual = "";
  let aspas = false;
  let nivel = 0;
  for (const ch of texto) {
    if (ch === '"') aspas = !aspas;
    else if (!aspas && ch === "(") nivel++;
    else if (!aspas && ch === ")") nivel--;
    if (ch === "," && !aspas && nivel === 0) {
      partes.push(atual);
      atual = "";
    } else atual += ch;
  }
  if (atual) partes.push(atual);
  return partes;
}

function semAspas(valor: string): string {
  return valor.startsWith('"') && valor.endsWith('"') ? valor.slice(1, -1) : valor;
}

/** Avalia `op.valor` do PostgREST (subconjunto usado pelo app) contra um valor da linha. */
function confereOperador(valorLinha: unknown, expressao: string): boolean {
  const negado = expressao.startsWith("not.");
  const expr = negado ? expressao.slice(4) : expressao;
  const ponto = expr.indexOf(".");
  const op = expr.slice(0, ponto);
  const valor = semAspas(expr.slice(ponto + 1));
  let ok: boolean;
  if (op === "is") ok = valor === "null" ? valorLinha == null : String(valorLinha) === valor;
  else if (op === "eq") ok = String(valorLinha) === valor;
  else if (op === "neq") ok = String(valorLinha) !== valor;
  else if (op === "lt") ok = valorLinha != null && String(valorLinha) < valor;
  else if (op === "gte") ok = valorLinha != null && String(valorLinha) >= valor;
  else if (op === "in")
    ok = dividirCondicoes(valor.replace(/^\(|\)$/g, ""))
      .map(semAspas)
      .includes(String(valorLinha));
  else if (op === "imatch")
    ok = valorLinha != null && new RegExp(valor, "i").test(String(valorLinha));
  else if (op === "ilike") {
    const padrao = valor.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
    ok = valorLinha != null && new RegExp(`^${padrao}$`, "i").test(String(valorLinha));
  } else if (op === "cs")
    ok =
      Array.isArray(valorLinha) &&
      valor
        .replace(/^\{|\}$/g, "")
        .split(",")
        .every((item) => (valorLinha as unknown[]).map(String).includes(item));
  else ok = true;
  return negado ? !ok : ok;
}

/** Filtros de coluna e `or=(...)` de uma leitura de products. */
function atendeFiltros(linha: Record<string, unknown>, url: URL): boolean {
  for (const [chave, valor] of url.searchParams) {
    if (["select", "order", "offset", "limit"].includes(chave)) continue;
    if (chave === "or") {
      const condicoes = dividirCondicoes(valor.replace(/^\(|\)$/g, ""));
      const algum = condicoes.some((condicao) => {
        const ponto = condicao.indexOf(".");
        return confereOperador(linha[condicao.slice(0, ponto)], condicao.slice(ponto + 1));
      });
      if (!algum) return false;
    } else if (!confereOperador(linha[chave], valor)) return false;
  }
  return true;
}

/** Valor de um filtro PostgREST simples (`eq.3`). */
function filtroIgual(url: URL, coluna: string): string | null {
  const valor = url.searchParams.get(coluna);
  return valor?.startsWith("eq.") ? valor.slice(3) : null;
}

/** Lista de um filtro `in.("A","B")`. */
function filtroLista(url: URL, coluna: string): string[] {
  const valor = url.searchParams.get(coluna);
  if (!valor?.startsWith("in.(")) return [];
  const itens = valor.slice(4, -1).match(/"(?:[^"\\]|\\.)*"|[^,]+/g) ?? [];
  return itens.map((item) =>
    item.startsWith('"') ? (JSON.parse(item) as string) : decodeURIComponent(item),
  );
}

async function rotaRascunho(route: Route, url: URL, banco: BancoFalso) {
  const pedido = route.request();
  const metodo = pedido.method();
  const atual = banco.rascunho;
  if (metodo === "GET") {
    const linhas = atual ? [{ payload: atual.payload, revision: atual.revision }] : [];
    if ((pedido.headers()["accept"] ?? "").includes("vnd.pgrst.object")) {
      return linhas.length
        ? json(route, linhas[0])
        : json(route, { code: "PGRST116", message: "0 rows" }, 406);
    }
    return json(route, linhas);
  }
  if (metodo === "POST") {
    if (atual) return json(route, { code: "23505", message: "duplicate key" }, 409);
    const corpo = pedido.postDataJSON() as Record<string, unknown> | Record<string, unknown>[];
    const linha = (Array.isArray(corpo) ? corpo[0] : corpo) as Record<string, unknown>;
    banco.rascunho = {
      payload: linha["payload"] as Record<string, unknown>,
      revision: Number(linha["revision"] ?? 1),
    };
    return json(route, [{ revision: banco.rascunho.revision }], 201);
  }
  const revisao = Number(filtroIgual(url, "revision"));
  const confere = atual !== null && atual.revision === revisao;
  if (metodo === "PATCH") {
    if (!confere) return json(route, []);
    const corpo = pedido.postDataJSON() as Record<string, unknown>;
    banco.rascunho = {
      payload: corpo["payload"] as Record<string, unknown>,
      revision: Number(corpo["revision"]),
    };
    return json(route, [{ revision: banco.rascunho.revision }]);
  }
  if (metodo === "DELETE") {
    if (!confere) return json(route, []);
    banco.rascunho = null;
    return json(route, [{ revision: revisao }]);
  }
  return json(route, []);
}

async function rotaMemorias(route: Route, url: URL, banco: BancoFalso) {
  const pedido = route.request();
  const metodo = pedido.method();
  if (metodo === "GET") {
    const linhas = [...banco.memorias].map(([id, value]) => {
      const [kind, ...resto] = id.split("|");
      return { kind, offer_key: resto.join("|"), value };
    });
    const inicio = Number(url.searchParams.get("offset") ?? 0);
    const limite = Number(url.searchParams.get("limit") ?? linhas.length);
    const pagina = linhas.slice(inicio, inicio + limite);
    const fim = inicio + Math.max(pagina.length - 1, 0);
    return json(route, pagina, 200, {
      "content-range": linhas.length ? `${inicio}-${fim}/${linhas.length}` : "*/0",
    });
  }
  if (metodo === "POST") {
    const corpo = pedido.postDataJSON() as Record<string, unknown>[];
    for (const linha of Array.isArray(corpo) ? corpo : [corpo])
      banco.memorias.set(`${String(linha["kind"])}|${String(linha["offer_key"])}`, linha["value"]);
    return json(route, null, 201);
  }
  if (metodo === "DELETE") {
    const tipo = filtroIgual(url, "kind");
    for (const chave of filtroLista(url, "offer_key")) banco.memorias.delete(`${tipo}|${chave}`);
    return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
  }
  return json(route, []);
}
