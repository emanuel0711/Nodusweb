import { expect, test } from "@playwright/test";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";

/** Barra inferior do celular: todos os itens numa linha só, sem cobrir o conteúdo. */
let supabase: SupabaseFalso;

for (const largura of [390, 600, 820]) {
  test(`barra inferior em uma linha a ${largura}px`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 844 });
    supabase = await prepararSupabaseFalso(page, { produtos: [] });
    await page.goto("/painel");
    const barra = page.getByRole("navigation", { name: "Navegação móvel" });
    await expect(barra.getByRole("link", { name: "Reativação" })).toBeVisible();

    const topos = await barra
      .locator(":scope > *")
      .evaluateAll((itens) =>
        itens
          .filter((item) => getComputedStyle(item).display !== "none")
          .map((item) => Math.round(item.getBoundingClientRect().top)),
      );
    expect(new Set(topos).size).toBe(1);

    // A barra flutua 8px acima do fim da janela e o último atalho do painel aparece acima dela.
    const caixa = await barra.boundingBox();
    expect(caixa && Math.round(caixa.y + caixa.height)).toBe(844 - 8);
    const atalho = page.getByRole("link", { name: "Gerenciar catálogo" });
    await expect
      .poll(() =>
        atalho.evaluate((el) => {
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
          return el.getBoundingClientRect().bottom;
        }),
      )
      .toBeLessThanOrEqual(caixa!.y);
    expect(supabase.bloqueados).toEqual([]);
  });
}
