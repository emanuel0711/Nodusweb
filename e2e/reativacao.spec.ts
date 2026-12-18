import { expect, test, type Page } from "@playwright/test";
import { lerPlanilha, planilhaDeOfertas, type LinhaOferta } from "./apoio/planilha";
import { CATALOGO, OFERTAS } from "./apoio/dados";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";
import { enviarPlanilha } from "./apoio/fluxo";

let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: CATALOGO });
});

test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

const CAMPANHA_A: LinhaOferta[] = [
  {
    descricao: "ARROZ ALFA 5KG",
    precoNormal: 27.9,
    precoPromocional: 24.9,
    limite: "LIMITE DE 06 UNDS POR CPF",
  },
  { descricao: "FEIJAO BETA 1KG", precoNormal: 9.9, precoPromocional: 8.49 },
];
const CAMPANHA_B: LinhaOferta[] = [
  { descricao: "ARROZ ALFA 5KG", precoNormal: 27.9, precoPromocional: 23.9 },
];

/** Linha da comparação (não a lista dos cartões de planilha). */
function linha(page: Page, nome: string) {
  return page.locator("div[data-status]").filter({ hasText: nome });
}

async function abrirReativacao(page: Page) {
  // Navegação pelo menu: o rascunho de Ofertas é gravado ao sair da tela.
  await page.getByRole("link", { name: "Reativação" }).first().click();
  await expect(page.getByRole("heading", { name: "Reativação sexta e sábado" })).toBeVisible();
}

async function carregarCampanhas(page: Page) {
  await page.getByTestId("reativacao-arquivos").setInputFiles([
    {
      name: "CLUBE A.xlsx",
      mimeType: "application/octet-stream",
      buffer: planilhaDeOfertas(CAMPANHA_A),
    },
    {
      name: "CLUBE B.xlsx",
      mimeType: "application/octet-stream",
      buffer: planilhaDeOfertas(CAMPANHA_B),
    },
  ]);
  await expect(page.getByText("2 arquivo(s) lido(s).")).toBeVisible();
}

test("sem planilha, a aba pede o envio da sexta", async ({ page }) => {
  await page.goto("/reativacao");
  await expect(page.getByTestId("reativacao-sem-sexta")).toBeVisible();
});

test("cruza a sexta com as campanhas, resolve pendências e exporta só os prontos", async ({
  page,
}) => {
  await enviarPlanilha(page);
  await abrirReativacao(page);
  await page.getByRole("button", { name: "Usar a da aba Ofertas (3)" }).click();
  await expect(page.getByTestId("reativacao-sexta")).toContainText("aba Ofertas");
  await expect(page.getByText("3 itens", { exact: true })).toBeVisible();
  await carregarCampanhas(page);

  // Arroz com preços diferentes nas duas campanhas, feijão sem código em Ofertas,
  // óleo fora do lote.
  await expect(linha(page, "ARROZ ALFA 5KG")).toHaveAttribute("data-status", "ambiguo");
  await expect(linha(page, "FEIJAO BETA 1KG")).toHaveAttribute("data-status", "sem_codigo");
  await expect(linha(page, "OLEO GAMA SOJA 900ML")).toHaveAttribute("data-status", "so_sexta");
  await expect(page.getByTestId("reativacao-pendentes")).toHaveText("3 item(ns) pedem ação");

  // Filtro por status.
  await page.getByRole("button", { name: "Só sexta (1)" }).click();
  await expect(page.locator("div[data-status]")).toHaveCount(1);
  await page.getByRole("button", { name: /^Todos/ }).click();

  await linha(page, "ARROZ ALFA 5KG")
    .getByRole("button", { name: "ARROZ ALFA 5KG · CLUBE A.xlsx · R$ 24,90" })
    .click();
  await expect(linha(page, "ARROZ ALFA 5KG")).toHaveAttribute("data-status", "pronto");
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("Escolha manual");
  await linha(page, "OLEO GAMA SOJA 900ML").getByRole("checkbox").check();
  await expect(page.getByTestId("reativacao-pendentes")).toHaveText("1 item(ns) pedem ação");

  // O trabalho continua depois de recarregar.
  await page.reload();
  await expect(linha(page, "ARROZ ALFA 5KG")).toHaveAttribute("data-status", "pronto");
  await expect(linha(page, "OLEO GAMA SOJA 900ML")).toContainText("tratado");

  await page.getByLabel("Carrossel", { exact: true }).selectOption({ index: 1 });
  await page.getByRole("textbox", { name: "Ativação automática", exact: true }).fill("01/03/2030");
  await page.getByLabel("Hora de ativação automática (24 h)").fill("00:00");
  await page.getByRole("textbox", { name: "Inativar em", exact: true }).fill("03/03/2030");
  await page.getByLabel("Hora de inativar em (24 h)").fill("23:59");
  await page.getByRole("button", { name: "Exportar para o Clube" }).click();
  const confirmacao = page.getByRole("dialog");
  await expect(confirmacao).toContainText("Sem código: 1");
  await expect(confirmacao).toContainText("Só sexta: 1");
  const download = page.waitForEvent("download");
  await confirmacao.getByRole("button", { name: "Exportar" }).click();
  const arquivo = await download;

  const { readFile } = await import("node:fs/promises");
  const [cabecalho, ...linhas] = lerPlanilha(await readFile(await arquivo.path()));
  const coluna = (nome: string) => cabecalho!.indexOf(nome);
  expect(
    linhas.map((l) => ({
      nome: l[coluna("Nome")],
      preco: l[coluna("Preço")],
      promocional: l[coluna("Preço promocional")],
      limite: l[coluna("Limite por cliente")],
      codigos: l[coluna("Códigos dos produtos")],
    })),
  ).toEqual([
    { nome: "ARROZ ALFA 5KG", preco: 27.9, promocional: 24.9, limite: 6, codigos: "7891000100011" },
  ]);
});

test("planilha da sexta enviada direto na aba, sem passar por Ofertas", async ({ page }) => {
  await page.goto("/reativacao");
  await expect(page.getByTestId("reativacao-sem-sexta")).toBeVisible();
  await page.getByTestId("reativacao-sexta-arquivo").setInputFiles({
    name: "SEXTA E SABADO.xlsx",
    mimeType: "application/octet-stream",
    buffer: planilhaDeOfertas(OFERTAS),
  });
  await expect(
    page.getByText(`${OFERTAS.length} item(ns) lido(s) de SEXTA E SABADO.xlsx.`),
  ).toBeVisible();
  await expect(page.getByTestId("reativacao-sexta")).toContainText("enviada aqui");
  await carregarCampanhas(page);

  // Planilhas lado a lado: a sexta e as duas campanhas, cada uma com os seus itens.
  await expect(page.getByTestId("reativacao-campanha")).toHaveCount(2);
  await expect(page.getByTestId("reativacao-campanha").first()).toContainText(
    "1 usado(s) pela sexta",
  );

  // Mesmo cruzamento que pela aba Ofertas.
  await expect(linha(page, "ARROZ ALFA 5KG")).toHaveAttribute("data-status", "ambiguo");
  await expect(linha(page, "FEIJAO BETA 1KG")).toHaveAttribute("data-status", "sem_codigo");
  await expect(linha(page, "OLEO GAMA SOJA 900ML")).toHaveAttribute("data-status", "so_sexta");

  // A fonte enviada aqui sobrevive à recarga.
  await page.reload();
  await expect(page.getByTestId("reativacao-sexta")).toContainText("SEXTA E SABADO.xlsx");
  await expect(linha(page, "ARROZ ALFA 5KG")).toHaveAttribute("data-status", "ambiguo");
});

test("sexta enviada direto: escolhe os códigos no mesmo modal da aba Ofertas", async ({ page }) => {
  await page.goto("/reativacao");
  await page.getByTestId("reativacao-sexta-arquivo").setInputFiles({
    name: "SEXTA E SABADO.xlsx",
    mimeType: "application/octet-stream",
    buffer: planilhaDeOfertas(OFERTAS),
  });
  await carregarCampanhas(page);

  // FEIJAO BETA 1KG bate com carioca e preto, nenhum marcado sozinho.
  const feijao = linha(page, "FEIJAO BETA 1KG");
  await expect(feijao).toHaveAttribute("data-status", "sem_codigo");
  await feijao.getByRole("button", { name: "Revisar códigos" }).click();

  const modal = page.getByRole("dialog");
  await expect(modal).toContainText("Conferência do item da sexta");
  // Preço Clube da campanha (CLUBE A), não o da sexta.
  await expect(modal).toContainText("8.49");
  await modal.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await expect(modal.getByText("FEIJAO BETA CARIOCA 1KG")).toBeVisible();
  await expect(modal.getByText("FEIJAO BETA PRETO 1KG")).toBeVisible();
  await modal.getByRole("checkbox", { name: /FEIJAO BETA CARIOCA 1KG/ }).check();
  await modal.getByRole("button", { name: "Confirmar códigos" }).click();
  await expect(modal.getByRole("button", { name: "Códigos confirmados" })).toBeDisabled();
  await page.keyboard.press("Escape");

  await expect(feijao).toHaveAttribute("data-status", "pronto");

  // A escolha fica salva e volta marcada ao reabrir, depois de recarregar.
  await page.reload();
  await expect(feijao).toHaveAttribute("data-status", "pronto");
  await feijao.getByRole("button", { name: "Revisar códigos" }).click();
  await modal.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await expect(modal.getByRole("checkbox", { name: /FEIJAO BETA CARIOCA 1KG/ })).toBeChecked();
  await expect(modal.getByRole("checkbox", { name: /FEIJAO BETA PRETO 1KG/ })).not.toBeChecked();
});

test("sexta vinda da aba Ofertas: a revisão de códigos fica na aba Ofertas", async ({ page }) => {
  await enviarPlanilha(page);
  await abrirReativacao(page);
  await page.getByRole("button", { name: "Usar a da aba Ofertas (3)" }).click();
  await carregarCampanhas(page);
  await expect(linha(page, "FEIJAO BETA 1KG")).toBeVisible();
  await expect(page.getByRole("button", { name: "Revisar códigos" })).toHaveCount(0);
});
