import { expect, test } from "@playwright/test";
import { CATALOGO } from "./apoio/dados";
import { enviarPlanilha } from "./apoio/fluxo";
import { prepararSupabaseFalso } from "./apoio/supabase-falso";

/** A CSP de relatório não acusa o uso normal e relata, sem bloquear, uma conexão não prevista. */
test("CSP de relatório: uso normal sem violações e conexão externa só relatada", async ({
  page,
}) => {
  const violacoes: string[] = [];
  await page.exposeFunction("registrarViolacao", (violacao: string) => violacoes.push(violacao));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (evento) => {
      const { registrarViolacao } = window as unknown as {
        registrarViolacao: (violacao: string) => void;
      };
      registrarViolacao(
        `${evento.disposition} ${evento.effectiveDirective} ${new URL(evento.blockedURI).origin}`,
      );
    });
  });
  await prepararSupabaseFalso(page, { produtos: CATALOGO });

  const resposta = await page.goto("/painel");
  expect(resposta?.headers()["content-security-policy"]).toBe("frame-ancestors 'none'");
  expect(resposta?.headers()["content-security-policy-report-only"]).toContain(
    "connect-src 'self' https://mock.supabase.co;",
  );
  await expect(page.getByRole("link", { name: "Gerenciar catálogo" })).toBeVisible();
  await page.goto("/catalogo");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await enviarPlanilha(page);
  expect(violacoes).toEqual([]);

  await page.route("https://externo.test/**", (route) =>
    route.fulfill({ headers: { "access-control-allow-origin": "*" }, body: "recebido" }),
  );
  const corpo = await page.evaluate(async () => (await fetch("https://externo.test/")).text());
  expect(corpo).toBe("recebido");
  // O navegador pode relatar a mesma conexão mais de uma vez.
  await expect
    .poll(() => [...new Set(violacoes)])
    .toEqual(["report connect-src https://externo.test"]);
});
