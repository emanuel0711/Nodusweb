import { expect, test, type Page, type Route } from "@playwright/test";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

/**
 * Importar vários arquivos de uma vez no Catálogo: confere tudo antes de
 * gravar, segue nos erros de um arquivo e mostra o resultado de cada um.
 */
const base = { internal_code: null, unit: "UN", unit_price: 5, cost: 2 } as const;
const PRODUTOS: ProdutoFalso[] = ["0042", "0059", "0066"].map((final, indice) => ({
  ...base,
  id: `b-${indice}`,
  ean: `789000000${final}`,
  description: `BEBIDA TESTE ${indice}`,
  category: "BEBIDAS",
}));

let supabase: SupabaseFalso;
let cargas: Array<{ p_file_name: string; p_category: string }>;

function csv(linhas: Array<[string, string]>): Buffer {
  // Mesmo layout da exportação do ERP usada nos testes de importação.
  const cabecalho = '"Cód. Interno";"Código";"Código 2";"Descrição";"Un.";"Qtd."';
  const corpo = linhas.map(
    ([descricao, ean], indice) => `"${indice + 1}";"${ean}";"";"${descricao}";"UN";"5"`,
  );
  return Buffer.from([cabecalho, ...corpo].join("\n"), "utf-8");
}

const arquivo = (name: string, linhas: Array<[string, string]>) => ({
  name,
  mimeType: "text/csv",
  buffer: csv(linhas),
});

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
  await page.route("**/_serverFn/**", (route) => route.abort("blockedbyclient"));
  cargas = [];
});

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

/** Simula o import_catalog: SALGADOS falha, o resto grava. */
async function simularCarga(page: Page, atraso = 0) {
  await page.route("**/rest/v1/rpc/import_catalog", async (route: Route) => {
    const corpo = route.request().postDataJSON() as {
      p_file_name: string;
      p_category: string;
      p_products: unknown[];
    };
    cargas.push({ p_file_name: corpo.p_file_name, p_category: corpo.p_category });
    if (atraso) await new Promise((resolver) => setTimeout(resolver, atraso));
    const cabecalhos = { "access-control-allow-origin": "*" };
    if (corpo.p_category === "SALGADOS")
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        headers: cabecalhos,
        body: JSON.stringify({ message: "Falha simulada", code: "XX000" }),
      });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: cabecalhos,
      body: JSON.stringify({
        id: `carga-${cargas.length}`,
        inserted_count: corpo.p_products.length,
        updated_count: 0,
        ignored_count: 0,
        error_count: 0,
      }),
    });
  });
}

async function abrirCatalogo(page: Page) {
  await page.goto("/catalogo");
  await expect(page.locator("tbody tr")).toHaveCount(PRODUTOS.length);
}

test("vários arquivos: um bloqueado e um com falha não impedem os outros", async ({ page }) => {
  await simularCarga(page);
  await abrirCatalogo(page);
  await page.locator('input[type="file"]').setInputFiles([
    arquivo("HORTI.csv", [
      ["ALFACE CRESPA", "7891000000017"],
      ["TOMATE ITALIANO", "7891000000024"],
    ]),
    // O conteúdo é de BEBIDAS: o nome criaria outra categoria.
    arquivo("MERCEARIA.csv", [
      ["BEBIDA TESTE 0", "7890000000042"],
      ["BEBIDA TESTE 1", "7890000000059"],
      ["BEBIDA TESTE 2", "7890000000066"],
    ]),
    arquivo("SALGADOS.csv", [["BATATA PALHA", "7891000000031"]]),
    arquivo("LIMPEZA.csv", [["DETERGENTE", "7891000000048"]]),
  ]);

  const relatorio = page.getByRole("dialog", { name: "Resultado da importação" });
  await expect(relatorio).toBeVisible();
  await expect(relatorio).toContainText(
    "2 de 4 arquivo(s) importado(s), 1 bloqueado(s), 1 com falha.",
  );
  const linha = (nome: string) => relatorio.getByRole("row").filter({ hasText: nome });
  await expect(linha("HORTI.csv")).toHaveAttribute("data-status", "importado");
  await expect(linha("HORTI.csv").getByRole("cell").nth(2)).toHaveText("2");
  await expect(linha("MERCEARIA.csv")).toHaveAttribute("data-status", "bloqueado");
  await expect(linha("MERCEARIA.csv")).toContainText("corresponde à categoria BEBIDAS");
  await expect(linha("SALGADOS.csv")).toHaveAttribute("data-status", "falhou");
  await expect(linha("SALGADOS.csv")).toContainText("Falha simulada");
  await expect(linha("LIMPEZA.csv")).toHaveAttribute("data-status", "importado");

  // O arquivo bloqueado nunca chega ao banco; os outros, um por vez, na ordem.
  expect(cargas.map((carga) => carga.p_file_name)).toEqual([
    "HORTI.csv",
    "SALGADOS.csv",
    "LIMPEZA.csv",
  ]);
});

test("dois arquivos da mesma categoria barram o lote antes de gravar", async ({ page }) => {
  await simularCarga(page);
  await abrirCatalogo(page);
  await page
    .locator('input[type="file"]')
    .setInputFiles([
      arquivo("HORTI.csv", [["ALFACE CRESPA", "7891000000017"]]),
      arquivo("HORTI (1).csv", [["TOMATE ITALIANO", "7891000000024"]]),
    ]);

  const relatorio = page.getByRole("dialog", { name: "Importação não iniciada" });
  await expect(relatorio).toBeVisible();
  await expect(relatorio).toContainText("Nenhum arquivo foi gravado.");
  await expect(relatorio).toContainText("viram a mesma categoria (HORTI)");
  expect(cargas).toEqual([]);
});

test("parar termina o arquivo atual e não começa os seguintes", async ({ page }) => {
  await simularCarga(page, 1_500);
  await abrirCatalogo(page);
  await page
    .locator('input[type="file"]')
    .setInputFiles([
      arquivo("HORTI.csv", [["ALFACE CRESPA", "7891000000017"]]),
      arquivo("LIMPEZA.csv", [["DETERGENTE", "7891000000048"]]),
      arquivo("PADARIA.csv", [["PAO FRANCES", "7891000000055"]]),
    ]);

  await expect(page.getByTestId("progresso-importacao")).toHaveText("Importando 1 de 3: HORTI.csv");
  await page.getByRole("button", { name: "Parar após este arquivo" }).click();

  const relatorio = page.getByRole("dialog", { name: "Resultado da importação" });
  await expect(relatorio).toContainText("1 de 3 arquivo(s) importado(s), 2 não importado(s).");
  expect(cargas.map((carga) => carga.p_file_name)).toEqual(["HORTI.csv"]);
  await expect(page.getByTestId("progresso-importacao")).toHaveCount(0);
});
