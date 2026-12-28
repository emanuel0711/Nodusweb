import { expect, test, type Page } from "@playwright/test";
import { CATALOGO } from "./apoio/dados";
import { prepararSupabaseFalso } from "./apoio/supabase-falso";

/** O perfil se comporta como os outros modais: foco preso, Esc fecha e o foco volta. */
const perfil = (page: Page) => page.getByRole("dialog", { name: "Perfil e preferências" });

const focoNoPerfil = (page: Page) =>
  perfil(page).evaluate((modal) => modal.contains(document.activeElement));

/** Clica fora do modal; o Radix só passa a ouvir esse clique num setTimeout após abrir. */
async function clicarFora(page: Page, x: number, y: number) {
  await expect.poll(() => focoNoPerfil(page)).toBe(true);
  await page.evaluate(() => new Promise((resolver) => setTimeout(resolver)));
  await page.mouse.click(x, y);
}

async function abrirPainel(page: Page, largura: number) {
  await page.setViewportSize({ width: largura, height: 844 });
  await prepararSupabaseFalso(page, { produtos: CATALOGO });
  await page.goto("/painel");
  await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
}

for (const { nome, largura } of [
  { nome: "cartão da conta", largura: 1366 },
  { nome: "botão da barra do celular", largura: 390 },
]) {
  const abridor = (page: Page) =>
    largura > 820
      ? page.locator(".app-sidebar").getByRole("button", { name: "Abrir perfil" })
      : page
          .getByRole("navigation", { name: "Navegação móvel" })
          .getByRole("button", { name: "Perfil" });

  test(`${nome}: Enter abre, Tab fica dentro e Esc devolve o foco`, async ({ page }) => {
    await abrirPainel(page, largura);
    await abridor(page).focus();
    await page.keyboard.press("Enter");
    await expect(perfil(page)).toBeVisible();
    await expect.poll(() => focoNoPerfil(page)).toBe(true);
    // Mais voltas do que controles existem no painel, nos dois sentidos.
    for (const tecla of ["Tab", "Shift+Tab"])
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(tecla);
        expect(await focoNoPerfil(page), `${tecla} ${i + 1}`).toBe(true);
      }
    await page.keyboard.press("Escape");
    await expect(perfil(page)).toHaveCount(0);
    await expect(abridor(page)).toBeFocused();
  });

  test(`${nome}: fecha no botão e no clique fora`, async ({ page }) => {
    await abrirPainel(page, largura);
    await abridor(page).click();
    await perfil(page).getByRole("button", { name: "Fechar" }).click();
    await expect(perfil(page)).toHaveCount(0);
    await expect(abridor(page)).toBeFocused();

    await abridor(page).click();
    await expect(perfil(page)).toBeVisible();
    await clicarFora(page, 5, 5);
    await expect(perfil(page)).toHaveCount(0);
  });
}

test("trocar o tema dentro do perfil mantém o painel aberto", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await abrirPainel(page, 1366);
  await page.getByRole("button", { name: "Abrir perfil" }).click();
  await perfil(page).getByRole("button", { name: "Usar tema escuro" }).click();
  await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
  await expect(perfil(page).getByRole("button", { name: "Usar tema claro" })).toBeVisible();
  await expect(perfil(page)).toContainText("teste@example.test");
});

test("em tela média, a barra do celular fica por baixo do perfil", async ({ page }) => {
  await abrirPainel(page, 760);
  const barra = page.getByRole("navigation", { name: "Navegação móvel" });
  const catalogo = await barra.getByRole("link", { name: "Catálogo" }).boundingBox();
  await barra.getByRole("button", { name: "Perfil" }).click();
  await expect(perfil(page)).toBeVisible();
  await clicarFora(page, catalogo!.x + catalogo!.width / 2, catalogo!.y + catalogo!.height / 2);
  // O clique caiu fora do perfil: fecha, mas não navega.
  await expect(perfil(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/painel$/);
});
