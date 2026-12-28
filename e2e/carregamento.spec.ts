import { expect, test, type Locator, type Page } from "@playwright/test";
import { CATALOGO } from "./apoio/dados";
import { prepararSupabaseFalso } from "./apoio/supabase-falso";

/**
 * Tela "Preparando o Nódus", segurada pela checagem de acesso até o teste
 * liberar a resposta. Com LAYOUT_FOTOS=<pasta> também salva capturas.
 */
const PASTA_FOTOS = process.env["LAYOUT_FOTOS"];

const TELAS = [
  { nome: "1366x768", largura: 1366, altura: 768 },
  { nome: "320x640", largura: 320, altura: 640 },
] as const;

/** Abre o painel com a checagem de acesso parada: devolve o bloco na tela e a função que libera. */
async function abrirComAcessoPendente(page: Page) {
  let liberar = () => {};
  const liberado = new Promise<void>((resolve) => (liberar = resolve));
  await prepararSupabaseFalso(page, { produtos: CATALOGO });
  await page.route("**/rest/v1/rpc/nodus_usuario_autorizado", async (route) => {
    await liberado;
    await route.fallback();
  });
  const checagem = page.waitForRequest("**/rest/v1/rpc/nodus_usuario_autorizado");
  await page.goto("/painel");
  await checagem;
  // O HTML do servidor deixa uma cópia oculta do bloco; a busca por papel só acha a visível.
  const carga = page.getByRole("status").filter({ hasText: "Preparando o Nódus" });
  await expect(carga.locator(".liquid-loader")).toBeVisible();
  return { carga, liberar };
}

/** Quantidade de animações em andamento no bloco. */
function animacoes(carga: Locator) {
  return carga.evaluate(
    (bloco) =>
      bloco.getAnimations({ subtree: true }).filter(({ playState }) => playState === "running")
        .length,
  );
}

for (const tela of TELAS) {
  test(`Carregamento em ${tela.nome}: líquido e textos centralizados até o acesso ser liberado`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: tela.largura, height: tela.altura });
    const { carga, liberar } = await abrirComAcessoPendente(page);

    await expect(carga).toContainText("Validando seu acesso e carregando o ambiente.");
    await expect(carga.locator(".animate-spin")).toHaveCount(0);
    expect(await animacoes(carga)).toBeGreaterThan(0);
    if (PASTA_FOTOS)
      await page.screenshot({ path: `${PASTA_FOTOS}/carregamento-${tela.nome}.png` });

    const medidas = await carga.evaluate((bloco) => {
      const { left, right, top, bottom } = bloco.getBoundingClientRect();
      const { scrollWidth, scrollHeight } = document.documentElement;
      return { left, right, top, bottom, scrollWidth, scrollHeight };
    });
    expect(Math.abs(medidas.left + medidas.right - tela.largura)).toBeLessThanOrEqual(2);
    expect(Math.abs(medidas.top + medidas.bottom - tela.altura)).toBeLessThanOrEqual(2);
    expect(medidas.left).toBeGreaterThanOrEqual(0);
    expect(medidas.scrollWidth).toBeLessThanOrEqual(tela.largura);
    expect(medidas.scrollHeight).toBeLessThanOrEqual(tela.altura);

    liberar();
    await expect(page.getByRole("link", { name: "Gerenciar catálogo" })).toBeVisible();
    await expect(carga).toHaveCount(0);
  });
}

for (const { salvo, sistema, escuro } of [
  { salvo: "dark", sistema: "light", escuro: true },
  { salvo: "light", sistema: "dark", escuro: false },
  { salvo: null, sistema: "dark", escuro: true },
] as const) {
  test(`Carregamento com tema salvo ${salvo ?? "ausente"} e sistema ${sistema}: ${escuro ? "escuro" : "claro"} desde o início`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: sistema });
    await page.addInitScript((tema) => {
      if (tema) localStorage.setItem("nodus:tema", tema);
    }, salvo);
    // O AppShell só monta depois da liberação: aqui o tema vem do script inicial.
    const { liberar } = await abrirComAcessoPendente(page);
    const fundo = page.locator(".nodus-page-loading:visible");
    await expect(fundo).toHaveCSS(
      "background-color",
      escuro ? "rgb(0, 0, 0)" : "rgb(245, 245, 247)",
    );

    liberar();
    const alternar = page.getByRole("button", { name: escuro ? /claro/i : /escuro/i });
    await expect(alternar.first()).toBeVisible();
    await expect(page.locator("html.dark")).toHaveCount(escuro ? 1 : 0);
  });
}

test("Carregamento com movimento reduzido: líquido parado", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { carga } = await abrirComAcessoPendente(page);
  expect(await animacoes(carga)).toBe(0);
});
