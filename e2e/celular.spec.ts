import { expect, test, type Locator, type Page } from "@playwright/test";
import { contrasteDoTexto, MINIMO_TEXTO, usarTema } from "./apoio/contraste";
import { CATALOGO, OFERTAS } from "./apoio/dados";
import { planilhaDeOfertas } from "./apoio/planilha";
import { prepararSupabaseFalso } from "./apoio/supabase-falso";

/** Barra de navegação do celular: legível e sem cobrir a exportação da Reativação. */
const barraMovel = (page: Page) => page.getByRole("navigation", { name: "Navegação móvel" });

/** O toque no centro do elemento chega nele, e não em algo por cima. */
function recebeToque(alvo: Locator) {
  return alvo.evaluate((elemento) => {
    const { x, y, width, height } = elemento.getBoundingClientRect();
    const atingido = document.elementFromPoint(x + width / 2, y + height / 2);
    return atingido !== null && elemento.contains(atingido);
  });
}

/** Sexta com itens suficientes para a página rolar bem além da barra de exportação. */
async function abrirReativacaoComLista(page: Page) {
  await prepararSupabaseFalso(page, { produtos: CATALOGO });
  await page.goto("/reativacao");
  const extras = Array.from({ length: 12 }, (_, i) => ({
    descricao: `OFERTA SEM CADASTRO ${i + 1} 500G`,
    precoNormal: 10 + i,
    precoPromocional: 8 + i,
  }));
  await page.getByTestId("reativacao-sexta-arquivo").setInputFiles({
    name: "SEXTA.xlsx",
    mimeType: "application/octet-stream",
    buffer: planilhaDeOfertas([...OFERTAS, ...extras]),
  });
  await page.getByTestId("reativacao-arquivos").setInputFiles({
    name: "CLUBE.xlsx",
    mimeType: "application/octet-stream",
    buffer: planilhaDeOfertas([OFERTAS[0]!]),
  });
  await expect(page.locator('div[data-status="pronto"]')).toHaveCount(1);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}

for (const altura of [844, 600])
  test(`390x${altura}: a exportação fica ao alcance com o painel aberto`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: altura });
    await abrirReativacaoComLista(page);
    await expect(page.getByLabel("Carrossel", { exact: true })).toBeVisible();
    const exportar = page.getByRole("button", { name: "Exportar para o Clube" });
    const relatorio = page.getByRole("button", { name: "Relatório" });
    await expect(exportar).toBeVisible();
    // Bem antes do fim da página, onde a barra ainda está presa no rodapé.
    const sobra = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight - window.scrollY,
    );
    expect(sobra).toBeGreaterThan(300);
    // A barra de exportação para acima da navegação, sem encostar nela.
    const exportacao = await page
      .locator('section[aria-labelledby="exportar-titulo"]')
      .boundingBox();
    const navegacao = await barraMovel(page).boundingBox();
    expect(exportacao!.y + exportacao!.height).toBeLessThan(navegacao!.y);
    expect(await recebeToque(relatorio)).toBe(true);

    // Preenchido, o botão exporta com um toque no centro, sem rolar a página.
    await page.getByLabel("Carrossel", { exact: true }).selectOption({ index: 1 });
    await page
      .getByRole("textbox", { name: "Ativação automática", exact: true })
      .fill("01/03/2030");
    await page.getByLabel("Hora de ativação automática (24 h)").fill("00:00");
    await page.getByRole("textbox", { name: "Inativar em", exact: true }).fill("03/03/2030");
    await page.getByLabel("Hora de inativar em (24 h)").fill("23:59");
    await expect(exportar).toBeEnabled();
    // Desabilitado, o botão não recebe toque nenhum: só dá para conferir agora.
    expect(await recebeToque(exportar)).toBe(true);
    const caixa = await exportar.boundingBox();
    await page.mouse.click(caixa!.x + caixa!.width / 2, caixa!.y + caixa!.height / 2);
    await expect(page.getByRole("dialog")).toContainText("Exportar");
  });

test("390px: o calendário da exportação abre por cima da barra", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrirReativacaoComLista(page);
  await page.getByRole("button", { name: "Abrir calendário de inativar em" }).click();
  const calendario = page.getByRole("dialog", { name: "Calendário de inativar em" });
  await expect(calendario).toBeVisible();
  const cobertos = await calendario.getByRole("gridcell").evaluateAll((dias) =>
    dias
      .filter((dia) => {
        const { x, y, width, height } = dia.getBoundingClientRect();
        const atingido = document.elementFromPoint(x + width / 2, y + height / 2);
        return atingido === null || !dia.contains(atingido);
      })
      .map((dia) => dia.textContent),
  );
  expect(cobertos).toEqual([]);
});

test("no computador, a exportação continua junto ao rodapé da janela", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await abrirReativacaoComLista(page);
  const barra = page.locator('section[aria-labelledby="exportar-titulo"]');
  const caixa = await barra.boundingBox();
  expect(Math.round(768 - caixa!.y - caixa!.height)).toBe(12);
});

for (const tema of ["light", "dark"] as const)
  // Com mais contraste pedido, a barra troca o vidro (barra-movel-vidro.spec.ts) pelo fundo sólido.
  test(`390px: barra opaca e rótulos legíveis com mais contraste (${tema})`, async ({ page }) => {
    await usarTema(page, tema);
    await page.emulateMedia({ contrast: "more" });
    await page.setViewportSize({ width: 390, height: 844 });
    await prepararSupabaseFalso(page, { produtos: CATALOGO });
    await page.goto("/catalogo");
    const barra = barraMovel(page);
    await expect(barra.locator('[data-active="true"]')).toHaveCount(1);

    await expect(barra).toHaveCSS("backdrop-filter", "none");
    // "rgb(...)" sem alfa: nada da página aparece por trás dos rótulos.
    expect(await barra.evaluate((el) => getComputedStyle(el).backgroundColor)).toMatch(
      /^rgb\(\d+, \d+, \d+\)$/,
    );
    await expect(barra).toHaveCSS("opacity", "1");
    const itens = barra.locator(".app-sidebar__link, button");
    const total = await itens.count();
    expect(total).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < total; i++) {
      const medida = await contrasteDoTexto(itens.nth(i));
      expect
        .soft(medida.contraste, `item ${i + 1}: ${medida.cor} sobre ${medida.fundo}`)
        .toBeGreaterThanOrEqual(MINIMO_TEXTO);
    }
  });
