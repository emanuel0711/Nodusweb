import { expect, test, type Page } from "@playwright/test";
import {
  CODIGO_CERTO,
  fatorFalso,
  prepararSupabaseFalso,
  SEGREDO_FALSO,
  tokenFalso,
  type FatorFalso,
  type SupabaseFalso,
} from "./apoio/supabase-falso";

let supabase: SupabaseFalso;
test.afterEach(() => expect(supabase.bloqueados).toEqual([]));

async function preparar(page: Page, fatores: FatorFalso[], conectado = false) {
  supabase = await prepararSupabaseFalso(page, { produtos: [], fatores, conectado });
}

async function entrarComSenha(page: Page) {
  await page.getByLabel("E-mail").fill("teste@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("senha-de-teste");
  await page.getByRole("button", { name: "Entrar" }).click();
}

const etapaCodigo = (page: Page) => page.getByRole("heading", { name: "Digite o código." });
const painel = (page: Page) => page.getByRole("heading", { name: "Visão geral" });
const login = (page: Page) => page.getByRole("heading", { name: "Entrar no Nódus." });

async function informarCodigo(page: Page, codigo: string) {
  await page.getByLabel("Código de 6 dígitos").fill(codigo);
  await page.keyboard.press("Enter");
}

test("sem autenticador, o login pede só a senha", async ({ page }) => {
  await preparar(page, []);
  await page.goto("/auth");
  await entrarComSenha(page);
  await expect(painel(page)).toBeVisible();
});

test("com autenticador, o login pede o código e só entra com o certo", async ({ page }) => {
  await preparar(page, [fatorFalso("Autenticador 1")]);
  await page.goto("/auth");
  await entrarComSenha(page);
  await expect(etapaCodigo(page)).toBeVisible();
  await expect(page.getByLabel("Código de 6 dígitos")).toHaveAttribute(
    "autocomplete",
    "one-time-code",
  );

  await informarCodigo(page, "000000");
  await expect(page.getByText(/Código incorreto ou vencido/)).toBeVisible();
  await expect(etapaCodigo(page)).toBeVisible();
  expect(supabase.conta.consultasAcesso).toBe(0);

  await informarCodigo(page, CODIGO_CERTO);
  await expect(painel(page)).toBeVisible();
  // A sessão verificada continua valendo depois de recarregar.
  await page.reload();
  await expect(painel(page)).toBeVisible();
});

test("abrir o painel direto sem o código leva à etapa do código, também ao recarregar", async ({
  page,
}) => {
  await preparar(page, [fatorFalso("Autenticador 1")], true);
  await page.goto("/painel");
  await expect(etapaCodigo(page)).toBeVisible();
  await page.reload();
  await expect(etapaCodigo(page)).toBeVisible();
  expect(supabase.conta.consultasAcesso).toBe(0);
  await informarCodigo(page, CODIGO_CERTO);
  await expect(painel(page)).toBeVisible();
});

test("o código confirmado em uma aba libera a outra", async ({ context, page }) => {
  await preparar(page, [fatorFalso("Autenticador 1")]);
  const conta = supabase.conta;
  await page.goto("/auth");
  await entrarComSenha(page);
  await expect(etapaCodigo(page)).toBeVisible();

  const outra = await context.newPage();
  const supabaseOutra = await prepararSupabaseFalso(outra, {
    produtos: [],
    fatores: conta.fatores,
    conectado: false,
  });
  await outra.goto("/painel");
  await expect(etapaCodigo(outra)).toBeVisible();
  await informarCodigo(outra, CODIGO_CERTO);
  await expect(painel(outra)).toBeVisible();
  await expect(painel(page)).toBeVisible();
  expect(supabaseOutra.bloqueados).toEqual([]);
});

test("cancelar o código encerra a sessão e volta ao login", async ({ page }) => {
  await preparar(page, [fatorFalso("Autenticador 1")]);
  await page.goto("/auth");
  await entrarComSenha(page);
  await page.getByRole("button", { name: "Cancelar e voltar para o login" }).click();
  await expect(login(page)).toBeVisible();
  await page.goto("/painel");
  await expect(login(page)).toBeVisible();
});

test("falha ao conferir a sessão oferece nova tentativa e saída", async ({ page }) => {
  await preparar(page, [fatorFalso("Autenticador 1")], true);
  supabase.conta.foraDoAr = true;
  await page.goto("/painel");
  const falha = page.getByRole("alert").filter({ hasText: "Não deu para verificar." });
  await expect(falha).toBeVisible();

  supabase.conta.foraDoAr = false;
  await falha.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(etapaCodigo(page)).toBeVisible();

  supabase.conta.foraDoAr = true;
  await page.reload();
  await falha.getByRole("button", { name: "Sair" }).click();
  await expect(login(page)).toBeVisible();
});

test("ativar pelo perfil, adicionar outro e remover", async ({ page }) => {
  // Um cadastro abandonado não pode impedir o novo.
  await preparar(page, [fatorFalso("Autenticador 1", "unverified")]);
  await page.goto("/auth");
  await entrarComSenha(page);
  await page.getByRole("button", { name: "Abrir perfil" }).click();
  await page.getByRole("button", { name: "Verificação em duas etapas" }).click();
  await expect(page.getByText(/^Desativada\./)).toBeVisible();

  await page.getByRole("button", { name: "Ativar com aplicativo" }).click();
  const qr = page.getByRole("img", { name: /QR Code/ });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByText(SEGREDO_FALSO)).toBeVisible();
  await informarCodigo(page, "000000");
  await expect(page.getByText(/Código incorreto ou vencido/)).toBeVisible();
  await informarCodigo(page, CODIGO_CERTO);
  await expect(page.getByText(/^Autenticador ativado\./)).toBeVisible();
  await expect(page.getByText(/^Ativada\./)).toBeVisible();
  expect(supabase.conta.fatores.map((fator) => fator.friendly_name)).toEqual(["Autenticador 1"]);

  await page.getByRole("button", { name: "Adicionar outro autenticador" }).click();
  await informarCodigo(page, CODIGO_CERTO);
  await expect(page.getByText("Autenticador 2", { exact: true })).toBeVisible();

  // Remover rebaixa a sessão no Supabase: com outro autenticador, pede o código.
  await page.getByRole("button", { name: "Remover" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Remover" }).click();
  await expect(etapaCodigo(page)).toBeVisible();
  // Um clique durante a animação de saída do diálogo fecharia o próximo.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await informarCodigo(page, CODIGO_CERTO);
  await expect(page.getByText("Autenticador 2", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Remover" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remover" }).click();
  await expect(page.getByText(/^Desativada\./)).toBeVisible();
  await page.getByRole("button", { name: "Voltar ao painel" }).click();
  await expect(painel(page)).toBeVisible();
});

test("com dois autenticadores, a pessoa escolhe de qual é o código", async ({ page }) => {
  await preparar(page, [fatorFalso("Autenticador 1"), fatorFalso("Autenticador 2")]);
  await page.goto("/auth");
  await entrarComSenha(page);
  await page.getByLabel("Autenticador", { exact: true }).click();
  await page.getByRole("option", { name: "Autenticador 2" }).click();
  const verificacao = page.waitForRequest(/\/factors\/[^/]+\/verify$/);
  await informarCodigo(page, CODIGO_CERTO);
  expect((await verificacao).url()).toContain(supabase.conta.fatores[1]!.id);
  await expect(painel(page)).toBeVisible();
});

for (const comAutenticador of [false, true]) {
  test(`recuperação de senha ${comAutenticador ? "com" : "sem"} autenticador`, async ({ page }) => {
    await preparar(page, comAutenticador ? [fatorFalso("Autenticador 1")] : []);
    await page.goto(
      `/auth?reset=1#access_token=${tokenFalso("aal1")}&refresh_token=r&expires_in=3600&token_type=bearer&type=recovery`,
    );
    if (comAutenticador) {
      await expect(etapaCodigo(page)).toBeVisible();
      await expect(page.getByLabel("Nova senha")).toHaveCount(0);
      await informarCodigo(page, CODIGO_CERTO);
    }
    await page.getByLabel("Nova senha").fill("SenhaNova-12345");
    await page.getByRole("button", { name: "Atualizar senha" }).click();
    await expect(painel(page)).toBeVisible();
    expect(supabase.conta.senhasNovas).toEqual(["SenhaNova-12345"]);
  });
}

test("cancelar o código na recuperação volta ao login, não ao formulário de senha", async ({
  page,
}) => {
  await preparar(page, [fatorFalso("Autenticador 1")]);
  await page.goto(
    `/auth?reset=1#access_token=${tokenFalso("aal1")}&refresh_token=r&expires_in=3600&token_type=bearer&type=recovery`,
  );
  await page.getByRole("button", { name: "Cancelar e voltar para o login" }).click();
  await expect(login(page)).toBeVisible();
  await entrarComSenha(page);
  await informarCodigo(page, CODIGO_CERTO);
  await expect(painel(page)).toBeVisible();
});

// Saída de emergência descrita em docs/seguranca/MFA.md para quando o banco
// exigir aal2: ativar um autenticador sem passar pela lista de acesso.
test("o endereço de configuração ativa um autenticador sem consultar a lista de acesso", async ({
  page,
}) => {
  await preparar(page, []);
  await page.goto("/auth?configurar=mfa");
  await entrarComSenha(page);
  await page.getByRole("button", { name: "Ativar com aplicativo" }).click();
  await informarCodigo(page, CODIGO_CERTO);
  await expect(page.getByText(/^Ativada\./)).toBeVisible();
  expect(supabase.conta.consultasAcesso).toBe(0);
});
