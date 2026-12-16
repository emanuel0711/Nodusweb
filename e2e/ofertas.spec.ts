import { expect, test } from "@playwright/test";
import { lerPlanilha } from "./apoio/planilha";
import { CATALOGO } from "./apoio/dados";
import { prepararSupabaseFalso, type SupabaseFalso } from "./apoio/supabase-falso";
import { NOME_PLANILHA, abrirOferta, chip, enviarPlanilha, linha } from "./apoio/fluxo";

let supabase: SupabaseFalso;

test.beforeEach(async ({ page }) => {
  supabase = await prepararSupabaseFalso(page, { produtos: CATALOGO });
});

test.afterEach(() => {
  // Nenhum pedido pode escapar para um Supabase real.
  expect(supabase.bloqueados).toEqual([]);
});

test("importa a planilha e mostra o cruzamento com o catálogo", async ({ page }) => {
  await enviarPlanilha(page);

  await expect(
    page.getByText("3 oferta(s) processada(s) — 2 com código encontrado."),
  ).toBeVisible();
  await expect(page.getByText(NOME_PLANILHA, { exact: true })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(linha(page, "ARROZ ALFA 5KG")).toContainText("ARROZ ALFA TIPO 1 5KG");
  await expect(linha(page, "FEIJAO BETA 1KG")).toContainText("Não encontrado");
  await expect(linha(page, "OLEO GAMA SOJA 900ML")).toContainText("Custo > Clube");
  await expect(chip(page, "Com dúvida")).toHaveText("Com dúvida (1)");
  await expect(chip(page, "Custo acima do Clube")).toHaveText("Custo acima do Clube (1)");

  // O histórico da planilha foi gravado com os totais.
  expect(supabase.execucoes).toEqual([
    expect.objectContaining({ file_name: NOME_PLANILHA, total_items: 3, matched_items: 2 }),
  ]);
});

test("confirma os códigos de uma oferta em dúvida", async ({ page }) => {
  await enviarPlanilha(page);

  const modal = await abrirOferta(page, "FEIJAO BETA 1KG");
  await modal.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await modal.getByRole("checkbox", { name: /FEIJAO BETA CARIOCA 1KG/ }).check();
  await modal.getByRole("button", { name: "Confirmar códigos" }).click();
  await expect(modal.getByRole("button", { name: "Códigos confirmados" })).toBeDisabled();
  await page.keyboard.press("Escape");

  await expect(linha(page, "FEIJAO BETA 1KG")).toContainText("FEIJAO BETA CARIOCA 1KG");
  await expect(chip(page, "Com dúvida")).toHaveText("Com dúvida (0)");
  // A escolha vai para a memória do servidor, para valer na próxima planilha.
  await expect.poll(() => supabase.escolhasDeCodigos.length).toBe(1);
  expect(supabase.escolhasDeCodigos[0]).toMatchObject({
    p_codes: [expect.stringMatching(/2001|7891000200018/)],
  });
});

test("edita o título do modal compondo com os sabores dos produtos vinculados", async ({
  page,
}) => {
  await enviarPlanilha(page);

  const modal = await abrirOferta(page, "FEIJAO BETA 1KG");
  // Sem 2+ códigos vinculados não há variantes abaixo do título.
  await expect(modal.getByRole("list", { name: "Variantes dos produtos vinculados" })).toHaveCount(
    0,
  );
  await modal.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await modal.getByRole("checkbox", { name: /FEIJAO BETA CARIOCA 1KG/ }).check();
  await modal.getByRole("checkbox", { name: /FEIJAO BETA PRETO 1KG/ }).check();
  await modal.getByRole("button", { name: "Voltar às informações" }).click();

  // As variantes aparecem logo abaixo do título; clicar numa abre a edição já com ela.
  const variantes = modal.getByRole("list", { name: "Variantes dos produtos vinculados" });
  await expect(variantes.getByRole("button")).toHaveText(["CARIOCA 1KG", "PRETO 1KG"]);
  await variantes.getByRole("button", { name: "PRETO 1KG" }).click();
  const campo = modal.getByRole("textbox", { name: "Nome da oferta" });
  await expect(campo).toHaveValue("FEIJAO BETA 1KG PRETO 1KG");
  await expect(campo).toBeFocused();
  await expect(variantes.getByRole("button", { name: "PRETO 1KG" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await modal.getByRole("button", { name: "Incluir todas no nome" }).click();
  await expect(campo).toHaveValue("FEIJAO BETA 1KG PRETO 1KG / CARIOCA 1KG");

  // Esc cancela só a edição, sem fechar o modal.
  await campo.press("Escape");
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("heading", { name: "FEIJAO BETA 1KG" })).toBeVisible();

  // Lápis ao lado do título, Enter salva.
  await modal.getByRole("button", { name: "Editar nome" }).click();
  await modal.getByRole("button", { name: "Incluir todas no nome" }).click();
  await campo.press("Enter");
  await expect(
    modal.getByRole("heading", { name: "FEIJAO BETA 1KG CARIOCA 1KG / PRETO 1KG" }),
  ).toBeVisible();
  await expect(modal.getByText("Nome exibido")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(linha(page, "FEIJAO BETA 1KG CARIOCA 1KG / PRETO 1KG")).toBeVisible();

  // "Nome da planilha" volta ao nome original.
  const reaberto = await abrirOferta(page, "FEIJAO BETA 1KG CARIOCA 1KG / PRETO 1KG");
  await reaberto.getByRole("button", { name: "Nome da planilha" }).click();
  await expect(reaberto.getByRole("heading", { name: "FEIJAO BETA 1KG" })).toBeVisible();
  await expect(reaberto.getByRole("button", { name: "Nome da planilha" })).toHaveCount(0);
});

test("códigos compatíveis mostram a descrição do catálogo, também de código digitado", async ({
  page,
}) => {
  await enviarPlanilha(page);
  const codigos = linha(page, "ARROZ ALFA 5KG").locator(".ofertas-col--codigos input");
  await codigos.fill("7891000100011;7891000200025");
  await codigos.blur();

  const modal = await abrirOferta(page, "ARROZ ALFA 5KG");
  await modal.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await expect(modal.getByRole("checkbox", { name: /FEIJAO BETA PRETO 1KG/ })).toBeChecked();
  await expect(modal.getByRole("checkbox", { name: /ARROZ ALFA TIPO 1 5KG/ })).toBeChecked();
  await expect(modal.getByText(/^Código \d+$/)).toHaveCount(0);
});

test("revisa o custo acima do preço Clube", async ({ page }) => {
  await enviarPlanilha(page);

  const modal = await abrirOferta(page, "OLEO GAMA SOJA 900ML");
  await modal.getByRole("button", { name: /Custo conferido, manter na oferta/ }).click();
  await page.keyboard.press("Escape");

  await expect(linha(page, "OLEO GAMA SOJA 900ML")).not.toContainText("Custo > Clube");
  await expect(chip(page, "Custo acima do Clube")).toHaveCount(0);
});

test("remove uma linha e desfaz a remoção", async ({ page }) => {
  await enviarPlanilha(page);

  await linha(page, "FEIJAO BETA 1KG").getByRole("button", { name: "Remover item" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.locator("tbody tr").nth(1)).toContainText("FEIJAO BETA 1KG");
});

test("a lixeira fica numa coluna estreita e só o botão remove", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await enviarPlanilha(page);

  const larguras = await page
    .locator("thead th")
    .evaluateAll((ths) => ths.map((th) => Math.round(th.getBoundingClientRect().width)));
  const [codigos = 0, url = 0, lixeira = Infinity] = larguras.slice(-3);
  expect(lixeira).toBeLessThanOrEqual(60);
  expect(codigos).toBeGreaterThan(lixeira * 1.5);
  expect(url).toBeGreaterThan(codigos);
  // "Tipo de produto" e os demais cabeçalhos cabem numa linha só.
  const tipo = page.locator("thead th").filter({ hasText: "Tipo de produto" });
  const linhasDoTipo = await tipo.evaluate((th) => {
    const faixa = document.createRange();
    faixa.selectNodeContents(th);
    return new Set([...faixa.getClientRects()].map((r) => Math.round(r.top))).size;
  });
  expect(linhasDoTipo).toBe(1);

  const celula = linha(page, "FEIJAO BETA 1KG").locator("td").last();
  const botao = celula.getByRole("button", { name: "Remover item" });
  const caixaBotao = await botao.boundingBox();
  const caixaCelula = await celula.boundingBox();
  expect(caixaBotao!.width).toBeLessThanOrEqual(40);
  expect(caixaBotao!.height).toBeLessThanOrEqual(40);

  // Clicar na borda da célula, fora do botão, não remove a linha.
  await celula.click({ position: { x: 2, y: 2 } });
  await celula.click({ position: { x: caixaCelula!.width - 2, y: caixaCelula!.height - 2 } });
  await page.keyboard.press("Escape");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Desfazer" })).toHaveCount(0);

  await botao.click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
});

test("o rascunho e as revisões sobrevivem ao recarregar a página", async ({ page }) => {
  await enviarPlanilha(page);
  const modal = await abrirOferta(page, "OLEO GAMA SOJA 900ML");
  await modal.getByRole("button", { name: /Custo conferido, manter na oferta/ }).click();
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await expect(page.getByText(NOME_PLANILHA, { exact: true })).toBeVisible();
  await expect(linha(page, "OLEO GAMA SOJA 900ML")).not.toContainText("Custo > Clube");
});

test("bloqueia a exportação com pendências e exporta o arquivo do Clube depois da revisão", async ({
  page,
}) => {
  await enviarPlanilha(page);

  const abrirExportacao = async () => {
    await page.getByRole("button", { name: "Baixar arquivo do Clube" }).click();
    const modal = page.getByRole("dialog", { name: "Configurar arquivo do Clube" });
    await expect(modal).toBeVisible();
    return modal;
  };
  const preencher = async (modal: Awaited<ReturnType<typeof abrirExportacao>>) => {
    await modal.getByLabel("Carrossel", { exact: true }).selectOption({ index: 1 });
    await modal
      .getByRole("textbox", { name: "Ativação automática", exact: true })
      .fill("01/03/2030");
    await modal.getByLabel("Hora de ativação automática (24 h)").fill("08:00");
    await modal.getByRole("textbox", { name: "Inativar em", exact: true }).fill("03/03/2030");
    await modal.getByLabel("Hora de inativar em (24 h)").fill("23:59");
  };

  // Com dúvida e custo acima do Clube pendentes, o arquivo não sai.
  let modal = await abrirExportacao();
  await preencher(modal);
  await modal.getByRole("button", { name: "Gerar planilha" }).click();
  await expect(page.getByText(/oferta\(s\) com custo acima do preço Clube/)).toBeVisible();
  await page.keyboard.press("Escape");

  // Revisão: código do feijão e custo do óleo.
  const feijao = await abrirOferta(page, "FEIJAO BETA 1KG");
  await feijao.getByRole("button", { name: "Ver códigos compatíveis" }).click();
  await feijao.getByRole("checkbox", { name: /FEIJAO BETA CARIOCA 1KG/ }).check();
  await feijao.getByRole("button", { name: "Confirmar códigos" }).click();
  await page.keyboard.press("Escape");
  const oleo = await abrirOferta(page, "OLEO GAMA SOJA 900ML");
  await oleo.getByRole("button", { name: /Custo conferido, manter na oferta/ }).click();
  await page.keyboard.press("Escape");

  modal = await abrirExportacao();
  const download = page.waitForEvent("download");
  await modal.getByRole("button", { name: "Gerar planilha" }).click();
  const arquivo = await download;
  await expect(page.getByText(/Planilha do Clube gerada/)).toBeVisible();

  const caminho = await arquivo.path();
  const { readFile } = await import("node:fs/promises");
  const [cabecalho, ...linhas] = lerPlanilha(await readFile(caminho));
  const coluna = (nome: string) => cabecalho!.indexOf(nome);
  const resumo = linhas.map((l) => ({
    nome: l[coluna("Nome")],
    preco: l[coluna("Preço")],
    promocional: l[coluna("Preço promocional")],
    limite: l[coluna("Limite por cliente")],
    tipo: l[coluna("Tipo do código")],
    codigos: l[coluna("Códigos dos produtos")],
    ativar: l[coluna("Ativar em")],
    inativar: l[coluna("Inativar em")],
  }));
  const periodo = { ativar: "01/03/2030 08:00:00", inativar: "03/03/2030 23:59:00" };
  expect(resumo).toEqual([
    {
      nome: "ARROZ ALFA 5KG",
      preco: 27.9,
      promocional: 22.9,
      limite: 5,
      tipo: "EAN",
      codigos: "7891000100011",
      ...periodo,
    },
    {
      nome: "FEIJAO BETA 1KG",
      preco: 9.9,
      promocional: 7.49,
      limite: 0,
      tipo: "EAN",
      codigos: "7891000200018",
      ...periodo,
    },
    {
      nome: "OLEO GAMA SOJA 900ML",
      preco: 10.9,
      promocional: 8.99,
      limite: 0,
      tipo: "EAN",
      codigos: "7891000300015",
      ...periodo,
    },
  ]);
  // O custo do catálogo nunca vai para o arquivo do Clube.
  expect(cabecalho!.some((nome) => /custo/i.test(String(nome)))).toBe(false);
  expect(JSON.stringify(linhas)).not.toContain("9.5");
  expect(arquivo.suggestedFilename()).toMatch(/\.xlsx$/);
});

test("usa a imagem da oferta no catálogo só depois de confirmar, e desfaz", async ({ page }) => {
  await enviarPlanilha(page);
  const nova = "https://imagens.example.test/arroz-alfa-5kg.jpg";
  const campoImagem = linha(page, "ARROZ ALFA 5KG").getByRole("textbox").last();
  await campoImagem.fill(nova);
  await campoImagem.press("Tab");

  const modal = await abrirOferta(page, "ARROZ ALFA 5KG");
  // Nada é gravado só por abrir a oferta ou trocar a imagem nela.
  expect(supabase.escritasImagem).toEqual([]);
  await modal.getByRole("button", { name: "Usar no catálogo" }).click();
  const grupo = modal.getByRole("group", { name: "Usar no catálogo" });
  await expect(grupo.getByRole("checkbox", { name: /ARROZ ALFA TIPO 1 5KG/ })).toBeChecked();
  await grupo.getByRole("button", { name: "Gravar no catálogo" }).click();

  await expect(modal.getByText("Imagem gravada no catálogo.")).toBeVisible();
  const produto = supabase.escritasImagem.find(
    (escrita) => escrita.tabela === "products" && escrita.metodo === "PATCH",
  );
  expect(produto).toMatchObject({
    filtros: { id: "eq.p-arroz" },
    corpo: { image_url: nova, image_status: "found" },
  });
  expect(supabase.candidatosImagem).toEqual([
    expect.objectContaining({
      product_id: "p-arroz",
      url: nova,
      source: "manual_oferta",
      status: "approved",
    }),
  ]);

  // Com o diálogo aberto, o desfazer fica no próprio diálogo.
  await modal.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByText("Imagem do catálogo restaurada.")).toBeVisible();
  await expect(modal.getByRole("button", { name: "Usar no catálogo" })).toBeVisible();
  const ultimaDoProduto = supabase.escritasImagem
    .filter((escrita) => escrita.tabela === "products")
    .at(-1);
  expect(ultimaDoProduto).toMatchObject({
    filtros: { id: "eq.p-arroz" },
    corpo: { image_url: null },
  });
  expect(supabase.candidatosImagem).toEqual([]);
});
