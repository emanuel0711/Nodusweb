import { expect, test, type Page } from "@playwright/test";
import { CATALOGO } from "./apoio/dados";
import { enviarPlanilha } from "./apoio/fluxo";
import type { LinhaOferta } from "./apoio/planilha";
import { prepararSupabaseFalso, type ProdutoFalso } from "./apoio/supabase-falso";

/**
 * Layout de Catálogo e Ofertas nos tamanhos de tela usados no dia a dia.
 * Confere que a tabela aparece cedo na tela, que os cabeçalhos não quebram
 * e que nada transborda na horizontal. Com LAYOUT_FOTOS=<pasta> também
 * salva capturas para comparação visual.
 */
const PASTA_FOTOS = process.env["LAYOUT_FOTOS"];

/** Telas: 80% de zoom é emulado como viewport / 0,8. */
const TELAS = [
  { nome: "1280x720", largura: 1280, altura: 720 },
  { nome: "1366x768", largura: 1366, altura: 768 },
  { nome: "1440x900", largura: 1440, altura: 900 },
  { nome: "1366x768-zoom80", largura: Math.round(1366 / 0.8), altura: Math.round(768 / 0.8) },
] as const;

/** 24 arquivos, como o catálogo real (um CSV por categoria). */
const CATEGORIAS = [
  "ACOUGUE",
  "BAZAR",
  "BEBIDAS",
  "BISCOITOS",
  "BOMBONIERE",
  "CEREAIS",
  "CONGELADOS",
  "DESCARTAVEIS",
  "DOCES",
  "ENLATADOS",
  "FRIOS E LATICINIOS",
  "HIGIENE",
  "HORTIFRUTI",
  "LIMPEZA",
  "MASSA RESFRIADA E CONGELADA",
  "MASSAS",
  "MATINAL",
  "MERCEARIA",
  "PADARIA",
  "PERFUMARIA",
  "PET",
  "SALGADOS",
  "TEMPEROS E CHAS",
  "UTILIDADES",
];
const PRODUTOS: ProdutoFalso[] = Array.from({ length: 48 }, (_, i) => ({
  id: `p-${i}`,
  internal_code: String(5000 + i),
  ean: `789100${String(1000000 + i)}`,
  description: `PRODUTO DE TESTE ${i + 1} ${i % 3 === 0 ? "COM DESCRIÇÃO MAIS LONGA 500G" : "1KG"}`,
  unit: "UN",
  unit_price: 9.9 + i,
  cost: 5 + i / 2,
  category: CATEGORIAS[i % CATEGORIAS.length]!,
  stock_quantity: 10 + i,
}));

const OFERTAS: LinhaOferta[] = [
  { descricao: "ARROZ ALFA 5KG", precoNormal: 27.9, precoPromocional: 22.9, limite: "5" },
  { descricao: "FEIJAO BETA 1KG", precoNormal: 9.9, precoPromocional: 7.49 },
  { descricao: "OLEO GAMA SOJA 900ML", precoNormal: 10.9, precoPromocional: 8.99 },
  ...Array.from({ length: 17 }, (_, i) => ({
    descricao: `OFERTA SEM CADASTRO ${i + 1} ${i % 2 ? "LATA 350ML" : "PACOTE 500G"}`,
    precoNormal: 12.9 + i,
    precoPromocional: 9.9 + i,
  })),
];

async function semTransbordo(page: Page) {
  const larguras = await page.evaluate(() => ({
    documento: document.documentElement.scrollWidth,
    janela: window.innerWidth,
  }));
  expect(larguras.documento).toBeLessThanOrEqual(larguras.janela);
}

/** Cabeçalhos de uma tabela que quebram em mais de uma linha ou ficam cortados. */
async function cabecalhosQuebrados(page: Page, seletor: string) {
  return page.locator(seletor).evaluateAll((celulas) =>
    celulas
      .filter((celula) => {
        const texto = (celula.textContent ?? "").trim();
        if (!texto) return false;
        const estilo = getComputedStyle(celula);
        const linha = parseFloat(estilo.lineHeight) || parseFloat(estilo.fontSize) * 1.3;
        const alvo = celula.querySelector("span, button, div") ?? celula;
        const faixa = document.createRange();
        faixa.selectNodeContents(alvo);
        const quebrou = faixa.getBoundingClientRect().height > linha * 1.5;
        return quebrou || celula.scrollWidth > celula.clientWidth + 1;
      })
      .map((celula) => (celula.textContent ?? "").trim()),
  );
}

for (const tela of TELAS) {
  test.describe(`tela ${tela.nome}`, () => {
    test.use({ viewport: { width: tela.largura, height: tela.altura } });

    test("Catálogo: tabela de produtos aparece na primeira dobra", async ({ page }) => {
      await prepararSupabaseFalso(page, { produtos: PRODUTOS });
      await page.goto("/catalogo");
      await expect(page.getByRole("heading", { name: "Imagens do catálogo" })).toBeVisible();
      await expect(page.locator("tbody tr").first()).toBeVisible();
      await page.waitForTimeout(400);
      if (PASTA_FOTOS) {
        await page.screenshot({ path: `${PASTA_FOTOS}/catalogo-${tela.nome}.png` });
        await page.locator("tbody tr").nth(1).hover();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${PASTA_FOTOS}/catalogo-${tela.nome}-hover.png` });
      }

      const topoTabela = await page.locator(".catalog-table thead").evaluate((el) => {
        return el.getBoundingClientRect().top;
      });
      // Com 24 arquivos importados, a tabela começa antes de 80% da altura da
      // janela e a primeira linha aparece (antes ficava abaixo da dobra em 1280x720).
      expect(topoTabela).toBeLessThan(tela.altura * 0.8);
      console.log(
        `[layout] ${tela.nome}: tabela do catálogo começa em ${Math.round(topoTabela)}px`,
      );
      expect(await cabecalhosQuebrados(page, ".catalog-table thead th")).toEqual([]);
      // Todas as colunas cabem: a tabela não rola de lado a partir de 1280px.
      expect(
        await page
          .locator(".catalog-table")
          .evaluate((tabela) => tabela.scrollWidth <= tabela.clientWidth),
      ).toBe(true);
      await semTransbordo(page);
    });

    test("Ofertas: cabeçalho em uma linha e várias ofertas visíveis", async ({ page }) => {
      await prepararSupabaseFalso(page, { produtos: CATALOGO });
      await enviarPlanilha(page, OFERTAS);
      await page.waitForTimeout(400);
      if (PASTA_FOTOS) {
        await page.screenshot({ path: `${PASTA_FOTOS}/ofertas-${tela.nome}.png` });
        await page.locator(".offers-table tbody tr").nth(2).hover();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${PASTA_FOTOS}/ofertas-${tela.nome}-hover.png` });
      }

      expect(await cabecalhosQuebrados(page, ".offers-table thead th")).toEqual([]);
      await semTransbordo(page);

      // O campo Códigos mostra um EAN de 13 dígitos inteiro.
      const campoCodigo = page
        .locator(".offers-table tbody tr")
        .first()
        .locator("td")
        .nth(6)
        .locator("input");
      await expect(campoCodigo).toHaveValue(/^\d{13}$/);
      expect(await campoCodigo.evaluate((campo) => campo.scrollWidth <= campo.clientWidth)).toBe(
        true,
      );

      const visiveis = await page.locator(".offers-table tbody tr").evaluateAll((linhas) => {
        const altura = window.innerHeight;
        return linhas.filter((linha) => linha.getBoundingClientRect().bottom <= altura).length;
      });
      expect(visiveis).toBeGreaterThanOrEqual(3);
      console.log(`[layout] ${tela.nome}: ${visiveis} ofertas visíveis`);
    });
  });
}
