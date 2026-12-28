import type { Page, Route } from "@playwright/test";

/** Segura respostas da rede até o teste liberar, sem depender de esperas fixas. */
export interface Portao {
  /** Quantos pedidos já chegaram ao portão. */
  chegaram: () => number;
  liberar: () => void;
}

/**
 * Segura os pedidos da rota que passam em `quando`. Depois de `liberar()`, cada
 * um segue para `responder` (por padrão, o Supabase falso).
 */
export async function segurar(
  page: Page,
  rota: string | RegExp,
  quando: (route: Route) => boolean,
  responder: (route: Route) => Promise<void> = (route) => route.fallback(),
): Promise<Portao> {
  let abrir = () => {};
  const aberto = new Promise<void>((resolver) => (abrir = resolver));
  let total = 0;
  await page.route(rota, async (route) => {
    if (!quando(route)) return route.fallback();
    total += 1;
    await aberto;
    // O app pode ter cancelado o pedido enquanto ele estava parado.
    await responder(route).catch(() => undefined);
  });
  return { chegaram: () => total, liberar: abrir };
}

/** Navega pelo menu lateral, dentro do app (sem recarregar a página). */
export function irPara(page: Page, nome: string) {
  return page.locator(".app-sidebar").getByRole("link", { name: nome, exact: true }).click();
}
