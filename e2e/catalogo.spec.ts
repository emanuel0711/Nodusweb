import { expect, test } from "@playwright/test";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

/** Tela de Catálogo: estados vazios, detalhes, teclado e paginação após excluir. */
const PRODUTOS: ProdutoFalso[] = Array.from({ length: 21 }, (_, i) => ({
  id: `p-${String(i).padStart(2, "0")}`,
  internal_code: String(5000 + i),
  ean: `789100${String(1000000 + i)}`,
  description: `PRODUTO ${String(i + 1).padStart(2, "0")} 1KG`,
  unit: "UN",
  unit_price: 9.9,
  cost: 5,
  category: i % 2 ? "MASSA RESFRIADA E CONGELADA COM NOME BEM LONGO" : "BEBIDAS",
  stock_quantity: i === 0 ? null : 10 + i,
}));

let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS.map((p) => ({ ...p })) });
  await page.goto("/catalogo");
  await expect(page.locator(".catalog-table tbody tr").first()).toBeVisible();
});

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

test("busca sem resultado mostra aviso em vez de tabela vazia", async ({ page }) => {
  await page.getByLabel("Buscar produtos").fill("nada-com-isso");
  await expect(page.getByText("Nenhum produto encontrado.")).toBeVisible();
  await expect(page.getByText("Revise a busca, o arquivo ou o filtro de imagem.")).toBeVisible();
});

test("detalhes mostram preço e custo em reais e abrem pelo teclado", async ({ page }) => {
  const linha = page.getByRole("row", { name: "Ver detalhes de PRODUTO 01 1KG" });
  await linha.focus();
  await page.keyboard.press("Enter");
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: "PRODUTO 01 1KG" })).toBeVisible();
  await expect(modal.getByText("R$ 9,90")).toBeVisible();
  await expect(modal.getByText("R$ 5,00")).toBeVisible();
  await expect(modal.getByText("Código de promoção")).toBeVisible();
});

test("arquivo com nome longo termina em reticências e não invade Ações", async ({ page }) => {
  const chip = page.locator(".catalog-category-chip", { hasText: "MASSA RESFRIADA" }).first();
  await expect(chip).toHaveAttribute("title", "MASSA RESFRIADA E CONGELADA COM NOME BEM LONGO");
  const estilo = await chip.evaluate((el) => {
    const css = getComputedStyle(el);
    return { overflow: css.textOverflow, cortado: el.scrollWidth > el.clientWidth };
  });
  expect(estilo).toEqual({ overflow: "ellipsis", cortado: true });
  const fimDoChip = await chip.evaluate((el) => el.getBoundingClientRect().right);
  const inicioAcoes = await page
    .locator(".catalog-table tbody tr")
    .nth(1)
    .locator("td")
    .last()
    .evaluate((el) => el.getBoundingClientRect().left);
  expect(fimDoChip).toBeLessThanOrEqual(inicioAcoes);
});

test("excluir o único item da última página volta para a página anterior", async ({ page }) => {
  await page.getByRole("button", { name: "Próxima" }).click();
  await expect(page.getByText("Página 2 de 2")).toBeVisible();
  await page.getByRole("button", { name: "Excluir PRODUTO 21 1KG" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(page.getByText("Página 1 de 1")).toBeVisible();
  await expect(page.getByText("20 produto(s)")).toBeVisible();
  await expect(page.locator(".catalog-table tbody tr")).toHaveCount(20);
});

test("formulário de produto deixa Preço e Custo lado a lado", async ({ page }) => {
  await page.getByRole("button", { name: "Novo produto" }).click();
  const preco = await page.getByLabel("Preço", { exact: true }).boundingBox();
  const custo = await page.getByLabel("Custo", { exact: true }).boundingBox();
  expect(preco && custo && Math.abs(preco.y - custo.y)).toBeLessThan(2);
  expect(preco && custo && custo.x > preco.x + preco.width).toBe(true);
});

test("endereço antigo /catalogo/importacoes abre o histórico", async ({ page }) => {
  await page.goto("/catalogo/importacoes");
  await expect(page).toHaveURL(/\/historico-importacoes$/);
  await expect(page.getByRole("heading", { name: "Histórico de importações" })).toBeVisible();
});
