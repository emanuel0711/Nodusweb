import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";
import { abrirOferta, chip, enviarPlanilha, linha } from "./apoio/fluxo";

/** Caso real: a planilha trouxe TALHARIM e o nome foi editado para ESPAGUETE. */
function massa(id: string, ean: string, sabor: string): ProdutoFalso {
  return {
    id,
    internal_code: id,
    ean,
    description: `MASSA FRESCA NONANELLA 400G ${sabor}`,
    unit: "UN",
    unit_price: 5.99,
    cost: 3.6,
    category: "MASSA RESFRIADA E CONGELADA",
    stock_quantity: 100,
  };
}
const MASSAS = [
  massa("65974", "7898013651585", "ESPAGUETE"),
  massa("65976", "7898013651592", "TALHARIM"),
];
const NOME_PLANILHA = "MASSA FRESCA NONANELLA 400G TALHARIM";
const NOME_EDITADO = "MASSA FRESCA NONANELLA 400G ESPAGUETE";

let supabase: SupabaseFalso;
test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: MASSAS });
});
test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

test("o nome editado sugere o produto do catálogo e só troca o código quando marcado", async ({
  page,
}) => {
  await enviarPlanilha(page, [
    { descricao: NOME_PLANILHA, precoNormal: 5.99, precoPromocional: 4.99 },
  ]);

  const modal = await abrirOferta(page, NOME_PLANILHA);
  await expect(modal.getByTestId("sugestao-nome-editado")).toHaveCount(0);
  await modal.getByRole("button", { name: "Editar nome" }).click();
  const campo = modal.getByRole("textbox", { name: "Nome da oferta" });
  await campo.fill(NOME_EDITADO);
  await campo.press("Enter");

  // O aviso aparece, mas os códigos continuam os da planilha.
  const aviso = modal.getByTestId("sugestao-nome-editado");
  await expect(aviso).toContainText(NOME_EDITADO);
  await expect(linha(page, NOME_EDITADO).locator(".ofertas-col--codigos input")).toHaveValue(
    "7898013651592",
  );

  await aviso.getByRole("button", { name: "Ver sugestões" }).click();
  const espaguete = modal.getByRole("checkbox", { name: /NONANELLA 400G ESPAGUETE/ });
  const talharim = modal.getByRole("checkbox", { name: /NONANELLA 400G TALHARIM/ });
  await expect(espaguete).not.toBeChecked();
  await expect(talharim).toBeChecked();
  await expect(modal.getByText("Sugerido pelo nome editado")).toBeVisible();

  await espaguete.check();
  await talharim.uncheck();
  await modal.getByRole("button", { name: "Voltar às informações" }).click();
  await expect(modal.getByTestId("sugestao-nome-editado")).toHaveCount(0);
  await page.keyboard.press("Escape");

  const linhaEditada = linha(page, NOME_EDITADO);
  await expect(linhaEditada.locator(".ofertas-col--codigos input")).toHaveValue("7898013651585");
  await expect(linhaEditada).toContainText(NOME_EDITADO);
});

async function editarNomeNoModal(modal: Locator, nome: string) {
  await modal.getByRole("button", { name: "Editar nome" }).click();
  const campo = modal.getByRole("textbox", { name: "Nome da oferta" });
  await campo.fill(nome);
  await campo.press("Enter");
}

const codigosDaLinha = (page: Page, nome: string) =>
  linha(page, nome).locator(".ofertas-col--codigos input");

test("reprocessa o match pelo nome editado sem reenviar a planilha", async ({ page }) => {
  await enviarPlanilha(page, [
    { descricao: NOME_PLANILHA, precoNormal: 5.99, precoPromocional: 4.99 },
  ]);
  await expect(chip(page, "Match desatualizado")).toHaveCount(0);

  const modal = await abrirOferta(page, NOME_PLANILHA);
  await editarNomeNoModal(modal, NOME_EDITADO);
  const aviso = modal.getByTestId("match-desatualizado");
  await expect(aviso).toContainText(NOME_PLANILHA);
  // O aviso também aparece na lista de códigos compatíveis.
  await modal.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await expect(aviso).toBeVisible();
  await aviso.getByRole("button", { name: "Reprocessar match" }).click();

  // Sem escolha manual, troca direto; o modal já mostra o resultado novo.
  await expect(page.getByText("Match reprocessado: códigos atualizados.")).toBeVisible();
  await expect(aviso).toHaveCount(0);
  await expect(modal.getByRole("checkbox", { name: /400G ESPAGUETE/ })).toBeChecked();
  await modal.getByRole("button", { name: "Voltar às informações" }).click();
  await expect(modal.getByText("Nome na planilha")).toBeVisible();
  await expect(modal.getByText(NOME_PLANILHA, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(codigosDaLinha(page, NOME_EDITADO)).toHaveValue("7898013651585");

  // Reabrir recalcula com o catálogo e mantém os códigos do nome editado.
  await page.reload();
  await expect(codigosDaLinha(page, NOME_EDITADO)).toHaveValue("7898013651585");
  await expect(linha(page, NOME_EDITADO)).not.toContainText("Match desatualizado");
});

test("pergunta antes de trocar códigos escolhidos à mão e permite desfazer", async ({ page }) => {
  await enviarPlanilha(page, [
    { descricao: NOME_PLANILHA, precoNormal: 5.99, precoPromocional: 4.99 },
  ]);
  const codigos = codigosDaLinha(page, NOME_PLANILHA);
  await codigos.fill("7898013651592;7898013651585");
  await codigos.blur();

  const editada = linha(page, NOME_EDITADO);
  await linha(page, NOME_PLANILHA)
    .getByRole("button", { name: /^Editar nome/ })
    .click();
  const campo = page.getByRole("textbox", { name: "Nome da oferta" });
  await campo.fill(NOME_EDITADO);
  await campo.press("Enter");
  await expect(editada).toContainText("Match desatualizado");
  await expect(chip(page, "Match desatualizado")).toHaveText("Match desatualizado (1)");

  const reprocessar = editada.getByRole("button", { name: "Reprocessar match" });
  const pergunta = page.getByRole("dialog", { name: "Trocar os códigos escolhidos à mão?" });
  await reprocessar.click();
  await expect(pergunta).toContainText("Atuais: 7898013651592; 7898013651585");
  await expect(pergunta).toContainText("Novos: 7898013651585");
  await pergunta.getByRole("button", { name: "Cancelar" }).click();
  await expect(codigosDaLinha(page, NOME_EDITADO)).toHaveValue("7898013651592;7898013651585");
  await expect(editada).toContainText("Match desatualizado");

  await reprocessar.click();
  await pergunta.getByRole("button", { name: "Trocar códigos" }).click();
  await expect(codigosDaLinha(page, NOME_EDITADO)).toHaveValue("7898013651585");
  await expect(chip(page, "Match desatualizado")).toHaveCount(0);

  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(codigosDaLinha(page, NOME_EDITADO)).toHaveValue("7898013651592;7898013651585");
  await expect(editada).toContainText("Match desatualizado");
});

test("pergunta por cima do modal aberto e mantém os códigos quando pedido", async ({ page }) => {
  await enviarPlanilha(page, [
    { descricao: NOME_PLANILHA, precoNormal: 5.99, precoPromocional: 4.99 },
  ]);
  const modal = await abrirOferta(page, NOME_PLANILHA);
  const confirmar = modal.getByRole("button", { name: "Confirmar revisão" });
  await confirmar.click();
  await editarNomeNoModal(modal, NOME_EDITADO);

  const aviso = page.getByTestId("match-desatualizado");
  await aviso.getByRole("button", { name: "Reprocessar match" }).click();
  const pergunta = page.getByRole("dialog", { name: "Trocar os códigos escolhidos à mão?" });
  await pergunta.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("heading", { name: NOME_EDITADO })).toBeVisible();
  await aviso.getByRole("button", { name: "Manter códigos" }).click();
  await expect(aviso).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(codigosDaLinha(page, NOME_EDITADO)).toHaveValue("7898013651592");
  await expect(linha(page, NOME_EDITADO)).not.toContainText("Match desatualizado");
});
