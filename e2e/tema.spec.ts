import { expect, test } from "@playwright/test";
import { CATALOGO } from "./apoio/dados";
import { prepararSupabaseFalso } from "./apoio/supabase-falso";

/** Tema com o armazenamento do navegador cheio ou bloqueado. */
const CHAVE = "nodus:tema";

test("com o armazenamento cheio, o tema muda, avisa e a tela continua de pé", async ({ page }) => {
  const erros: string[] = [];
  page.on("pageerror", (erro) => erros.push(erro.message));
  await prepararSupabaseFalso(page, { produtos: CATALOGO });
  await page.addInitScript((chave) => {
    const gravar = Storage.prototype.setItem;
    Storage.prototype.setItem = function (nome, valor) {
      if (nome === chave) throw new DOMException("cheio", "QuotaExceededError");
      gravar.call(this, nome, valor);
    };
  }, CHAVE);
  await page.goto("/painel");
  const menu = page.locator(".app-sidebar");
  await menu.getByRole("button", { name: "Tema escuro" }).click();

  await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
  await expect(page.getByText("Não foi possível salvar o tema neste navegador.")).toBeVisible();
  await menu.getByRole("button", { name: "Tema claro" }).click();
  await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
  await expect(menu.getByRole("button", { name: "Tema escuro" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
  expect(erros).toEqual([]);
});

for (const [sistema, escuro] of [
  ["dark", true],
  ["light", false],
] as const)
  test(`com a leitura bloqueada, a página abre no tema do sistema (${sistema})`, async ({
    page,
  }) => {
    const erros: string[] = [];
    page.on("pageerror", (erro) => erros.push(erro.message));
    await page.emulateMedia({ colorScheme: sistema });
    await page.addInitScript((chave) => {
      const ler = Storage.prototype.getItem;
      Storage.prototype.getItem = function (nome) {
        if (nome === chave) throw new DOMException("bloqueado", "SecurityError");
        return ler.call(this, nome);
      };
    }, CHAVE);
    await page.goto("/auth");
    await expect(page.getByLabel("E-mail")).toBeVisible();
    expect(await page.locator("html").evaluate((html) => html.classList.contains("dark"))).toBe(
      escuro,
    );
    expect(erros).toEqual([]);
  });
