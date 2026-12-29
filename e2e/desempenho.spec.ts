import { expect, test, type Page } from "@playwright/test";
import { CATALOGO, OFERTAS } from "./apoio/dados";
import { linha, NOME_PLANILHA } from "./apoio/fluxo";
import { planilhaDeOfertas } from "./apoio/planilha";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

/**
 * O que cada tela baixa: a biblioteca de planilhas só quando um arquivo é lido
 * e o catálogo inteiro só na primeira vez. Confere quantidades, nunca tempos.
 */
const CATEGORIAS_FICTICIAS = ["BAZAR", "BEBIDAS", "PADARIA", "PERFUMARIA"];
const FICTICIOS: ProdutoFalso[] = Array.from({ length: 4000 }, (_, i) => ({
  id: `z-${String(i).padStart(5, "0")}`,
  internal_code: String(50_000 + i),
  ean: `789200${String(1_000_000 + i)}`,
  description: `ITEM FICTICIO ${String(i).padStart(5, "0")}`,
  unit: "UN",
  unit_price: 9.9,
  cost: 5,
  category: CATEGORIAS_FICTICIAS[i % CATEGORIAS_FICTICIAS.length]!,
  stock_quantity: 10,
}));
const PRODUTOS = [...CATALOGO, ...FICTICIOS];
const PAGINAS_DO_CATALOGO = Math.ceil(PRODUTOS.length / 1000);

let supabase: SupabaseFalso;

async function preparar(page: Page, produtos: ProdutoFalso[]) {
  supabase = await prepararSupabaseFalso(page, { produtos });
}

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

/** Pedidos de catálogo feitos durante `acao`: leituras de products e chamadas de funções. */
async function pedidosDurante(acao: () => Promise<void>) {
  const produtosAntes = supabase.consultasProdutos.length;
  const funcoesAntes = supabase.chamadasFuncoesCatalogo.length;
  await acao();
  return {
    produtos: supabase.consultasProdutos
      .slice(produtosAntes)
      .map((consulta) => new URLSearchParams(consulta)),
    funcoes: supabase.chamadasFuncoesCatalogo.slice(funcoesAntes).map(({ funcao }) => funcao),
  };
}

test.describe("biblioteca de planilhas", () => {
  /** Endereço do formato .xlsx que só existe no código da biblioteca, com qualquer nome de arquivo. */
  const MARCA_XLSX = "http://purl.oclc.org/ooxml/spreadsheetml/main";

  /** Acompanha os scripts baixados; a função devolvida diz quantos trazem a biblioteca. */
  function acompanharScripts(page: Page) {
    const corpos = new Map<string, Promise<string>>();
    page.on("response", (resposta) => {
      // 304 só confirma um script que já veio (e não traz corpo).
      if (new URL(resposta.url()).pathname.endsWith(".js") && resposta.ok())
        corpos.set(resposta.url(), resposta.text());
    });
    return async () => {
      const textos = await Promise.all(corpos.values());
      expect(textos.length).toBeGreaterThan(0);
      return textos.filter((texto) => texto.includes(MARCA_XLSX)).length;
    };
  }

  test("Reativação só baixa a biblioteca quando uma planilha é lida", async ({ page }) => {
    await preparar(page, CATALOGO);
    const scriptsComXlsx = acompanharScripts(page);
    await page.goto("/reativacao");
    await expect(page.getByTestId("reativacao-sem-sexta")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await scriptsComXlsx()).toBe(0);

    await page.getByTestId("reativacao-sexta-arquivo").setInputFiles({
      name: "SEXTA E SABADO.xlsx",
      mimeType: "application/octet-stream",
      buffer: planilhaDeOfertas(OFERTAS),
    });
    await expect(
      page.getByText(`${OFERTAS.length} item(ns) lido(s) de SEXTA E SABADO.xlsx.`),
    ).toBeVisible();
    expect(await scriptsComXlsx()).toBe(1);
  });
});

test.describe("catálogo já carregado", () => {
  /** Processa a planilha de ofertas, que cruza os itens com o catálogo inteiro. */
  async function processar(page: Page) {
    const aviso = page.getByText(`${OFERTAS.length} oferta(s) processada(s)`);
    await expect(aviso).toHaveCount(0);
    await page.locator('input[type="file"]').setInputFiles({
      name: NOME_PLANILHA,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: planilhaDeOfertas(OFERTAS),
    });
    await expect(aviso).toBeVisible();
  }

  /** Vence a validade de um minuto do catálogo (e o aviso do processamento anterior). */
  const passarUmMinuto = (page: Page) => page.clock.fastForward(61_000);

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await preparar(page, PRODUTOS);
    await page.goto("/ofertas");
    await expect(page.getByRole("heading", { name: "Automação de ofertas" })).toBeVisible();
    const primeira = await pedidosDurante(() => processar(page));
    expect(primeira.produtos).toHaveLength(PAGINAS_DO_CATALOGO);
    await passarUmMinuto(page);
  });

  test("sem alteração, pede só o resumo e nenhuma página de produtos", async ({ page }) => {
    const segunda = await pedidosDurante(() => processar(page));
    expect(segunda.funcoes).toEqual(["resumo_categorias_catalogo"]);
    expect(segunda.produtos).toEqual([]);
    await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("ARROZ ALFA TIPO 1 5KG");
  });

  test("com um produto alterado, recarrega só a categoria dele", async ({ page }) => {
    // Só a descrição muda, como ao desfazer uma importação: updated_at fica igual.
    const arroz = supabase.catalogo.find(({ id }) => id === "p-arroz")!;
    arroz.description = "ARROZ ALFA TIPO 1 PACOTE 5KG";

    const segunda = await pedidosDurante(() => processar(page));
    expect(segunda.funcoes).toContain("resumo_categorias_catalogo");
    expect(segunda.produtos.map((consulta) => consulta.get("category"))).toEqual(["eq.CEREAIS"]);
    await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("ARROZ ALFA TIPO 1 PACOTE 5KG");
  });
});

test.describe("tela do Catálogo", () => {
  test("nomes dos arquivos vêm de um resumo, sem ler os produtos", async ({ page }) => {
    await preparar(page, [...PRODUTOS, { ...FICTICIOS[0]!, id: "z-sem-arquivo", category: null }]);
    await page.goto("/catalogo");
    await expect(page.locator(".catalog-table tbody tr")).toHaveCount(20);
    const nomes = [...CATEGORIAS_FICTICIAS, "CEREAIS", "LIMPEZA", "MERCEARIA"].sort();
    await expect(
      page
        .getByRole("radiogroup", { name: "Filtrar por arquivo importado" })
        .first()
        .getByRole("radio"),
    ).toHaveText(["Todos", "Sem categoria", ...nomes]);
    await page.waitForLoadState("networkidle");

    expect(supabase.chamadasFuncoesCatalogo).toEqual([
      { funcao: "resumo_categorias_catalogo", inicio: 0 },
    ]);
    const colunas = supabase.consultasProdutos.map((consulta) =>
      new URLSearchParams(consulta).get("select"),
    );
    expect(colunas).not.toContain("category");
  });

  test("Conflitos mostra os mesmos grupos sem ler o catálogo inteiro", async ({ page }) => {
    const base = { ...FICTICIOS[0]!, category: "BAZAR" };
    await preparar(page, [
      ...PRODUTOS,
      // Mesma descrição sem acento e caixa, preços diferentes: conflito.
      { ...base, id: "c-1", ean: "111", description: "CAFÉ TESTE 500G", unit_price: 10 },
      { ...base, id: "c-2", ean: "222", description: "Cafe Teste 500g", unit_price: 12 },
      // Sem arquivo também forma grupo.
      { ...base, id: "c-3", ean: "333", description: "VELA TESTE", category: null, cost: 1 },
      { ...base, id: "c-4", ean: "444", description: "VELA TESTE", category: null, cost: 2 },
      // Dados iguais, arquivos diferentes ou outra descrição na tela: não é conflito.
      { ...base, id: "c-5", description: "COPO TESTE" },
      { ...base, id: "c-6", description: "COPO TESTE" },
      { ...base, id: "c-7", description: "PRATO TESTE", unit_price: 1 },
      { ...base, id: "c-8", description: "PRATO TESTE", unit_price: 2, category: "PADARIA" },
      { ...base, id: "c-9", description: "BALDE TESTE 5L", unit_price: 1 },
      { ...base, id: "c-10", description: "BALDE TESTE 5 L", unit_price: 2 },
    ]);
    await page.goto("/catalogo");
    await expect(page.locator(".catalog-table tbody tr")).toHaveCount(20);
    await page.waitForLoadState("networkidle");

    const abertura = await pedidosDurante(async () => {
      await page.getByRole("button", { name: /^Conflitos/ }).click();
      await expect(page.getByRole("button", { name: "Conflitos (2)" })).toBeVisible();
    });
    const grupos = page.locator(".catalog-conflicts tbody tr");
    await expect(grupos).toHaveCount(2);
    await expect(grupos.filter({ hasText: /caf[eé] teste 500g/i })).toContainText("BAZAR");
    await expect(grupos.filter({ hasText: "VELA TESTE" })).toContainText("Sem categoria");
    for (const codigo of ["111", "222", "333", "444"])
      await expect(grupos.getByRole("button", { name: codigo, exact: true })).toBeVisible();
    expect(abertura.funcoes).toEqual(["conflitos_catalogo"]);
    expect(abertura.produtos).toEqual([]);
  });
});
