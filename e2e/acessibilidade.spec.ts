import { expect, test, type Page } from "@playwright/test";
import {
  contornoDeFoco,
  contrasteDoTexto,
  MINIMO_COMPONENTE,
  MINIMO_TEXTO,
  tabularAte,
  usarTema,
} from "./apoio/contraste";
import { CATALOGO, OFERTAS } from "./apoio/dados";
import { enviarPlanilha, linha } from "./apoio/fluxo";
import { planilhaDeOfertas, type LinhaOferta } from "./apoio/planilha";
import { prepararSupabaseFalso } from "./apoio/supabase-falso";

/** Foco do teclado, contraste dos textos, tema do login e linhas de Ofertas pelo teclado. */
const TEMAS = ["light", "dark"] as const;

/** Preço Clube abaixo de 30% do normal: a linha mostra "Verificar leitura" e o motivo. */
const COM_LEITURA_DUVIDOSA: LinhaOferta[] = [
  ...OFERTAS,
  { descricao: "SABAO PO DELTA 800G", precoNormal: 14.9, precoPromocional: 2.9 },
];

const novoProduto = (page: Page) => page.getByRole("button", { name: "Novo produto" });

async function abrirCatalogo(page: Page) {
  await prepararSupabaseFalso(page, { produtos: CATALOGO });
  await page.goto("/catalogo");
  await expect(page.locator("tbody tr")).toHaveCount(CATALOGO.length);
}

for (const tema of TEMAS)
  test.describe(`tema ${tema}`, () => {
    test.beforeEach(({ page }) => usarTema(page, tema));

    test("o foco do teclado aparece nos botões e no fechar do modal", async ({ page }) => {
      await abrirCatalogo(page);
      const botoes = {
        "fantasma (menu)": page
          .locator(".app-sidebar")
          .getByRole("button", { name: /^Tema (claro|escuro)$/ }),
        contornado: page.getByRole("button", { name: "Importar CSV/Excel" }),
        principal: novoProduto(page),
      };
      for (const [nome, botao] of Object.entries(botoes)) {
        await tabularAte(page, botao);
        const foco = await contornoDeFoco(botao);
        expect.soft(foco.espessura, nome).toBeGreaterThanOrEqual(2);
        expect
          .soft(foco.contraste, `${nome}: ${foco.cor} sobre ${foco.fundo}`)
          .toBeGreaterThanOrEqual(MINIMO_COMPONENTE);
      }

      await page.keyboard.press("Enter");
      const modal = page.getByRole("dialog", { name: "Novo produto" });
      await expect(modal).toBeVisible();
      const fechar = modal.getByRole("button", { name: "Fechar" });
      await tabularAte(page, fechar);
      const foco = await contornoDeFoco(fechar);
      expect(foco.espessura).toBeGreaterThanOrEqual(2);
      expect(foco.contraste, `${foco.cor} sobre ${foco.fundo}`).toBeGreaterThanOrEqual(
        MINIMO_COMPONENTE,
      );
    });

    test("o botão principal mantém o laranja e o rótulo é legível", async ({ page }) => {
      await abrirCatalogo(page);
      const botao = novoProduto(page);
      await expect(botao).toHaveCSS(
        "background-color",
        tema === "light" ? "rgb(232, 111, 24)" : "rgb(255, 138, 61)",
      );
      const rotulo = await contrasteDoTexto(botao);
      expect(rotulo.contraste, `${rotulo.cor} sobre ${rotulo.fundo}`).toBeGreaterThanOrEqual(
        MINIMO_TEXTO,
      );
    });

    test("motivos de revisão são legíveis em Ofertas", async ({ page }) => {
      await prepararSupabaseFalso(page, { produtos: CATALOGO });
      await enviarPlanilha(page, COM_LEITURA_DUVIDOSA);
      const sabao = linha(page, "SABAO PO DELTA 800G");
      await page.mouse.move(0, 0);
      const textos = {
        selo: sabao.getByText("Verificar leitura"),
        "motivo da leitura": sabao.getByText("Clube abaixo de 30% do preço normal."),
        "motivo da dúvida": linha(page, "FEIJAO BETA 1KG").locator(".ofertas-tabela__motivo"),
        "resumo da planilha": page.getByTestId("resumo-leitura").getByText("Leitura da planilha:"),
      };
      for (const [nome, texto] of Object.entries(textos)) {
        const medida = await contrasteDoTexto(texto);
        expect
          .soft(medida.contraste, `${nome}: ${medida.cor} sobre ${medida.fundo}`)
          .toBeGreaterThanOrEqual(MINIMO_TEXTO);
      }

      await sabao.getByText("SABAO PO DELTA 800G", { exact: true }).first().click();
      const aviso = page.getByRole("dialog").getByTestId("motivos-leitura");
      await expect(aviso).toBeVisible();
      const medida = await contrasteDoTexto(aviso);
      expect(medida.contraste, `${medida.cor} sobre ${medida.fundo}`).toBeGreaterThanOrEqual(
        MINIMO_TEXTO,
      );
    });

    test("o status que pede escolha é legível na Reativação", async ({ page }) => {
      await prepararSupabaseFalso(page, { produtos: CATALOGO });
      await page.goto("/reativacao");
      await page.getByTestId("reativacao-sexta-arquivo").setInputFiles({
        name: "SEXTA.xlsx",
        mimeType: "application/octet-stream",
        buffer: planilhaDeOfertas(OFERTAS),
      });
      await page.getByTestId("reativacao-arquivos").setInputFiles(
        [24.9, 23.9].map((precoPromocional, i) => ({
          name: `CLUBE ${i + 1}.xlsx`,
          mimeType: "application/octet-stream",
          buffer: planilhaDeOfertas([
            { descricao: "ARROZ ALFA 5KG", precoNormal: 27.9, precoPromocional },
          ]),
        })),
      );
      const ambiguo = page.locator('div[data-status="ambiguo"]');
      await expect(ambiguo).toHaveCount(1);
      await page.mouse.move(0, 0);
      const medida = await contrasteDoTexto(ambiguo.locator("span.font-medium").first());
      expect(medida.contraste, `${medida.cor} sobre ${medida.fundo}`).toBeGreaterThanOrEqual(
        MINIMO_TEXTO,
      );
    });

    test("o aviso de estoque antigo é legível no histórico", async ({ page }) => {
      await prepararSupabaseFalso(page, { produtos: CATALOGO });
      await page.route("https://mock.supabase.co/rest/v1/catalog_imports*", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify([
            {
              id: "carga-1",
              file_name: "LIMPEZA.csv",
              category: "LIMPEZA",
              inserted_count: 1,
              updated_count: 0,
              ignored_count: 0,
              error_count: 0,
              stock_updated_at: null,
              stock_covered_count: 0,
              product_count: 1,
              created_at: "2026-12-01T12:00:00Z",
              undone_at: null,
            },
          ]),
        }),
      );
      await page.goto("/historico-importacoes");
      const aviso = page.getByText("Sem data de estoque");
      await expect(aviso).toBeVisible();
      const medida = await contrasteDoTexto(aviso);
      expect(medida.contraste, `${medida.cor} sobre ${medida.fundo}`).toBeGreaterThanOrEqual(
        MINIMO_TEXTO,
      );
    });
  });

test.describe("login segue o tema salvo, não o do sistema", () => {
  for (const [salvo, sistema, painel] of [
    ["light", "dark", "rgb(255, 250, 246)"],
    ["dark", "light", "rgb(25, 25, 27)"],
  ] as const)
    for (const largura of [1366, 390])
      test(`salvo ${salvo}, sistema ${sistema}, ${largura}px`, async ({ page }) => {
        await usarTema(page, salvo, sistema);
        await page.setViewportSize({ width: largura, height: 844 });
        await page.goto("/auth");
        await expect(page.getByLabel("E-mail")).toBeVisible();
        await expect(page.locator(".auth-form-panel")).toHaveCSS("background-color", painel);
        await expect(page.locator("html")).toHaveCSS("color-scheme", salvo);
        const texto = await contrasteDoTexto(page.getByRole("heading", { level: 2 }));
        expect(texto.contraste).toBeGreaterThanOrEqual(MINIMO_TEXTO);
      });
});

test.describe("linhas de Ofertas pelo teclado", () => {
  test.beforeEach(async ({ page }) => {
    await prepararSupabaseFalso(page, { produtos: CATALOGO });
    await enviarPlanilha(page);
  });

  for (const tecla of ["Enter", "Space"])
    test(`Tab chega à linha, ${tecla} abre os detalhes e Esc devolve o foco`, async ({ page }) => {
      const arroz = linha(page, "ARROZ ALFA 5KG");
      await tabularAte(page, arroz);
      const foco = await contornoDeFoco(arroz);
      expect(foco.espessura).toBeGreaterThanOrEqual(2);
      expect(foco.contraste, `${foco.cor} sobre ${foco.fundo}`).toBeGreaterThanOrEqual(
        MINIMO_COMPONENTE,
      );

      await page.keyboard.press(tecla);
      const modal = page.getByRole("dialog");
      await expect(modal.getByRole("heading", { name: "ARROZ ALFA 5KG" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(modal).toHaveCount(0);
      await expect(arroz).toBeFocused();
    });

  test("os campos têm nome e Enter neles não abre os detalhes", async ({ page }) => {
    await page.route("https://imagens.example.test/**", (route) => route.abort());
    const arroz = linha(page, "ARROZ ALFA 5KG");
    const codigos = arroz.getByRole("textbox", { name: /código.*ARROZ ALFA 5KG/i });
    const imagem = arroz.getByRole("textbox", { name: /imagem.*ARROZ ALFA 5KG/i });
    await expect(codigos).toHaveValue("7891000100011");
    await expect(imagem).toHaveValue("");

    // Enter e espaço ficam no campo; um clique na linha em seguida ainda abre só ela.
    await codigos.press("Enter");
    await imagem.fill("https://imagens.example.test/arroz");
    await imagem.press("Space");
    await imagem.press("Enter");
    await expect(imagem).toHaveValue("https://imagens.example.test/arroz ");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await linha(page, "FEIJAO BETA 1KG")
      .getByText("FEIJAO BETA 1KG", { exact: true })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(
      page.getByRole("dialog").getByRole("heading", { name: "FEIJAO BETA 1KG" }),
    ).toBeVisible();
  });
});

for (const largura of [1366, 390])
  test(`o fundo dos modais é escuro e sem desfoque a ${largura}px`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 844 });
    await abrirCatalogo(page);
    await novoProduto(page).click();
    const fundo = page.locator('[data-slot="dialog-overlay"]');
    await expect(fundo).toBeVisible();
    await expect(fundo).toHaveCSS("backdrop-filter", "none");
    const cor = await fundo.evaluate((el) => getComputedStyle(el).backgroundColor);
    const [, r, g, b, alfa] = cor.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/) ?? [];
    expect([r, g, b], cor).toEqual(["0", "0", "0"]);
    // Sem o desfoque, só a cor separa o modal da página.
    expect(Number(alfa ?? 1), cor).toBeGreaterThanOrEqual(0.4);
  });
