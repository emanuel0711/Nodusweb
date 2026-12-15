import { expect, test, type Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { CATALOGO } from "./apoio/dados";
import { linha } from "./apoio/fluxo";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";

/**
 * Passo A sem IA: NORMAL/SÓCIO com abreviações, coluna ECONOMIZE fora dos
 * preços, título de seção ignorado e o resumo "Leitura da planilha" com o
 * selo "Verificar leitura" e o filtro.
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

test("DESCR. | VLR NORMAL | P. SÓCIO | ECONOMIZE: lida sem perguntar, sem selo", async ({
  page,
}) => {
  await enviar(page, "abreviado.xlsx", [
    ["DESCR.", "VLR NORMAL", "P. SÓCIO", "ECONOMIZE R$"],
    ["ARROZ ALFA 5KG", 27.9, 22.9, 5],
    ["FEIJAO BETA 1KG", 9.9, 7.49, 2.41],
    ["OLEO GAMA SOJA 900ML", 10.9, 8.99, 1.91],
  ]);
  await expect(page.getByText("3 oferta(s) processada(s)")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("27,90");
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("22,90");
  await expect(page.getByTestId("resumo-leitura")).toHaveCount(0);
  await expect(page.getByText("Verificar leitura")).toHaveCount(0);
});

test("título de seção some, leitura duvidosa ganha selo, resumo e filtro", async ({ page }) => {
  await enviar(page, "secoes.xlsx", [
    ["PRODUTO", "VENDA", "CLUB"],
    ["MERCEARIA"],
    ["ARROZ ALFA 5KG", 27.9, 22.9],
    ["FEIJAO BETA 1KG", 9.9, 1.49],
    ["OLEO GAMA SOJA 900ML", 10.9, 8.99],
  ]);
  await expect(page.getByText("3 oferta(s) processada(s)")).toBeVisible();
  await expect(page.getByText("Algumas linhas precisam de conferência.")).toBeVisible();
  const resumo = page.getByTestId("resumo-leitura");
  await expect(resumo).toContainText("3 linha(s) lida(s)");
  await expect(resumo).toContainText("1 título(s) de seção ignorado(s)");
  await expect(resumo).toContainText("1 para verificar a leitura");
  await expect(resumo).toContainText("Títulos de seção ignorados (não viraram oferta): MERCEARIA");
  await expect(linha(page, "FEIJAO BETA 1KG")).toContainText("Verificar leitura");
  await expect(linha(page, "FEIJAO BETA 1KG")).toContainText(
    "Clube abaixo de 30% do preço normal.",
  );
  await expect(linha(page, "ARROZ ALFA 5KG")).not.toContainText("Verificar leitura");

  await resumo.getByRole("button", { name: "Ver leituras para verificar" }).click();
  await expect(page.getByRole("button", { name: "Verificar leitura (1)" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".offers-table tbody tr")).toHaveCount(1);
  await resumo.getByRole("button", { name: "Fechar" }).click();
  await expect(page.getByTestId("resumo-leitura")).toHaveCount(0);
});
