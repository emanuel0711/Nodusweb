import { expect, test } from "@playwright/test";
import { contrasteDoTexto, MINIMO_TEXTO, tabularAte, usarTema } from "./apoio/contraste";
import { CATALOGO } from "./apoio/dados";
import { abrirOferta, chip, enviarPlanilha, linha } from "./apoio/fluxo";
import type { LinhaOferta } from "./apoio/planilha";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";

/** Aviso de preço Clube igual ou maior que o da oferta, na tabela e no modal. */
const FOTOS = process.env["LAYOUT_FOTOS"];
const IGUAL = "ARROZ ALFA 5KG";
const MAIOR = "OLEO GAMA SOJA 900ML";
const MENOR = "SABAO PO DELTA 800G";
const OFERTAS: LinhaOferta[] = [
  { descricao: IGUAL, precoNormal: 18.99, precoPromocional: 18.99 },
  { descricao: MAIOR, precoNormal: 18.99, precoPromocional: 19.99 },
  { descricao: MENOR, precoNormal: 18.99, precoPromocional: 17.99 },
];

/** Com imagem, "Sem imagem" não marca as linhas: só o preço Clube decide a revisão. */
const PRODUTOS = CATALOGO.map((produto) => ({
  ...produto,
  image_url: "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==",
  image_status: "found",
}));

let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
});

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

test("a tabela marca e filtra só as ofertas sem desconto no Clube", async ({ page }) => {
  await enviarPlanilha(page, OFERTAS);
  await expect(linha(page, IGUAL)).toContainText("Clube = oferta");
  await expect(linha(page, MAIOR)).toContainText("Clube > oferta");
  await expect(linha(page, MENOR)).not.toContainText(/Clube [=>] oferta/);
  await expect(linha(page, IGUAL)).toHaveClass(/offers-row--revisar/);
  await expect(linha(page, MENOR)).not.toHaveClass(/offers-row--revisar/);

  const filtro = chip(page, "Clube sem desconto");
  await expect(filtro).toHaveText("Clube sem desconto (2)");
  await tabularAte(page, filtro);
  await page.keyboard.press("Enter");
  await expect(filtro).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(linha(page, MENOR)).toHaveCount(0);

  // A linha continua abrindo pelo teclado.
  await tabularAte(page, linha(page, IGUAL));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByTestId("aviso-preco-clube")).toBeVisible();
});

test("o modal distingue igual de maior e não avisa quando o Clube é menor", async ({ page }) => {
  await enviarPlanilha(page, OFERTAS);
  for (const [nome, aviso] of [
    [IGUAL, "Igual ao preço da oferta"],
    [MAIOR, "Maior que o preço da oferta"],
  ] as const) {
    const modal = await abrirOferta(page, nome);
    await expect(modal.getByTestId("aviso-preco-clube")).toHaveText(aviso);
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
  }
  const modal = await abrirOferta(page, MENOR);
  await expect(modal.getByText("Preço clube", { exact: true })).toBeVisible();
  await expect(modal.getByTestId("aviso-preco-clube")).toHaveCount(0);
});

test("confirmar a revisão tira a oferta do filtro e mantém o selo", async ({ page }) => {
  await enviarPlanilha(page, OFERTAS);
  const modal = await abrirOferta(page, IGUAL);
  await modal.getByRole("button", { name: "Confirmar revisão" }).click();
  await page.keyboard.press("Escape");
  await expect(chip(page, "Clube sem desconto")).toHaveText("Clube sem desconto (1)");
  await expect(linha(page, IGUAL)).toContainText("Clube = oferta");
});

for (const [largura, altura] of [
  [1366, 768],
  [390, 844],
] as const)
  for (const tema of ["light", "dark"] as const)
    test(`${largura}px: avisos legíveis e sem transbordar (${tema})`, async ({ page }) => {
      await usarTema(page, tema);
      await page.setViewportSize({ width: largura, height: altura });
      await enviarPlanilha(page, OFERTAS);
      const semTransbordo = () =>
        page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

      const celula = linha(page, MAIOR).locator(".ofertas-col--preco");
      const selo = celula.getByText("Clube > oferta");
      expect((await contrasteDoTexto(selo)).contraste).toBeGreaterThanOrEqual(MINIMO_TEXTO);
      const valor = celula.locator(".ofertas-tabela__preco-clube");
      expect((await contrasteDoTexto(valor)).contraste).toBeGreaterThanOrEqual(MINIMO_TEXTO);
      const corNormal = await linha(page, MENOR)
        .locator(".ofertas-tabela__preco-clube")
        .evaluate((el) => getComputedStyle(el).color);
      await expect(valor).not.toHaveCSS("color", corNormal);
      // O selo fica dentro da coluna de preço, sem invadir a de limite.
      const caixaSelo = (await selo.boundingBox())!;
      const caixaCelula = (await celula.boundingBox())!;
      expect(caixaSelo.x).toBeGreaterThanOrEqual(caixaCelula.x);
      expect(caixaSelo.x + caixaSelo.width).toBeLessThanOrEqual(caixaCelula.x + caixaCelula.width);
      expect(await semTransbordo()).toBe(true);
      if (FOTOS) {
        await selo.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${FOTOS}/tabela-${largura}-${tema}.png` });
      }

      await linha(page, MAIOR).press("Enter");
      const modal = page.getByRole("dialog");
      const aviso = modal.getByTestId("aviso-preco-clube");
      await expect(aviso).toBeVisible();
      expect((await contrasteDoTexto(aviso)).contraste).toBeGreaterThanOrEqual(MINIMO_TEXTO);
      const caixaAviso = (await aviso.boundingBox())!;
      const caixaModal = (await modal.boundingBox())!;
      expect(caixaAviso.x + caixaAviso.width).toBeLessThanOrEqual(caixaModal.x + caixaModal.width);
      expect(await semTransbordo()).toBe(true);
      if (FOTOS) {
        await aviso.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${FOTOS}/modal-${largura}-${tema}.png` });
      }
    });
