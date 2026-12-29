import { expect, test, type Page } from "@playwright/test";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

const DETALHES_QUARENTENA = [
  { rotulo: "Identidade · contradictory", pontos: 0 },
  { rotulo: "Quarentena", pontos: 0 },
  { rotulo: "Quarentena · Marca diferente", pontos: 0 },
  { rotulo: "Quarentena · Peso/volume mais de 5% diferente", pontos: 0 },
];
const DETALHES_VALIDOS = [{ rotulo: "Identidade · unknown", pontos: 0 }];

type Rotulo = { rotulo: string };

function produto(id: string, description: string, image_status: string): ProdutoFalso {
  return {
    id,
    internal_code: id.replace(/\D/g, ""),
    ean: null,
    description,
    unit: "UN",
    unit_price: 1,
    cost: 1,
    category: "SALGADOS",
    image_status,
  };
}

function candidato(id: string, productId: string, title: string, score_details: Rotulo[]) {
  return {
    id,
    product_id: productId,
    url: `https://zaffari.vteximg.com.br/arquivos/ids/${id}/foto.jpg`,
    title,
    source: "zaffari",
    score: 49,
    score_details,
    width: 1000,
    height: 1000,
    background_score: 1,
    status: "pending",
    created_at: "2026-12-29T00:00:00Z",
  };
}

const emQuarentena = (linha: Record<string, unknown>) =>
  linha["status"] === "pending" &&
  (linha["score_details"] as Rotulo[]).some((item) => item.rotulo === "Quarentena");

/**
 * O Supabase falso não junta tabelas: responde aqui a consulta de produtos com
 * `image_candidates!inner`, como o PostgREST, a partir do estado em memória.
 */
async function simularDescartadas(page: Page, supabase: SupabaseFalso) {
  await page.route("https://mock.supabase.co/rest/v1/products**", (route) => {
    const pedido = route.request();
    const parametros = new URL(pedido.url()).searchParams;
    if (
      !["GET", "HEAD"].includes(pedido.method()) ||
      !parametros.get("select")?.includes("image_candidates!inner")
    )
      return route.fallback();
    expect(parametros.get("image_status")).toBe("in.(not_found,pending_approval)");
    expect(parametros.get("image_url")).toBe("is.null");
    expect(parametros.get("image_candidates.status")).toBe("eq.pending");
    expect(parametros.get("image_candidates.score_details")).toBe('cs.[{"rotulo":"Quarentena"}]');
    const linhas = supabase.catalogo
      .filter((item) => ["not_found", "pending_approval"].includes(item.image_status ?? ""))
      .map((item) => ({
        ...item,
        image_candidates: supabase.candidatosImagem.filter(
          (linha) => linha["product_id"] === item.id && emQuarentena(linha),
        ),
      }))
      .filter((item) => item.image_candidates.length > 0);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "access-control-allow-origin": "*",
        "access-control-expose-headers": "content-range",
        "content-range": linhas.length ? `0-${linhas.length - 1}/${linhas.length}` : "*/0",
      },
      ...(pedido.method() === "HEAD" ? {} : { body: JSON.stringify(linhas) }),
    });
  });
  await page.route("https://zaffari.vteximg.com.br/**", (route) => route.abort());
}

const botaoDescartadas = (page: Page, total: number) =>
  page.getByRole("button", { name: `Descartadas (${total})` });

test("Descartadas mostra os motivos e devolve a imagem para a revisão", async ({ page }) => {
  const supabase = await prepararSupabaseFalso(page, {
    produtos: [produto("p-1", "BATATA PALHA DELLA NONNA 80G", "not_found")],
  });
  supabase.candidatosImagem.push(
    candidato("c-1", "p-1", "Batata Palha Yoki Tradicional 195g", DETALHES_QUARENTENA),
  );
  await simularDescartadas(page, supabase);

  await page.goto("/catalogo");
  await botaoDescartadas(page, 1).click();
  const modal = page.getByRole("dialog", { name: "Descartadas automaticamente" });
  const cartao = modal.locator("article").filter({ hasText: "BATATA PALHA DELLA NONNA 80G" });
  await expect(cartao.getByText("Batata Palha Yoki Tradicional 195g")).toBeVisible();
  await expect(
    cartao.getByText("Marca diferente · Peso/volume mais de 5% diferente"),
  ).toBeVisible();

  await cartao.getByRole("button", { name: "Restaurar para revisão" }).click();
  await expect(page.getByText("Imagem devolvida para a revisão.")).toBeVisible();
  await expect(modal.getByText("Nenhuma imagem descartada nesta seleção.")).toBeVisible();

  // O produto muda antes do candidato: uma falha no meio não o esconde das duas telas.
  expect(supabase.escritasImagem.map((escrita) => escrita.tabela)).toEqual([
    "products",
    "image_candidates",
  ]);
  const [escritaProduto, escritaCandidato] = supabase.escritasImagem;
  expect(escritaProduto?.corpo).toMatchObject({ image_status: "pending_approval" });
  const rotulos = (escritaCandidato?.corpo as { score_details: Rotulo[] }).score_details.map(
    (item) => item.rotulo,
  );
  expect(rotulos).not.toContain("Quarentena");
  expect(rotulos).toContain("Quarentena · restaurada");

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Revisar imagens (1)" }).click();
  const revisao = page.getByRole("dialog", { name: "Revisar imagens" });
  await expect(revisao.getByText("Batata Palha Yoki Tradicional 195g")).toBeVisible();
});

test("Revisar imagens esconde o descartado e, sem outro para revisar, encerra o produto", async ({
  page,
}) => {
  const supabase = await prepararSupabaseFalso(page, {
    produtos: [produto("p-1", "CAPELETTI ITALIANY 500G FRANGO", "pending_approval")],
  });
  supabase.candidatosImagem.push(
    candidato("c-1", "p-1", "Capeletti de Frango Italiany 500g", DETALHES_VALIDOS),
    candidato("c-2", "p-1", "Capeletti de Carne Outra Marca 1kg", DETALHES_QUARENTENA),
  );
  await simularDescartadas(page, supabase);

  await page.goto("/catalogo");
  await page.getByRole("button", { name: "Revisar imagens (1)" }).click();
  const revisao = page.getByRole("dialog", { name: "Revisar imagens" });
  await expect(revisao.getByText("Capeletti de Frango Italiany 500g")).toBeVisible();
  await expect(revisao.getByText("Outras opções — clique para aprovar")).toHaveCount(0);

  await revisao.getByRole("button", { name: "Não serve" }).click();
  await expect(page.getByText("Candidato rejeitado.")).toBeVisible();
  expect(supabase.catalogo[0]?.image_status).toBe("not_found");
  // Só o candidato visível foi rejeitado; o descartado continua recuperável.
  expect(supabase.candidatosImagem.map((linha) => linha["status"])).toEqual([
    "rejected",
    "pending",
  ]);
  await page.keyboard.press("Escape");
  await expect(botaoDescartadas(page, 1)).toBeEnabled();
});

test("lote com só achados em conflito vai para Descartadas, e não para a revisão", async ({
  page,
}) => {
  const supabase = await prepararSupabaseFalso(page, {
    produtos: [produto("p-1", "BATATA PALHA DELLA NONNA 80G", "pending")],
  });
  await simularDescartadas(page, supabase);
  await page.route("**/_serverFn/**", (route) => {
    // Só a etapa do varejista envia `consultas`; as outras não acham nada.
    const varejista = (route.request().postData() ?? "").includes('"consultas"');
    const achado = {
      url: "https://zaffari.vteximg.com.br/arquivos/ids/9/foto.jpg",
      titulo: "Batata Palha Yoki Tradicional 195g",
      source: "zaffari",
      score: 0,
      scoreDetails: [],
      width: 1000,
      height: 1000,
      backgroundScore: 1,
      eanExato: false,
    };
    return route.fulfill({
      json: {
        result: {
          candidatos: varejista ? [achado] : [],
          tipoProduto: "industrializado",
          estrategia: "texto",
          falhaTransitoria: false,
          limite: null,
        },
      },
    });
  });

  await page.goto("/catalogo");
  await page.getByRole("button", { name: "Buscar imagens" }).click();
  await expect(page.getByText(/Lote concluído\..*descartad/)).toBeVisible();
  expect(supabase.catalogo[0]?.image_status).toBe("not_found");
  await expect(page.getByRole("button", { name: "Revisar imagens (0)" })).toBeDisabled();

  await botaoDescartadas(page, 1).click();
  const modal = page.getByRole("dialog", { name: "Descartadas automaticamente" });
  await expect(modal.getByText(/Peso\/volume mais de 5% diferente/)).toBeVisible();
});

test("Pesquisar novamente mantém a imagem restaurada e apaga as outras pendentes", async ({
  page,
}) => {
  const supabase = await prepararSupabaseFalso(page, {
    produtos: [produto("p-1", "BATATA PALHA DELLA NONNA 80G", "pending_approval")],
  });
  supabase.candidatosImagem.push(
    candidato("c-1", "p-1", "Batata Palha Yoki Tradicional 195g", [
      ...DETALHES_QUARENTENA.filter((item) => item.rotulo !== "Quarentena"),
      { rotulo: "Quarentena · restaurada" },
    ]),
    candidato("c-2", "p-1", "Batata Palha Nonna", DETALHES_VALIDOS),
  );
  await simularDescartadas(page, supabase);

  await page.goto("/catalogo");
  await page.getByRole("button", { name: "Revisar imagens (1)" }).click();
  await page
    .getByRole("dialog", { name: "Revisar imagens" })
    .getByRole("button", { name: "Pesquisar novamente" })
    .click();
  await expect(page.getByText("Produto devolvido para a fila.")).toBeVisible();
  expect(supabase.catalogo[0]?.image_status).toBe("pending");
  expect(supabase.candidatosImagem.map((linha) => linha["id"])).toEqual(["c-1"]);
});
