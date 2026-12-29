import { createHash } from "node:crypto";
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
  stock_updated_at?: string | null;
  updated_at?: string;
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

export interface SupabaseFalso {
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
  /** Pedidos às funções de leitura do catálogo, um por página, na ordem. */
  chamadasFuncoesCatalogo: Array<{ funcao: FuncaoCatalogo; inicio: number }>;
  /** Linhas de products em memória: mudar aqui simula uma alteração feita em outro computador. */
  catalogo: ProdutoFalso[];
}

export type FuncaoCatalogo = "resumo_categorias_catalogo" | "conflitos_catalogo";

/** Linhas que o PostgREST devolve no máximo por pedido. */
const MAXIMO_LINHAS = 1000;

/** Colunas que o app carrega: a assinatura da categoria muda com qualquer uma delas. */
const COLUNAS_DA_ASSINATURA = [
  "id",
  "updated_at",
  "internal_code",
  "promotion_code",
  "ean",
  "additional_eans",
  "description",
  "unit",
  "unit_price",
  "category",
  "image_url",
  "cost",
  "stock_quantity",
  "stock_updated_at",
] as const satisfies ReadonlyArray<keyof ProdutoFalso>;

function agruparPor<T>(linhas: T[], chaveDe: (linha: T) => string): T[][] {
  const grupos = new Map<string, T[]>();
  for (const linha of linhas) {
    const chave = chaveDe(linha);
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(linha);
    else grupos.set(chave, [linha]);
  }
  return [...grupos.values()];
}

const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** `resumo_categorias_catalogo()`: total e assinatura por categoria, sem categoria no fim. */
function resumirCategorias(catalogo: ProdutoFalso[]) {
  return agruparPor(catalogo, ({ category }) => JSON.stringify(category))
    .map((produtos) => {
      const linhas = produtos.map((produto) =>
        JSON.stringify(COLUNAS_DA_ASSINATURA.map((coluna) => produto[coluna] ?? null)),
      );
      return {
        categoria: produtos[0]!.category,
        total: produtos.length,
        assinatura: createHash("md5").update(linhas.sort().join("\n")).digest("hex"),
      };
    })
    .sort((a, b) =>
      a.categoria === null ? 1 : b.categoria === null ? -1 : comparar(a.categoria, b.categoria),
    );
}

/**
 * `conflitos_catalogo()`: ignora espaços e pontuação de propósito. O contrato
 * deixa o banco agrupar mais do que a tela, que refaz o agrupamento exato.
 */
function listarConflitos(catalogo: ProdutoFalso[]): ProdutoFalso[] {
  const descricaoAmpla = (texto: string) =>
    texto
      .normalize("NFD")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  return agruparPor(catalogo, ({ category, description }) =>
    JSON.stringify([category, descricaoAmpla(description)]),
  )
    .filter((produtos) => {
      const dados = produtos.map((produto) =>
        JSON.stringify([
          produto.internal_code,
          produto.unit,
          produto.unit_price,
          produto.cost,
          produto.stock_quantity ?? null,
        ]),
      );
      return new Set(dados).size > 1;
    })
    .flat()
    .sort((a, b) => comparar(a.description, b.description) || comparar(a.id, b.id));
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

function sessao() {
  const expira = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: "token-de-teste",
    refresh_token: "refresh-de-teste",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: expira,
    user: usuario,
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
  { produtos, banco = criarBancoFalso() }: { produtos: ProdutoFalso[]; banco?: BancoFalso },
): Promise<SupabaseFalso> {
  const estado: SupabaseFalso = {
    banco,
    execucoes: [],
    escolhasDeCodigos: [],
    bloqueados: [],
    candidatosImagem: [],
    escritasImagem: [],
    consultasProdutos: [],
    chamadasFuncoesCatalogo: [],
    catalogo: [],
  };
  const catalogo = estado.catalogo;
  const completos = produtos.map((produto) => ({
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
  for (const produto of completos) catalogo.push(produto);

  // Sessão já salva, como depois de um login.
  await page.addInitScript(([chave, valor]) => window.localStorage.setItem(chave, valor), [
    "sb-mock-auth-token",
    JSON.stringify(sessao()),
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

    if (caminho === "/auth/v1/user") return json(route, usuario);
    if (caminho === "/auth/v1/token") return json(route, sessao());
    if (caminho === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (caminho === "/rest/v1/rpc/nodus_usuario_autorizado") return json(route, true);
    if (caminho === "/rest/v1/rpc/save_offer_match_memory") {
      estado.escolhasDeCodigos.push(pedido.postDataJSON() as Record<string, unknown>);
      return json(route, new Date().toISOString());
    }
    const funcao = caminho.replace("/rest/v1/rpc/", "");
    if (funcao === "resumo_categorias_catalogo" || funcao === "conflitos_catalogo") {
      const linhas: object[] =
        funcao === "conflitos_catalogo" ? listarConflitos(catalogo) : resumirCategorias(catalogo);
      const { pagina, inicio, intervalo } = recortarPagina(linhas, url, MAXIMO_LINHAS);
      estado.chamadasFuncoesCatalogo.push({ funcao, inicio });
      return json(route, pagina, 200, { "content-range": intervalo });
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
      const filtrados = catalogo.filter((produto) => atendeFiltros({ ...produto }, url));
      const { pagina, intervalo } = recortarPagina(filtrados, url);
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

/** Página pedida por `offset`/`limit` e o `content-range` com o total, como no PostgREST. */
function recortarPagina<T>(linhas: T[], url: URL, maximo = Infinity) {
  const inicio = Number(url.searchParams.get("offset") ?? 0);
  const limite = Math.min(Number(url.searchParams.get("limit") ?? linhas.length), maximo);
  const pagina = linhas.slice(inicio, inicio + limite);
  const fim = inicio + Math.max(pagina.length - 1, 0);
  const intervalo = linhas.length ? `${inicio}-${fim}/${linhas.length}` : "*/0";
  return { pagina, inicio, intervalo };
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
    const { pagina, intervalo } = recortarPagina(linhas, url);
    return json(route, pagina, 200, { "content-range": intervalo });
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
