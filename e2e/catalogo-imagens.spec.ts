import { expect, test, type Page } from "@playwright/test";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

/**
 * "Buscar imagens" no Catálogo deve buscar exatamente o que a tela filtra:
 * texto da busca e arquivo/categoria, juntos (AND), como a tabela.
 */
const base = { internal_code: null, unit: "UN", unit_price: 5, cost: 2 } as const;
const PRODUTOS: ProdutoFalso[] = [
  {
    ...base,
    id: "s-ame-1",
    ean: "7890000000011",
    description: "SALGADINHO AMENDOIM 100G",
    category: "SALGADOS",
  },
  {
    ...base,
    id: "s-ame-2",
    ean: "7890000000028",
    description: "SALGADINHO AMÉRICA QUEIJO 80G",
    category: "SALGADOS",
  },
  {
    ...base,
    id: "s-bat",
    ean: "7890000000035",
    description: "BATATA PALHA 120G",
    category: "SALGADOS",
  },
  {
    ...base,
    id: "b-ame",
    ean: "7890000000042",
    description: "REFRIGERANTE AMERICANO LATA 350ML",
    category: "BEBIDAS",
  },
  {
    ...base,
    id: "b-sal",
    ean: "7890000000059",
    description: "SALGADINHO DRINK LATA 269ML",
    category: "BEBIDAS",
  },
  {
    ...base,
    id: "b-agua",
    ean: "7890000000066",
    description: "AGUA MINERAL 500ML",
    category: "BEBIDAS",
  },
];

let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
  // A busca externa não sai do teste: a função de servidor falha e o item
  // volta para a fila. O que importa é quais produtos foram reservados.
  await page.route("**/_serverFn/**", (route) => route.abort("blockedbyclient"));
});

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

/** Produtos reservados (image_status → processing) pelo lote de "Buscar imagens". */
function reservados(): string[] {
  return supabase.escritasImagem
    .filter(
      (escrita) =>
        escrita.tabela === "products" &&
        (escrita.corpo as Record<string, unknown>)["image_status"] === "processing",
    )
    .map((escrita) => escrita.filtros["id"]!.replace(/^eq\./, ""))
    .sort();
}

async function abrirCatalogo(page: Page) {
  await page.goto("/catalogo");
  await expect(page.getByRole("heading", { name: "Imagens do catálogo" })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(PRODUTOS.length);
}

async function buscarImagens(page: Page) {
  const botao = page.getByRole("button", { name: "Buscar imagens" });
  await expect(botao).toBeEnabled();
  await botao.click();
  await expect(page.getByText(/Lote concluído/)).toBeVisible();
}

test("Caso A: com texto na busca, o lote só pega os produtos que batem com o texto", async ({
  page,
}) => {
  await abrirCatalogo(page);
  await page.getByPlaceholder(/Buscar por descrição/).fill("salgadinho ame");
  await expect(page.locator("tbody tr")).toHaveCount(2);

  await buscarImagens(page);

  expect(reservados()).toEqual(["s-ame-1", "s-ame-2"]);
});

test("Caso B: texto + categoria buscam a interseção, sem estado antigo", async ({ page }) => {
  await abrirCatalogo(page);
  await page.getByPlaceholder(/Buscar por descrição/).fill("lata");
  await page
    .getByRole("radiogroup", { name: "Filtrar por arquivo importado" })
    .getByRole("radio", { name: "BEBIDAS" })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(2);

  await buscarImagens(page);

  expect(reservados()).toEqual(["b-ame", "b-sal"]);
});

test("clicar num arquivo importado filtra a tabela e a busca de imagens", async ({ page }) => {
  await abrirCatalogo(page);
  const arquivos = page.getByRole("radiogroup", { name: "Filtrar por arquivo importado" });
  await arquivos.getByRole("radio", { name: "SALGADOS" }).click();

  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(arquivos.getByRole("radio", { name: "SALGADOS" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // A categoria é escolhida só pelos arquivos importados: sem seletor ao lado da busca.
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await expect(page.getByTestId("selecao-imagens")).toHaveText("SALGADOS");

  await page.getByPlaceholder(/Buscar por descrição/).fill("salgadinho");
  await expect(page.getByTestId("selecao-imagens")).toHaveText("SALGADOS · busca “salgadinho”");
  await buscarImagens(page);
  expect(reservados()).toEqual(["s-ame-1", "s-ame-2"]);

  // Clicar no arquivo ativo volta para todos.
  await arquivos.getByRole("radio", { name: "SALGADOS" }).click();
  await expect(arquivos.getByRole("radio", { name: "Todos" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByTestId("selecao-imagens")).toHaveText(/^Todas as categorias/);
});

test("no modo de exclusão, clicar só marca o arquivo; excluir pede confirmação", async ({
  page,
}) => {
  await abrirCatalogo(page);
  await page.getByRole("button", { name: "Excluir arquivos…" }).click();
  const marcados = page.getByRole("group", { name: "Arquivos para excluir" });
  await marcados.getByRole("checkbox", { name: "BEBIDAS" }).check();

  // Marcar não filtra.
  await expect(page.locator("tbody tr")).toHaveCount(PRODUTOS.length);
  await expect(page.getByTestId("selecao-imagens")).toHaveText("Todas as categorias");

  await page.getByRole("button", { name: "Excluir selecionados (1)" }).click();
  await page.getByRole("button", { name: "Excluir produtos" }).click();
  await expect(page.getByText("Importações excluídas")).toBeVisible();
  expect(
    supabase.escritasImagem.filter((e) => e.tabela === "products" && e.metodo === "DELETE"),
  ).toEqual([expect.objectContaining({ filtros: { category: "eq.BEBIDAS" } })]);
  // Depois de excluir, volta ao modo de filtro.
  await expect(
    page.getByRole("radiogroup", { name: "Filtrar por arquivo importado" }),
  ).toBeVisible();
});

test("Tentar novamente só devolve à fila os produtos da seleção", async ({ page }) => {
  const comSemResultado = PRODUTOS.map((produto) => ({ ...produto, image_status: "not_found" }));
  supabase = await prepararSupabaseFalso(page, { produtos: comSemResultado });
  await abrirCatalogo(page);
  await page
    .getByRole("radiogroup", { name: "Filtrar por arquivo importado" })
    .getByRole("radio", { name: "BEBIDAS" })
    .click();
  await page.getByPlaceholder(/Buscar por descrição/).fill("lata");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByTestId("selecao-imagens")).toHaveText("BEBIDAS · busca “lata”");

  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await page.getByRole("button", { name: "Devolver para a fila" }).click();
  await expect(page.getByText(/devolvidos para a fila/)).toBeVisible();
  const reenfileirar = supabase.escritasImagem.find(
    (e) =>
      e.tabela === "products" && (e.corpo as Record<string, unknown>)["image_status"] === "pending",
  );
  expect(reenfileirar?.filtros).toMatchObject({
    category: "eq.BEBIDAS",
    image_status: "eq.not_found",
  });
  expect(reenfileirar?.filtros["or"]).toContain("description.imatch");
});
