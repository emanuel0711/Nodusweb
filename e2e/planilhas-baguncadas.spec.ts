import { expect, test, type Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { CATALOGO } from "./apoio/dados";
import { linha } from "./apoio/fluxo";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";

/**
 * Encarte bagunçado: título mesclado, número da linha, produto sem cabeçalho,
 * custo e markup, limite mesclado e rodapé; e tabela sem cabeçalho nenhum.
 */
let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: CATALOGO });
});

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

async function enviar(page: Page, matriz: unknown[][], mesclas: string[] = []) {
  const livro = XLSX.utils.book_new();
  const aba = XLSX.utils.aoa_to_sheet(matriz);
  aba["!merges"] = mesclas.map((mescla) => XLSX.utils.decode_range(mescla));
  XLSX.utils.book_append_sheet(livro, aba, "Encarte");
  await page.goto("/ofertas");
  await expect(page.getByRole("heading", { name: "Automação de ofertas" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: "encarte.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: XLSX.write(livro, { type: "buffer", bookType: "xlsx" }) as Buffer,
  });
}

test("encarte com título, produto sem cabeçalho e limite mesclado entra sem perguntar", async ({
  page,
}) => {
  await enviar(
    page,
    [
      ["", "SUGESTÃO ENCARTE 02-03/01", "", "", "", "", ""],
      ["", "", "CUSTO", "PREÇO", "PREÇOS PARA CLUBES", "MARKUP", "LIMITE CLUBES"],
      [1, "ARROZ ALFA 5KG", 20, 27.9, 22.9, 30, "LIMITE 3UND POR CPF"],
      [2, "FEIJAO BETA 1KG", 5, 9.9, 7.49, 30, ""],
      [3, "OLEO GAMA SOJA 900ML", 6, 10.9, 8.99, 30, ""],
      ["", "Ofertas válidas enquanto durarem os estoques", "", "", "", "", ""],
    ],
    ["B1:G1", "G3:G4"],
  );
  await expect(page.getByText("3 oferta(s) processada(s)")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("ARROZ ALFA TIPO 1 5KG");
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("22,90");

  const resumo = page.getByTestId("resumo-leitura");
  await expect(resumo).toContainText("Ofertas válidas enquanto durarem os estoques");
  // As duas linhas que dividem o limite; o óleo, sem limite, fica de fora.
  await expect(resumo).toContainText("2 para verificar a leitura");
  await resumo.getByRole("button", { name: "Ver leituras para verificar" }).click();
  await expect(linha(page, "FEIJAO BETA 1KG")).toBeVisible();
  await expect(linha(page, "OLEO GAMA SOJA 900ML")).toHaveCount(0);
});

test("planilha sem cabeçalho: confirma as colunas e não perde o primeiro produto", async ({
  page,
}) => {
  await enviar(page, [
    ["ARROZ ALFA 5KG", 27.9, 22.9],
    ["FEIJAO BETA 1KG", 9.9, 7.49],
    ["OLEO GAMA SOJA 900ML", 10.9, 8.99],
  ]);
  const dialogo = page.getByRole("dialog");
  await expect(dialogo.getByRole("combobox", { name: "Linha do cabeçalho" })).toContainText(
    "A planilha não tem linha de cabeçalho",
  );
  await expect(dialogo.locator(".mapeamento-previa tbody tr").first()).toContainText(
    "ARROZ ALFA 5KG",
  );
  await expect(dialogo.getByText("Lembrar este layout neste navegador")).toHaveCount(0);
  await dialogo.getByRole("button", { name: "Processar planilha" }).click();
  await expect(page.getByText("3 oferta(s) processada(s)")).toBeVisible();
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("22,90");
});
