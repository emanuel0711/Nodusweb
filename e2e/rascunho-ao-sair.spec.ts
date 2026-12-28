import { expect, test, type Page } from "@playwright/test";
import { CATALOGO } from "./apoio/dados";
import { enviarPlanilha, linha } from "./apoio/fluxo";
import { irPara, segurar } from "./apoio/portao";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";

/**
 * Sair de Ofertas no meio de uma conversa com a conta: nada do que a conta tem
 * nem do que a pessoa editou pode sumir sem aviso.
 */
const OUTRO_ARQUIVO = "do-outro-computador.xlsx";
const RASCUNHOS = "**/rest/v1/offer_drafts**";

let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: CATALOGO });
});
test.afterEach(() => {
  expect(supabase.bloqueados).toEqual([]);
});

/** O que este navegador anotou sobre a cópia da conta. */
function estadoLocal(page: Page) {
  return page.evaluate(() => {
    const chave = Object.keys(localStorage).find((nome) => nome.includes("nodus:rascunho-conta"));
    return chave
      ? (JSON.parse(localStorage.getItem(chave) ?? "null") as {
          revisao: number | null;
          pendente: boolean;
        } | null)
      : null;
  });
}

const nomeNaConta = () => supabase.banco.rascunho?.payload["nomeArquivo"];
const ofertasNaConta = () => JSON.stringify(supabase.banco.rascunho?.payload["ofertas"] ?? []);
const aviso = (page: Page) => page.getByRole("alert").filter({ hasText: "outro computador" });
const remover = (page: Page, nome: string) =>
  linha(page, nome).getByRole("button", { name: "Remover item" }).click();

/** Planilha enviada e já guardada na conta, sem nada pendente. */
async function comRascunhoSincronizado(page: Page) {
  await enviarPlanilha(page);
  await expect
    .poll(async () => {
      const estado = await estadoLocal(page);
      return Boolean(estado?.revisao) && estado?.revisao === supabase.banco.rascunho?.revision
        ? estado?.pendente
        : null;
    })
    .toBe(false);
}

/** Outro computador salva uma versão mais nova, com a primeira oferta a menos. */
function salvarDeOutroComputador() {
  const atual = supabase.banco.rascunho!;
  const payload = structuredClone(atual.payload);
  payload["nomeArquivo"] = OUTRO_ARQUIVO;
  payload["ofertas"] = (payload["ofertas"] as unknown[]).slice(1);
  supabase.banco.rascunho = { payload, revision: atual.revision + 5 };
  return atual.revision + 5;
}

/** Entra em Ofertas com a leitura da conta parada, para a resposta chegar depois de sair. */
async function segurarLeituraDaConta(page: Page) {
  let primeira = true;
  return segurar(page, RASCUNHOS, (route) => {
    const segura = primeira && route.request().method() === "GET";
    if (segura) primeira = false;
    return segura;
  });
}

test("versão da conta que chega depois de sair de Ofertas aparece na volta", async ({ page }) => {
  await comRascunhoSincronizado(page);
  await irPara(page, "Visão geral");
  await expect(page).toHaveURL(/\/painel$/);
  const revisaoNova = salvarDeOutroComputador();

  const leitura = await segurarLeituraDaConta(page);
  await irPara(page, "Ofertas");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect.poll(leitura.chegaram).toBe(1);
  await irPara(page, "Visão geral");
  await expect(page).toHaveURL(/\/painel$/);
  const resposta = page.waitForResponse(/offer_drafts/);
  leitura.liberar();
  await (await resposta).finished();

  // Voltar mostra a versão da conta (ou pergunta), nunca a antiga como se fosse a atual.
  await irPara(page, "Ofertas");
  const daConta = page.getByText(OUTRO_ARQUIVO, { exact: true });
  await expect(daConta.or(aviso(page)).first()).toBeVisible();
  await expect(linha(page, "ARROZ ALFA 5KG")).toHaveCount(0);

  // A próxima edição parte da versão da conta, sem trazer de volta o arquivo antigo.
  await remover(page, "FEIJAO BETA 1KG");
  await expect.poll(() => supabase.banco.rascunho?.revision).toBeGreaterThan(revisaoNova);
  expect(nomeNaConta()).toBe(OUTRO_ARQUIVO);
  expect(ofertasNaConta()).not.toContain("ARROZ ALFA 5KG");
  expect(ofertasNaConta()).toContain("OLEO GAMA SOJA 900ML");
});

test("editar logo na volta não grava por cima da versão mais nova da conta", async ({ page }) => {
  await comRascunhoSincronizado(page);
  await irPara(page, "Visão geral");
  const revisaoNova = salvarDeOutroComputador();

  const primeira = await segurarLeituraDaConta(page);
  await irPara(page, "Ofertas");
  await expect.poll(primeira.chegaram).toBe(1);
  await irPara(page, "Visão geral");
  await expect(page).toHaveURL(/\/painel$/);
  const resposta = page.waitForResponse(/offer_drafts/);
  primeira.liberar();
  await (await resposta).finished();

  // Na volta, a pessoa edita antes de a conferência com a conta terminar.
  const segunda = await segurarLeituraDaConta(page);
  await irPara(page, "Ofertas");
  await expect.poll(segunda.chegaram).toBe(1);
  await remover(page, "OLEO GAMA SOJA 900ML");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  segunda.liberar();

  // Ou a versão da conta entra na tela, ou a pessoa escolhe; ou então a conta foi trocada (falha).
  const contaOuAviso = page.getByText(OUTRO_ARQUIVO, { exact: true }).or(aviso(page)).first();
  await expect
    .poll(
      async () =>
        supabase.banco.rascunho?.revision !== revisaoNova || (await contaOuAviso.isVisible()),
    )
    .toBe(true);
  expect(nomeNaConta()).toBe(OUTRO_ARQUIVO);
});

test("sair logo depois de editar: a edição ainda chega à conta", async ({ page }) => {
  await comRascunhoSincronizado(page);
  const revisao = supabase.banco.rascunho!.revision;
  await remover(page, "ARROZ ALFA 5KG");
  await irPara(page, "Visão geral");
  await expect(page).toHaveURL(/\/painel$/);

  // Enviada na saída ou ainda pendente neste navegador; nunca dada como sincronizada.
  await expect
    .poll(async () =>
      (supabase.banco.rascunho?.revision ?? 0) > revisao
        ? true
        : (await estadoLocal(page))?.pendente,
    )
    .toBe(true);

  await irPara(page, "Ofertas");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect.poll(ofertasNaConta).not.toContain("ARROZ ALFA 5KG");
  await expect(aviso(page)).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(2);
});

test("editar e sair antes da primeira conferência com a conta não perde a edição", async ({
  page,
}) => {
  await comRascunhoSincronizado(page);
  await irPara(page, "Visão geral");

  const leitura = await segurarLeituraDaConta(page);
  await irPara(page, "Ofertas");
  await expect.poll(leitura.chegaram).toBe(1);
  await remover(page, "ARROZ ALFA 5KG");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await irPara(page, "Visão geral");
  await expect(page).toHaveURL(/\/painel$/);
  const resposta = page.waitForResponse(/offer_drafts/);
  leitura.liberar();
  await (await resposta).finished();

  await irPara(page, "Ofertas");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect.poll(ofertasNaConta).not.toContain("ARROZ ALFA 5KG");
});

test("sair com um envio em andamento não vira conflito na volta", async ({ page }) => {
  await comRascunhoSincronizado(page);
  const revisao = supabase.banco.rascunho!.revision;
  const envio = await segurar(page, RASCUNHOS, (route) => route.request().method() === "PATCH");
  await remover(page, "ARROZ ALFA 5KG");
  await expect.poll(envio.chegaram).toBe(1);
  await irPara(page, "Visão geral");
  await expect(page).toHaveURL(/\/painel$/);
  const resposta = page.waitForResponse((r) => r.request().method() === "PATCH");
  envio.liberar();
  await (await resposta).finished();
  await expect.poll(async () => (await estadoLocal(page))?.revisao).toBe(revisao + 1);

  await irPara(page, "Ofertas");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  // Uma nova edição segue normalmente para a conta.
  await remover(page, "FEIJAO BETA 1KG");
  await expect.poll(ofertasNaConta).not.toContain("FEIJAO BETA 1KG");
  await expect(aviso(page)).toHaveCount(0);
});
