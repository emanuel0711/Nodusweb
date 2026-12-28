import { expect, test, type Page } from "@playwright/test";
import { prepararSupabaseFalso, type ProdutoFalso } from "./apoio/supabase-falso";

const PRODUTOS: ProdutoFalso[] = Array.from({ length: 12 }, (_, i) => ({
  id: `img-${i}`,
  internal_code: String(100 + i),
  ean: `78900000000${String(i).padStart(2, "0")}`,
  description: `DETERGENTE TESTE 500ML ${i}`,
  unit: "UN",
  unit_price: 1,
  cost: 1,
  category: "LIMPEZA E HIGIENE",
}));

/** Contagens do painel (HEAD com count=exact) sempre com itens na fila. */
async function contagensComFila(page: Page) {
  await page.route("https://mock.supabase.co/rest/v1/products**", (route) => {
    if (route.request().method() !== "HEAD") return route.fallback();
    return route.fulfill({
      status: 200,
      headers: {
        "content-range": `*/${PRODUTOS.length}`,
        "access-control-allow-origin": "*",
        "access-control-expose-headers": "content-range",
      },
    });
  });
}

test("Parar interrompe o lote e devolve à fila os itens que estavam em busca", async ({ page }) => {
  const supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
  await contagensComFila(page);
  // Busca lenta no servidor, para dar tempo de parar no meio.
  await page.route("**/_serverFn/**", async (route) => {
    await new Promise((resolver) => setTimeout(resolver, 3_000));
    await route.continue().catch(() => undefined);
  });

  await page.goto("/catalogo");
  await page.getByRole("button", { name: "Buscar imagens" }).click();
  const parar = page.getByRole("button", { name: "Parar" });
  await expect(parar).toBeVisible();
  await parar.click();

  await expect(page.getByText(/Busca parada/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Buscar imagens" })).toBeVisible();
  const devolvidos = supabase.escritasImagem.filter(
    (escrita) =>
      escrita.tabela === "products" &&
      (escrita.corpo as Record<string, unknown>)["image_status"] === "pending" &&
      (escrita.corpo as Record<string, unknown>)["image_last_checked_at"] === null,
  );
  // Quatro buscas em paralelo estavam em andamento.
  expect(devolvidos).toHaveLength(4);
});

test("Tentar novamente pede confirmação e só devolve os produtos sem resultado", async ({
  page,
}) => {
  const supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
  await contagensComFila(page);

  await page.goto("/catalogo");
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  const dialogo = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialogo.getByText("Pesquisar de novo os produtos sem resultado?")).toBeVisible();
  expect(supabase.escritasImagem).toHaveLength(0);

  await dialogo.getByRole("button", { name: "Devolver para a fila" }).click();
  await expect(
    page.getByText("Produtos sem resultado foram devolvidos para a fila."),
  ).toBeVisible();
  const escrita = supabase.escritasImagem.find((item) => item.tabela === "products");
  expect(escrita?.filtros["image_status"]).toBe("eq.not_found");
});

test("Revisar imagens continua mostrando os outros itens depois de descartar um", async ({
  page,
}) => {
  const emRevisao = PRODUTOS.slice(0, 2).map((produto) => ({
    ...produto,
    image_status: "pending_approval",
  })) as ProdutoFalso[];
  const supabase = await prepararSupabaseFalso(page, { produtos: emRevisao });
  await contagensComFila(page);
  for (const [indice, produto] of emRevisao.entries())
    supabase.candidatosImagem.push({
      id: `cand-${indice}`,
      product_id: produto.id,
      url: `https://zaffari.vteximg.com.br/arquivos/ids/${indice}/foto.jpg`,
      title: `Detergente Teste ${indice}`,
      source: "zaffari",
      score: 45,
      score_details: [],
      width: 1000,
      height: 1000,
      background_score: 1,
      status: "pending",
      created_at: "2026-12-14T00:00:00Z",
    });
  await page.route("https://zaffari.vteximg.com.br/**", (route) => route.abort());
  // Como o PostgREST: a lista de revisão só traz quem ainda está em revisão.
  await page.route("https://mock.supabase.co/rest/v1/products**", (route) => {
    const url = new URL(route.request().url());
    if (
      route.request().method() !== "GET" ||
      url.searchParams.get("image_status") !== "eq.pending_approval"
    )
      return route.fallback();
    const saiu = new Set(
      supabase.escritasImagem
        .filter((escrita) => escrita.tabela === "products")
        .map((escrita) => escrita.filtros["id"]?.replace(/^eq\./, "")),
    );
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(emRevisao.filter((produto) => !saiu.has(produto.id))),
    });
  });
  // Depois da primeira carga, a lista de candidatos demora a voltar (como na rede real).
  let cargas = 0;
  await page.route("https://mock.supabase.co/rest/v1/image_candidates**", async (route) => {
    if (route.request().method() === "GET" && (route.request().headers()["accept"] ?? "") !== "")
      if (cargas++ > 0) await new Promise((resolver) => setTimeout(resolver, 1_500));
    await route.fallback();
  });

  await page.goto("/catalogo");
  await page.getByRole("button", { name: /Revisar imagens/ }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("DETERGENTE TESTE 500ML 1")).toBeVisible();

  await modal.getByRole("button", { name: "Não serve" }).first().click();
  // Enquanto recarrega, o item que sobrou não some nem vira "nenhuma imagem".
  for (let vez = 0; vez < 30; vez += 1) {
    expect(await modal.getByText("Nenhuma imagem aguardando revisão nesta seleção.").count()).toBe(
      0,
    );
    expect(await modal.getByText("DETERGENTE TESTE 500ML 1").count()).toBe(1);
    await page.waitForTimeout(100);
  }
  await expect(page.getByText("Candidato rejeitado.")).toBeVisible();
  await expect(modal.getByText("DETERGENTE TESTE 500ML 0")).toHaveCount(0);
  await expect(modal.getByText("DETERGENTE TESTE 500ML 1")).toBeVisible();
});

test("Revisar imagens avisa quando a marca ou o peso do achado são outros", async ({ page }) => {
  const emRevisao = PRODUTOS.slice(0, 2).map((produto) => ({
    ...produto,
    image_status: "pending_approval",
  })) as ProdutoFalso[];
  const supabase = await prepararSupabaseFalso(page, { produtos: emRevisao });
  await contagensComFila(page);
  const detalhes = [
    // Como gravado pela busca no caso Mosmann 750g x Isabela 400g.
    [
      { rotulo: "Proteção · marca ou peso/volume diferente", pontos: 0 },
      { rotulo: "Identidade · contradictory", pontos: 0 },
      { rotulo: "Identidade · conflito em marca", pontos: 0 },
      { rotulo: "Identidade · conflito em medida", pontos: 0 },
    ],
    [{ rotulo: "Identidade · compatible", pontos: 0 }],
  ];
  for (const [indice, produto] of emRevisao.entries())
    supabase.candidatosImagem.push({
      id: `cand-${indice}`,
      product_id: produto.id,
      url: `https://zaffari.vteximg.com.br/arquivos/ids/${indice}/foto.jpg`,
      title: `Detergente Teste ${indice}`,
      source: "zaffari",
      score: 49,
      score_details: detalhes[indice],
      width: 1000,
      height: 1000,
      background_score: 1,
      status: "pending",
      created_at: "2026-12-14T00:00:00Z",
    });
  await page.route("https://zaffari.vteximg.com.br/**", (route) => route.abort());

  await page.goto("/catalogo");
  await page.getByRole("button", { name: /Revisar imagens/ }).click();
  const modal = page.getByRole("dialog");
  const comConflito = modal.locator("article").filter({ hasText: "DETERGENTE TESTE 500ML 0" });
  const semConflito = modal.locator("article").filter({ hasText: "DETERGENTE TESTE 500ML 1" });
  await expect(comConflito.getByText("Marca diferente · Peso/volume diferente")).toBeVisible();
  await expect(semConflito).toBeVisible();
  await expect(semConflito.getByText(/Marca diferente|Peso\/volume diferente/)).toHaveCount(0);
});
