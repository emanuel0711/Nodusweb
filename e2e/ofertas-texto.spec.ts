import { expect, test, type Page } from "@playwright/test";
import { CATALOGO, OFERTAS } from "./apoio/dados";
import { NOME_PLANILHA, abrirOferta, enviarPlanilha, linha } from "./apoio/fluxo";
import { planilhaDeOfertas } from "./apoio/planilha";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";

/** "Digitar ofertas": prévia, confirmação e a planilha que chega depois. */
let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: CATALOGO });
});
test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

const dialogo = (page: Page) => page.getByRole("dialog", { name: "Digitar ofertas" });
const naPrevia = (page: Page, nome: string) =>
  dialogo(page).locator("tbody tr").filter({ hasText: nome });

async function conferirTexto(page: Page, texto: string) {
  await page.getByRole("button", { name: "Digitar ofertas" }).click();
  await dialogo(page).getByLabel("Ofertas", { exact: true }).fill(texto);
  await dialogo(page).getByRole("button", { name: "Conferir ofertas" }).click();
  await expect(dialogo(page).getByRole("table")).toBeVisible();
}

async function digitar(page: Page, texto: string) {
  await conferirTexto(page, texto);
  await dialogo(page)
    .getByRole("button", { name: /^Adicionar/ })
    .click();
  await expect(dialogo(page)).toHaveCount(0);
}

const ofertasNaConta = () =>
  (supabase.banco.rascunho?.payload["ofertas"] ?? []) as { nome: string; origemId: string }[];

test("a prévia não muda a lista; adicionar leva as prontas e deixa as bloqueadas no campo", async ({
  page,
}) => {
  await page.goto("/ofertas");
  await conferirTexto(
    page,
    [
      "arroz alfa 5kg 27,90 clube 22,90 lim 5 cpf",
      "oleo gama soja 900ml 10,90",
      "sabao po delta 800g 12,90 clube",
      "feijao beta 1kg leve 3 pague 2 9,90",
    ].join("\n"),
  );

  const arroz = naPrevia(page, "arroz alfa 5kg");
  await expect(arroz).toContainText("ARROZ ALFA TIPO 1 5KG");
  await expect(arroz).toContainText("27,90");
  await expect(arroz).toContainText("22,90");
  await expect(arroz).not.toContainText("Conferir:");
  await expect(naPrevia(page, "oleo gama")).toContainText("Um preço só");
  await expect(naPrevia(page, "oleo gama")).toContainText("Sem preço clube");
  await expect(naPrevia(page, "sabao po")).toContainText("Não entra: Informe o preço normal.");
  await expect(naPrevia(page, "feijao beta")).toContainText("Não entra: Promoção por quantidade");

  // Fechar sem adicionar não muda nada, e o texto continua lá.
  await page.keyboard.press("Escape");
  await expect(dialogo(page)).toHaveCount(0);
  await expect(page.getByText("digite as ofertas para começar")).toBeVisible();
  await page.getByRole("button", { name: "Digitar ofertas" }).click();
  await dialogo(page).getByRole("button", { name: "Conferir ofertas" }).click();
  await dialogo(page).getByRole("button", { name: "Adicionar 2 ofertas" }).click();

  // As bloqueadas ficam para corrigir.
  const campo = dialogo(page).getByLabel("Ofertas", { exact: true });
  await expect(campo).toHaveValue(
    "sabao po delta 800g 12,90 clube\nfeijao beta 1kg leve 3 pague 2 9,90",
  );
  await expect(campo).toBeFocused();
  await expect(dialogo(page).getByRole("button", { name: /^Adicionar/ })).toBeDisabled();
  await campo.fill("sabao po delta 800g 14,90 clube 12,90");
  await expect(dialogo(page).getByRole("table")).toHaveCount(0);
  await dialogo(page).getByRole("button", { name: "Conferir ofertas" }).click();
  await dialogo(page).getByRole("button", { name: "Adicionar 1 oferta" }).click();
  await expect(dialogo(page)).toHaveCount(0);

  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.getByText("3 digitadas", { exact: true })).toBeVisible();
  // Cada linha tem a própria origem, e o histórico só registra arquivos.
  await expect.poll(() => ofertasNaConta().length).toBe(3);
  const origens = ofertasNaConta().map(({ origemId }) => origemId);
  expect(new Set(origens).size).toBe(3);
  for (const origem of origens) expect(origem).toMatch(/^texto-/);
  expect(supabase.execucoes).toEqual([]);

  await page.reload();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.getByText("3 digitadas", { exact: true })).toBeVisible();
});

test("junta com a planilha, avisa a repetida e usa os códigos lembrados", async ({ page }) => {
  await enviarPlanilha(page);
  const modal = await abrirOferta(page, "FEIJAO BETA 1KG");
  await modal.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await modal.getByRole("checkbox", { name: /FEIJAO BETA CARIOCA 1KG/ }).check();
  await modal.getByRole("button", { name: "Confirmar códigos" }).click();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);

  await conferirTexto(page, "feijao beta 1kg 9,90 clube 7,99");
  await expect(naPrevia(page, "feijao beta 1kg")).toContainText(
    "Repetida: já existe “FEIJAO BETA 1KG”.",
  );
  await dialogo(page).getByRole("button", { name: "Adicionar 1 oferta" }).click();

  await expect(page.locator("tbody tr")).toHaveCount(OFERTAS.length + 1);
  await expect(page.getByText(NOME_PLANILHA, { exact: true })).toBeVisible();
  await expect(page.getByText("1 digitada", { exact: true })).toBeVisible();
  // A escolha lembrada da planilha vale para a digitada, que entra no fim.
  await expect(page.locator("tbody tr").last()).toContainText("FEIJAO BETA CARIOCA 1KG");
  expect(supabase.execucoes).toHaveLength(1);
});

test("a planilha só substitui as digitadas depois da confirmação", async ({ page }) => {
  await page.goto("/ofertas");
  await digitar(page, "sabao po delta 800g 14,90 clube 12,90");

  const enviar = () =>
    page.locator('input[type="file"]').setInputFiles({
      name: NOME_PLANILHA,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: planilhaDeOfertas(OFERTAS),
    });
  const pergunta = page.getByRole("dialog", { name: "Substituir as ofertas digitadas?" });

  await enviar();
  await pergunta.getByRole("button", { name: "Cancelar" }).click();
  await expect(pergunta).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(linha(page, "sabao po delta 800g")).toBeVisible();
  expect(supabase.execucoes).toEqual([]);

  await enviar();
  await pergunta.getByRole("button", { name: "Substituir pela planilha" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(OFERTAS.length);
  await expect(linha(page, "sabao po delta 800g")).toHaveCount(0);

  // Sem digitadas na lista, a próxima planilha entra direto.
  await enviar();
  await expect.poll(() => supabase.execucoes.length).toBe(2);
  await expect(pergunta).toHaveCount(0);
});

test("390px: o diálogo cabe na tela e a prévia rola dentro dele", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ofertas");
  await conferirTexto(page, "arroz alfa 5kg 27,90 clube 22,90 lim 5 cpf");
  const larguras = await dialogo(page).evaluate((elemento) => ({
    caixa: elemento.getBoundingClientRect().width,
    sobra: elemento.scrollWidth - elemento.clientWidth,
  }));
  expect(larguras.caixa).toBeLessThanOrEqual(390);
  expect(larguras.sobra).toBe(0);
});
