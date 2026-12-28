import { expect, test, type Page, type Route } from "@playwright/test";
import { segurar } from "./apoio/portao";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

/** Catálogo com a rede lenta ou com erro: nada digitado some e erro não vira "está vazio". */
const base = { unit: "UN", cost: 2, category: "MASSAS" } as const;
const PRODUTOS: ProdutoFalso[] = [
  {
    ...base,
    id: "e-1",
    internal_code: "1",
    ean: "7890000000011",
    description: "MACARRAO TESTE 500G",
    unit_price: 5,
  },
  // Mesma descrição com outro preço: um conflito.
  {
    ...base,
    id: "e-2",
    internal_code: "2",
    ean: "7890000000028",
    description: "MACARRAO TESTE 500G",
    unit_price: 6,
  },
  {
    ...base,
    id: "e-3",
    internal_code: "3",
    ean: "7890000000035",
    description: "LASANHA TESTE 500G",
    unit_price: 9,
  },
];

let supabase: SupabaseFalso;
test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
});
test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

async function abrirCatalogo(page: Page) {
  await page.goto("/catalogo");
  await expect(page.locator("tbody tr")).toHaveCount(PRODUTOS.length);
}

test.describe("formulário de produto", () => {
  const ehEdicao = (route: Route) => route.request().method() === "PATCH";
  const NOVA = "LASANHA TESTE 600G";

  async function editarESalvar(page: Page) {
    await abrirCatalogo(page);
    await page.getByRole("button", { name: "Editar LASANHA TESTE 500G" }).click();
    const formulario = page.getByRole("dialog", { name: "Editar produto" });
    await formulario.getByLabel("Descrição").fill(NOVA);
    await formulario.getByRole("button", { name: "Salvar" }).click();
    return formulario;
  }

  test("não fecha enquanto o produto está sendo salvo", async ({ page }) => {
    const gravacao = await segurar(page, "**/rest/v1/products**", ehEdicao);
    const formulario = await editarESalvar(page);
    await expect.poll(gravacao.chegaram).toBe(1);

    await expect(formulario.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(formulario).toBeVisible();
    await page.mouse.click(5, 5);
    // Um fechamento em andamento ainda deixaria o diálogo na tela por um instante.
    await expect(formulario).toHaveAttribute("data-state", "open");
    await expect(formulario.getByLabel("Descrição")).toHaveValue(NOVA);

    gravacao.liberar();
    await expect(page.getByText("Produto atualizado")).toBeVisible();
    await expect(formulario).toHaveCount(0);
    await expect(page.locator("tbody tr").filter({ hasText: NOVA })).toHaveCount(1);
  });

  test("falha ao salvar mantém o texto digitado e deixa tentar de novo", async ({ page }) => {
    let falhar = true;
    await page.route("**/rest/v1/products**", (route) =>
      falhar && ehEdicao(route) ? responderErro(route) : route.fallback(),
    );
    const formulario = await editarESalvar(page);
    await expect(page.getByText("Falha simulada")).toBeVisible();
    await expect(formulario).toBeVisible();
    await expect(formulario.getByLabel("Descrição")).toHaveValue(NOVA);
    await expect(formulario.getByRole("button", { name: "Cancelar" })).toBeEnabled();

    falhar = false;
    await formulario.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByText("Produto atualizado")).toBeVisible();
    await expect(formulario).toHaveCount(0);
  });
});

function responderErro(route: Route) {
  return route.fulfill({
    status: 500,
    contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ message: "Falha simulada", code: "XX000" }),
  });
}

test.describe("erro ao consultar o catálogo", () => {
  /** Responde 500 às leituras escolhidas até `recuperar()`. */
  async function falharLeituras(page: Page, quais: (route: Route, url: URL) => boolean) {
    let falhando = true;
    await page.route("**/rest/v1/products**", (route) =>
      falhando && quais(route, new URL(route.request().url()))
        ? responderErro(route)
        : route.fallback(),
    );
    return { recuperar: () => (falhando = false) };
  }
  const alerta = (page: Page, texto: string) => page.getByRole("alert").filter({ hasText: texto });

  test("resumo de imagens: avisa e recupera, sem dizer que tudo tem imagem", async ({ page }) => {
    const { recuperar } = await falharLeituras(
      page,
      (route) => route.request().method() === "HEAD",
    );
    await abrirCatalogo(page);
    const aviso = alerta(page, "Não foi possível carregar os dados das imagens.");
    await expect(aviso).toBeVisible();
    await expect(page.getByText(/já possuem imagem/)).toHaveCount(0);

    recuperar();
    await aviso.getByRole("button", { name: "Tentar novamente" }).click();
    await expect(aviso).toHaveCount(0);
    await expect(
      page.locator(".catalog-summary-card").filter({ hasText: "Sem imagem" }),
    ).toContainText("3");
  });

  test("arquivos importados: avisa e recupera, sem dizer que não há arquivo", async ({ page }) => {
    const { recuperar } = await falharLeituras(
      page,
      (route, url) =>
        route.request().method() === "GET" && url.searchParams.get("select") === "category",
    );
    await abrirCatalogo(page);
    const aviso = alerta(page, "Não foi possível carregar os arquivos importados.");
    await expect(aviso).toBeVisible();
    await expect(page.getByText("Nenhum arquivo importado ainda.")).toHaveCount(0);

    recuperar();
    await aviso.getByRole("button", { name: "Tentar novamente" }).click();
    await expect(aviso).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "MASSAS" })).toBeVisible();
  });

  test("conflitos: avisa e recupera, sem dizer que não há conflito", async ({ page }) => {
    await abrirCatalogo(page);
    // A partir daqui, a leitura do catálogo inteiro (a da aba) falha.
    const { recuperar } = await falharLeituras(
      page,
      (route, url) => route.request().method() === "GET" && url.searchParams.get("limit") !== "20",
    );
    await page.getByRole("button", { name: /^Conflitos/ }).click();
    const aviso = alerta(page, "Não foi possível carregar os conflitos.");
    await expect(aviso).toBeVisible();
    await expect(page.getByText("Nenhum conflito encontrado.")).toHaveCount(0);

    recuperar();
    await aviso.getByRole("button", { name: "Tentar novamente" }).click();
    await expect(aviso).toHaveCount(0);
    await expect(page.locator(".catalog-conflicts tbody tr")).toContainText([
      "MACARRAO TESTE 500G",
    ]);
  });
});
