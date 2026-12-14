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
  stock_quantity?: number | null;
}

export interface SupabaseFalso {
  /** Linhas inseridas em `offer_runs` (histórico de planilhas processadas). */
  execucoes: Record<string, unknown>[];
  /** Escolhas de códigos enviadas para `save_offer_match_memory`. */
  memorias: Record<string, unknown>[];
  /** Pedidos a hosts do Supabase que não são o falso (devem ficar vazios). */
  bloqueados: string[];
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
    headers: { "access-control-allow-origin": "*", ...cabecalhos },
    body: JSON.stringify(corpo),
  });
}

export async function prepararSupabaseFalso(
  page: Page,
  { produtos }: { produtos: ProdutoFalso[] },
): Promise<SupabaseFalso> {
  const estado: SupabaseFalso = { execucoes: [], memorias: [], bloqueados: [] };
  const catalogo = produtos.map((produto) => ({
    promotion_code: null,
    additional_eans: [],
    image_url: null,
    stock_quantity: null,
    stock_updated_at: null,
    updated_at: "2026-12-01T00:00:00Z",
    ...produto,
  }));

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
      estado.memorias.push(pedido.postDataJSON() as Record<string, unknown>);
      return json(route, new Date().toISOString());
    }
    if (caminho === "/rest/v1/products" && metodo === "GET") {
      const inicio = Number(url.searchParams.get("offset") ?? 0);
      const limite = Number(url.searchParams.get("limit") ?? catalogo.length);
      const pagina = catalogo.slice(inicio, inicio + limite);
      const fim = inicio + Math.max(pagina.length - 1, 0);
      return json(route, pagina, 200, {
        "content-range": `${inicio}-${fim}/${catalogo.length}`,
      });
    }
    if (caminho === "/rest/v1/offer_runs" && metodo === "POST") {
      const corpo = pedido.postDataJSON() as Record<string, unknown> | Record<string, unknown>[];
      estado.execucoes.push(...(Array.isArray(corpo) ? corpo : [corpo]));
      return json(route, null, 201);
    }
    if (caminho.startsWith("/rest/v1/")) return json(route, [], 200, { "content-range": "*/0" });
    return json(route, {});
  });

  return estado;
}
