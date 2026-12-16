import { expect, test } from "@playwright/test";
import {
  prepararSupabaseFalso,
  type ProdutoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";
import { abrirOferta, enviarPlanilha, linha } from "./apoio/fluxo";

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
