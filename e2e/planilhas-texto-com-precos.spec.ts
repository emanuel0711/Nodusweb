import { expect, test, type Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { CATALOGO } from "./apoio/dados";
import { linha } from "./apoio/fluxo";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";

/**
 * Fase 1 sem IA: VENDA/CLUB com coluna de código (caso HORTIMIX), texto com
 * preços na mesma célula e preço ilegível sob um cabeçalho conhecido.
 */
let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: CATALOGO });
});

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

function planilha(matriz: unknown[][]): Buffer {
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(matriz), "Ofertas");
  return XLSX.write(livro, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

async function enviar(page: Page, nome: string, matriz: unknown[][]) {
  await page.goto("/ofertas");
  await expect(page.getByRole("heading", { name: "Automação de ofertas" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: nome,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: planilha(matriz),
  });
}

test("VENDA e CLUB com coluna de código são lidos sem perguntar", async ({ page }) => {
  await enviar(page, "HORTIMIX-teste.xlsx", [
    ["COD", "DESCRIÇÃO", "VENDA", "CLUB"],
    [10030, "ARROZ ALFA 5KG", 27.9, 22.9],
    [10037, "FEIJAO BETA 1KG", 9.9, 7.49],
    [10044, "OLEO GAMA SOJA 900ML", 10.9, 8.99],
  ]);
  await expect(page.getByText("3 oferta(s) processada(s)")).toBeVisible();
  await expect(
    page.getByText("As colunas desta planilha foram reconhecidas automaticamente."),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("ARROZ ALFA TIPO 1 5KG");
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("22,90");
});

test("texto com preços na mesma célula: o diálogo já sugere e separa os campos", async ({
  page,
}) => {
  await enviar(page, "texto-com-precos.xlsx", [
    ["PRODUTO"],
    ["ARROZ ALFA 5KG PROMOÇÃO 27,90 CLUBE 22,90"],
    ["FEIJAO BETA 1KG PROMOÇÃO 9,90 CLUBE 7,49"],
    ["OLEO GAMA SOJA 900ML 2 POR 18,00"],
  ]);
  const dialogo = page.getByRole("dialog");
  await expect(
    dialogo.getByRole("heading", { name: "Indique as colunas da planilha" }),
  ).toBeVisible();
  await expect(dialogo.getByRole("combobox", { name: /Texto com preços/ })).toContainText(
    "A: PRODUTO",
  );
  await expect(dialogo.getByRole("status")).toContainText(
    "1 linha tem texto com preços fora do formato",
  );
  const previa = dialogo.locator(".mapeamento-previa tbody tr");
  await expect(previa.first()).toContainText("ARROZ ALFA 5KG");
  await expect(previa.first()).toContainText("27.9");
  await expect(previa.first()).toContainText("22.9");

  await dialogo.getByRole("button", { name: "Processar planilha" }).click();
  await expect(page.getByText("3 oferta(s) processada(s)")).toBeVisible();
  await expect(page.getByText("1 linha tem preço que não consegui ler.")).toBeVisible();
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("ARROZ ALFA TIPO 1 5KG");
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("22,90");
});

test("preço ilegível sob o cabeçalho Preço abre o diálogo em vez de seguir sem preço", async ({
  page,
}) => {
  await enviar(page, "preco-misturado.xlsx", [
    ["PRODUTO", "PREÇO"],
    ["ARROZ ALFA 5KG", "PROMOÇÃO 27,90 CLUBE 22,90"],
    ["FEIJAO BETA 1KG", "PROMOÇÃO 9,90 CLUBE 7,49"],
  ]);
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByRole("combobox", { name: /Texto com preços/ })).toContainText(
    "B: PREÇO",
  );
  await dialogo.getByRole("button", { name: "Processar planilha" }).click();
  await expect(page.getByText("2 oferta(s) processada(s)")).toBeVisible();
  await expect(page.getByText(/preço que não consegui ler/)).toHaveCount(0);
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("22,90");
});
