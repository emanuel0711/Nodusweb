import { expect, test, type Browser } from "@playwright/test";
import { CATALOGO } from "./apoio/dados";
import { abrirOferta, enviarPlanilha, linha } from "./apoio/fluxo";
import {
  criarBancoFalso,
  prepararSupabaseFalso,
  type BancoFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

/** Um "computador": navegador sem nada salvo, ligado à mesma conta falsa. */
async function computador(browser: Browser, banco: BancoFalso, abertos: SupabaseFalso[]) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  abertos.push(await prepararSupabaseFalso(page, { produtos: CATALOGO, banco }));
  return page;
}

let abertos: SupabaseFalso[] = [];
test.beforeEach(() => {
  abertos = [];
});
test.afterEach(() => {
  for (const supabase of abertos) expect(supabase.bloqueados).toEqual([]);
});

test("o rascunho e as revisões seguem para outro computador", async ({ browser }) => {
  const banco = criarBancoFalso();
  const casa = await computador(browser, banco, abertos);
  await enviarPlanilha(casa);
  const oleo = await abrirOferta(casa, "OLEO GAMA SOJA 900ML");
  await oleo.getByRole("button", { name: /Custo conferido, manter na oferta/ }).click();
  await casa.keyboard.press("Escape");

  // O rascunho e a conferência de custo chegam à conta.
  await expect
    .poll(() => (banco.rascunho?.payload["ofertas"] as unknown[] | undefined)?.length)
    .toBe(3);
  // Memória do custo conferido (chave = nome base da oferta).
  await expect
    .poll(() =>
      [...banco.memorias.keys()].some((id) => id.startsWith("custo|") && id.includes("oleo")),
    )
    .toBe(true);
  await expect
    .poll(() => JSON.stringify(banco.rascunho?.payload["ofertas"] ?? []).includes("custoConferido"))
    .toBe(true);

  const trabalho = await computador(browser, banco, abertos);
  await trabalho.goto("/ofertas");
  await expect(trabalho.locator("tbody tr")).toHaveCount(3);
  await expect(trabalho.getByText("ofertas-teste.xlsx", { exact: true })).toBeVisible();
  await expect(linha(trabalho, "OLEO GAMA SOJA 900ML")).not.toContainText("Custo > Clube");

  // Só abrir e recarregar não grava de novo na conta.
  const revisao = banco.rascunho?.revision;
  await trabalho.reload();
  await expect(trabalho.locator("tbody tr")).toHaveCount(3);
  await trabalho.waitForTimeout(3_000);
  expect(banco.rascunho?.revision).toBe(revisao);
});

test("quando os dois computadores mudaram o rascunho, a pessoa escolhe qual fica", async ({
  browser,
}) => {
  const banco = criarBancoFalso();
  const casa = await computador(browser, banco, abertos);
  await enviarPlanilha(casa);
  await expect.poll(() => banco.rascunho?.revision).toBe(1);

  const trabalho = await computador(browser, banco, abertos);
  await trabalho.goto("/ofertas");
  await expect(trabalho.locator("tbody tr")).toHaveCount(3);

  // Em casa, uma linha sai (e vai para a conta).
  await linha(casa, "ARROZ ALFA 5KG").getByRole("button", { name: "Remover item" }).click();
  await expect.poll(() => banco.rascunho?.revision).toBe(2);

  // No trabalho, sem ter visto isso, outra linha sai: as duas versões mudaram.
  await linha(trabalho, "FEIJAO BETA 1KG").getByRole("button", { name: "Remover item" }).click();
  const aviso = trabalho.getByRole("alert").filter({ hasText: "outro computador" });
  await expect(aviso).toBeVisible();
  expect(banco.rascunho?.revision).toBe(2); // nada foi sobrescrito

  await aviso.getByRole("button", { name: "Usar a versão da conta" }).click();
  await expect(aviso).toBeHidden();
  await expect(trabalho.locator("tbody tr")).toHaveCount(2);
  await expect(linha(trabalho, "ARROZ ALFA 5KG")).toHaveCount(0);
  await expect(linha(trabalho, "FEIJAO BETA 1KG")).toHaveCount(1);
});

test("no conflito, manter a versão da tela grava ela na conta", async ({ browser }) => {
  const banco = criarBancoFalso();
  const casa = await computador(browser, banco, abertos);
  await enviarPlanilha(casa);
  await expect.poll(() => banco.rascunho?.revision).toBe(1);
  const trabalho = await computador(browser, banco, abertos);
  await trabalho.goto("/ofertas");
  await expect(trabalho.locator("tbody tr")).toHaveCount(3);

  await linha(casa, "ARROZ ALFA 5KG").getByRole("button", { name: "Remover item" }).click();
  await expect.poll(() => banco.rascunho?.revision).toBe(2);
  await linha(trabalho, "FEIJAO BETA 1KG").getByRole("button", { name: "Remover item" }).click();
  const aviso = trabalho.getByRole("alert").filter({ hasText: "outro computador" });
  await aviso.getByRole("button", { name: "Manter a desta tela" }).click();

  await expect.poll(() => banco.rascunho?.revision).toBe(3);
  const nomes = JSON.stringify(banco.rascunho?.payload["ofertas"]);
  expect(nomes).toContain("ARROZ ALFA 5KG");
  expect(nomes).not.toContain("FEIJAO BETA 1KG");
  await expect(trabalho.locator("tbody tr")).toHaveCount(2);
});
