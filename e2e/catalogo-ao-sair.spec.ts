import { expect, test, type Page } from "@playwright/test";
import { irPara, segurar } from "./apoio/portao";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

/**
 * Trabalho em andamento no Catálogo (lote de imagens e importação de vários
 * arquivos): trocar de aba não interrompe e sair da tela pede confirmação.
 */
const PRODUTOS: ProdutoFalso[] = Array.from({ length: 12 }, (_, i) => ({
  id: `lote-${i}`,
  internal_code: String(100 + i),
  ean: `78900000000${String(i).padStart(2, "0")}`,
  description: `DETERGENTE TESTE 500ML ${i}`,
  unit: "UN",
  unit_price: 5,
  cost: 2,
  category: "LIMPEZA",
}));

let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
});
test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

const dialogoSair = (page: Page) =>
  page
    .getByRole("dialog", { name: "Sair do Catálogo?" })
    .or(page.getByRole("alertdialog", { name: "Sair do Catálogo?" }));

async function abrirCatalogo(page: Page) {
  // Pelo menu, para o histórico ter uma tela anterior dentro do app.
  await page.goto("/painel");
  await irPara(page, "Catálogo");
  await expect(page.locator("tbody tr")).toHaveCount(PRODUTOS.length);
}

test.describe("lote de imagens", () => {
  /** Ids gravados com esse status pelo lote, na ordem. */
  const comStatus = (status: string) =>
    supabase.escritasImagem
      .filter(
        (escrita) =>
          escrita.tabela === "products" &&
          (escrita.corpo as Record<string, unknown> | null)?.["image_status"] === status,
      )
      .map((escrita) => escrita.filtros["id"]);
  const parar = (page: Page) => page.getByRole("button", { name: "Parar", exact: true });

  /** Lote rodando com as quatro primeiras buscas paradas no servidor. */
  async function iniciarLote(page: Page) {
    const buscas = await segurar(
      page,
      "**/_serverFn/**",
      () => true,
      (route) => route.fulfill({ status: 500, body: "{}" }),
    );
    await abrirCatalogo(page);
    await page.getByRole("button", { name: "Buscar imagens" }).click();
    await expect.poll(buscas.chegaram).toBe(4);
    await expect(parar(page)).toBeVisible();
    return buscas;
  }

  test("continua ao abrir Conflitos e voltar para Produtos", async ({ page }) => {
    const buscas = await iniciarLote(page);
    await page.getByRole("button", { name: /^Conflitos/ }).click();
    await expect(page.getByText("Nenhum conflito encontrado.")).toBeVisible();
    await page.getByRole("button", { name: "Produtos", exact: true }).click();

    await expect(parar(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Buscando..." })).toBeDisabled();
    expect(comStatus("pending")).toEqual([]);

    // Liberado, o mesmo lote vai até o fim: todos os produtos foram buscados.
    buscas.liberar();
    await expect(page.getByText(/Lote concluído/)).toBeVisible();
    expect(new Set(comStatus("processing")).size).toBe(PRODUTOS.length);
    await expect(parar(page)).toHaveCount(0);

    // Sem trabalho em andamento, sair não pergunta nada.
    await irPara(page, "Visão geral");
    await expect(page).toHaveURL(/\/painel$/);
  });

  test("continua com a aba Conflitos aberta", async ({ page }) => {
    const buscas = await iniciarLote(page);
    await page.getByRole("button", { name: /^Conflitos/ }).click();
    await expect(page.getByText("Nenhum conflito encontrado.")).toBeVisible();
    buscas.liberar();
    await expect.poll(() => new Set(comStatus("processing")).size).toBe(PRODUTOS.length);
  });

  test("Cancelar fica no Catálogo e o lote segue", async ({ page }) => {
    const buscas = await iniciarLote(page);
    await irPara(page, "Visão geral");
    await expect(dialogoSair(page)).toBeVisible();
    await dialogoSair(page).getByRole("button", { name: "Cancelar" }).click();

    await expect(dialogoSair(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(parar(page)).toBeVisible();
    expect(comStatus("pending")).toEqual([]);

    // O botão Voltar do navegador também pergunta.
    await page.goBack();
    await expect(dialogoSair(page)).toBeVisible();
    await dialogoSair(page).getByRole("button", { name: "Cancelar" }).click();
    await expect(page).toHaveURL(/\/catalogo$/);

    buscas.liberar();
    await expect(page.getByText(/Lote concluído/)).toBeVisible();
    expect(new Set(comStatus("processing")).size).toBe(PRODUTOS.length);
  });

  test("Parar e sair devolve à fila os que estavam em busca e só então navega", async ({
    page,
  }) => {
    await iniciarLote(page);
    const emBusca = comStatus("processing");
    expect(emBusca).toHaveLength(4);
    const devolucoes = await segurar(
      page,
      "**/rest/v1/products**",
      (route) =>
        route.request().method() === "PATCH" &&
        (route.request().postDataJSON() as Record<string, unknown>)["image_status"] === "pending",
    );
    await irPara(page, "Visão geral");
    await dialogoSair(page).getByRole("button", { name: "Parar e sair" }).click();

    await expect.poll(devolucoes.chegaram).toBeGreaterThan(0);
    await expect(page).toHaveURL(/\/catalogo$/);
    devolucoes.liberar();

    await expect(page).toHaveURL(/\/painel$/);
    expect(comStatus("pending").sort()).toEqual([...emBusca].sort());
    expect(comStatus("processing")).toHaveLength(4); // nenhum produto novo foi reservado
  });

  test("Sair da conta não é barrado pelo lote", async ({ page }) => {
    await iniciarLote(page);
    await page.locator(".app-sidebar").getByRole("button", { name: "Sair", exact: true }).click();
    await expect(page).toHaveURL(/\/auth/);
    await expect(page.getByLabel("E-mail")).toBeVisible();
    await expect(dialogoSair(page)).toHaveCount(0);
  });
});

test.describe("importação de vários arquivos", () => {
  const arquivo = (name: string, descricao: string, ean: string) => ({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from(
      `"Cód. Interno";"Código";"Código 2";"Descrição";"Un.";"Qtd."\n"1";"${ean}";"";"${descricao}";"UN";"5"`,
      "utf-8",
    ),
  });

  /** Três arquivos escolhidos, com a gravação do primeiro parada no banco. */
  async function iniciarImportacao(page: Page) {
    const gravados: string[] = [];
    const gravacao = await segurar(
      page,
      "**/rest/v1/rpc/import_catalog",
      (route) => route.request().method() === "POST",
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({
            id: `carga-${gravados.length}`,
            inserted_count: 1,
            updated_count: 0,
            ignored_count: 0,
            error_count: 0,
          }),
        });
        gravados.push((route.request().postDataJSON() as { p_file_name: string }).p_file_name);
      },
    );
    await abrirCatalogo(page);
    await page
      .locator('input[type="file"]')
      .setInputFiles([
        arquivo("HORTI.csv", "ALFACE CRESPA", "7891000000017"),
        arquivo("PADARIA.csv", "PAO FRANCES", "7891000000055"),
        arquivo("SALGADOS.csv", "BATATA PALHA", "7891000000031"),
      ]);
    await expect.poll(gravacao.chegaram).toBe(1);
    return { gravacao, gravados };
  }

  test("Cancelar fica no Catálogo e importa todos", async ({ page }) => {
    const { gravacao, gravados } = await iniciarImportacao(page);
    await irPara(page, "Visão geral");
    await expect(dialogoSair(page)).toBeVisible();
    await dialogoSair(page).getByRole("button", { name: "Cancelar" }).click();
    await expect(page).toHaveURL(/\/catalogo$/);
    gravacao.liberar();
    await expect(page.getByRole("dialog", { name: "Resultado da importação" })).toContainText(
      "3 de 3 arquivo(s) importado(s)",
    );
    expect(gravados).toEqual(["HORTI.csv", "PADARIA.csv", "SALGADOS.csv"]);
  });

  test("Parar e sair termina o arquivo atual, não começa outro e avisa", async ({ page }) => {
    const { gravacao, gravados } = await iniciarImportacao(page);
    const avisos = page.locator("[data-sonner-toast]");
    await irPara(page, "Visão geral");
    await dialogoSair(page).getByRole("button", { name: "Parar e sair" }).click();
    gravacao.liberar();

    await expect(page).toHaveURL(/\/painel$/);
    await expect(avisos.filter({ hasText: /^Importação interrompida/ })).toBeVisible();
    await expect(page.getByText(/AbortError/)).toHaveCount(0);
    expect(gravados).toEqual(["HORTI.csv"]);
    expect(gravacao.chegaram()).toBe(1);
  });
});
