import { expect, type Page } from "@playwright/test";
import { planilhaDeOfertas, type LinhaOferta } from "./planilha";
import { OFERTAS } from "./dados";

export const NOME_PLANILHA = "ofertas-teste.xlsx";

/** Abre a tela de ofertas e envia a planilha, como a pessoa faria. */
export async function enviarPlanilha(page: Page, linhas: LinhaOferta[] = OFERTAS) {
  await page.goto("/ofertas");
  await expect(page.getByRole("heading", { name: "Automação de ofertas" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: NOME_PLANILHA,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: planilhaDeOfertas(linhas),
  });
  await expect(page.getByText(`${linhas.length} oferta(s) processada(s)`)).toBeVisible();
}

/** Linha da tabela de ofertas pelo nome mostrado. */
export function linha(page: Page, nome: string) {
  return page.locator("tbody tr").filter({ hasText: nome });
}

/** Chip de filtro da revisão (ex.: "Com dúvida (1)"). */
export function chip(page: Page, rotulo: string) {
  return page.getByRole("button", { name: new RegExp(`^${rotulo} \\(\\d+\\)$`) });
}

export async function abrirOferta(page: Page, nome: string) {
  await linha(page, nome).getByText(nome, { exact: true }).first().click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: nome })).toBeVisible();
  return modal;
}
