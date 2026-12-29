import { expect, test as base, type APIResponse, type Page, type Response } from "@playwright/test";
import { renderErrorPage } from "../src/lib/error-page";
import { coletarCsp, type ColetorCsp } from "./apoio/csp";
import { usarTema } from "./apoio/contraste";
import { CATALOGO, OFERTAS } from "./apoio/dados";
import { abrirOferta, enviarPlanilha } from "./apoio/fluxo";
import { lerPlanilha, planilhaDeOfertas } from "./apoio/planilha";
import { irPara } from "./apoio/portao";
import { prepararSupabaseFalso, type ProdutoFalso } from "./apoio/supabase-falso";

/**
 * CSP só de relatório: o uso normal não gera relato nenhum, o que a política
 * não prevê é relatado e nada é bloqueado.
 */

/** A política combinada, por extenso: mudar o código sem querer tem de falhar aqui. */
const politica = (nonce: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "connect-src 'self' https://mock.supabase.co",
    "img-src 'self' https: data:",
    "font-src 'self'",
    "frame-src 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join("; ");

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const IMAGEM_EXTERNA = "https://imagens.example.test/arroz.png";

/** Catálogo com imagem de outro site, imagem embutida e um conflito de cadastro. */
const PRODUTOS: ProdutoFalso[] = [
  { ...CATALOGO[0]!, image_url: IMAGEM_EXTERNA, image_status: "found" },
  {
    ...CATALOGO[1]!,
    image_url: `data:image/png;base64,${PIXEL.toString("base64")}`,
    image_status: "found",
  },
  ...CATALOGO.slice(2),
  { ...CATALOGO[4]!, id: "p-sabao-repetido", ean: "7891000400029", unit_price: 15.9 },
];

const CARGA = {
  id: "carga-1",
  file_name: "LIMPEZA.csv",
  category: "LIMPEZA",
  inserted_count: 1,
  updated_count: 0,
  ignored_count: 0,
  error_count: 0,
  stock_updated_at: null,
  stock_covered_count: 0,
  product_count: 1,
  created_at: "2026-12-01T12:00:00Z",
  undone_at: null,
};

const TELAS = [
  { rota: "/painel", menu: "Visão geral", titulo: "Visão geral" },
  { rota: "/catalogo", menu: "Catálogo", titulo: "Catálogo de produtos" },
  {
    rota: "/historico-importacoes",
    menu: "Histórico de importações",
    titulo: "Histórico de importações",
  },
  { rota: "/ofertas", menu: "Ofertas", titulo: "Automação de ofertas" },
  { rota: "/reativacao", menu: "Reativação", titulo: "Reativação sexta e sábado" },
] as const;

const titulo = (page: Page, nome: string) => page.getByRole("heading", { name: nome, level: 1 });
const aviso = (page: Page, texto: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: texto });

/** Todo teste daqui já abre com o Supabase falso, o site de imagens e o coletor ligados. */
const test = base.extend<{ csp: ColetorCsp }>({
  csp: [
    async ({ page }, usar) => {
      const csp = await coletarCsp(page);
      const supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
      await page.route("https://imagens.example.test/**", (route) =>
        route.fulfill({ contentType: "image/png", body: PIXEL }),
      );
      await page.route("https://mock.supabase.co/rest/v1/catalog_imports*", (route) =>
        route.fulfill({
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify([CARGA]),
        }),
      );
      await usar(csp);
      expect(supabase.bloqueados).toEqual([]);
    },
    { auto: true },
  ],
});

test.describe("uso normal sem nenhum relato", () => {
  for (const tema of ["light", "dark"] as const) {
    test(`abertura direta de cada endereço, tema ${tema}`, async ({ page, csp }) => {
      await usarTema(page, tema);
      for (const tela of TELAS) {
        await page.goto(tela.rota);
        await expect(titulo(page, tela.titulo)).toBeVisible();
        await expect(page.locator("html.dark")).toHaveCount(tema === "dark" ? 1 : 0);
        await page.waitForLoadState("networkidle");
      }
      await csp.conferirLimpo();
    });

    test(`troca de telas pelo menu, tema ${tema}`, async ({ page, csp }) => {
      await usarTema(page, tema);
      await page.goto("/painel");
      await expect(titulo(page, "Visão geral")).toBeVisible();
      for (const tela of [...TELAS.slice(1), TELAS[0]]) {
        await irPara(page, tela.menu);
        await expect(titulo(page, tela.titulo)).toBeVisible();
      }
      await csp.conferirLimpo();
    });
  }

  test("login, com aviso de erro e entrada no painel", async ({ page, csp }) => {
    // Sem sessão salva: roda depois do preparo, a cada página aberta.
    await page.addInitScript(() => localStorage.removeItem("sb-mock-auth-token"));
    await page.goto("/auth");
    await page.getByLabel("E-mail").fill("pessoa@invalido");
    await page.getByLabel("Senha", { exact: true }).fill("senha-de-teste");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(aviso(page, "Informe um e-mail válido")).toBeVisible();

    await page.getByLabel("E-mail").fill("teste@example.test");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page).toHaveURL(/\/painel$/);
    await expect(titulo(page, "Visão geral")).toBeVisible();
    await csp.conferirLimpo();
  });

  test("pedido de recuperação de senha", async ({ page, csp }) => {
    await page.addInitScript(() => localStorage.removeItem("sb-mock-auth-token"));
    await page.goto("/auth");
    await page.getByRole("button", { name: "Esqueci minha senha" }).click();
    await page.getByLabel("E-mail").fill("teste@example.test");
    await page.getByRole("button", { name: "Enviar link de recuperação" }).click();
    await expect(aviso(page, /enviaremos um link/)).toBeVisible();
    await csp.conferirLimpo();
  });

  test("definição da nova senha", async ({ page, csp }) => {
    await page.goto("/auth?reset=1");
    await expect(page.getByRole("heading", { name: "Defina uma nova senha." })).toBeVisible();
    await page.getByLabel("Nova senha").fill("curta");
    await page.getByRole("button", { name: "Atualizar senha" }).click();
    await expect(aviso(page, /ao menos 12 caracteres/)).toBeVisible();
    await page.getByLabel("Nova senha").fill("Senha-Ficticia-123");
    await page.getByRole("button", { name: "Atualizar senha" }).click();
    await expect(page).toHaveURL(/\/painel$/);
    await csp.conferirLimpo();
  });

  test("catálogo: imagens, busca, formulário, exclusão e conflitos", async ({ page, csp }) => {
    await page.goto("/catalogo");
    const linhas = page.locator(".catalog-table tbody tr");
    await expect(linhas).toHaveCount(PRODUTOS.length);
    // A imagem de outro site e a embutida carregam de verdade.
    for (const nome of ["ARROZ ALFA TIPO 1 5KG", "FEIJAO BETA CARIOCA 1KG"])
      await expect
        .poll(() =>
          page
            .getByRole("img", { name: nome })
            .evaluate((imagem) => (imagem as HTMLImageElement).naturalWidth),
        )
        .toBe(1);

    await page.getByRole("button", { name: "Novo produto" }).click();
    const formulario = page.getByRole("dialog", { name: "Novo produto" });
    await formulario.getByLabel("Descrição").fill("PRODUTO NOVO 1KG");
    await formulario.getByRole("button", { name: "Cancelar" }).click();
    await expect(formulario).toHaveCount(0);

    await page.getByRole("button", { name: "Excluir OLEO GAMA SOJA 900ML" }).click();
    const confirmacao = page.getByRole("dialog", { name: "Excluir produto?" });
    await confirmacao.getByRole("button", { name: "Excluir", exact: true }).click();
    await expect(linhas).toHaveCount(PRODUTOS.length - 1);
    await expect(aviso(page, /exclu/i)).toBeVisible();

    await page.getByLabel("Buscar produtos").fill("arroz");
    await expect(linhas).toHaveCount(1);
    await linhas.first().click();
    await expect(page.getByRole("dialog", { name: "ARROZ ALFA TIPO 1 5KG" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: /^Conflitos/ }).click();
    await expect(page.getByRole("button", { name: "Conflitos (1)" })).toBeVisible();
    await csp.conferirLimpo();
  });

  test("catálogo: revisão de imagens de outro site", async ({ page, csp }) => {
    const supabase = await prepararSupabaseFalso(page, {
      produtos: [{ ...CATALOGO[0]!, image_status: "pending_approval" }],
    });
    supabase.candidatosImagem.push({
      id: "candidato-1",
      product_id: CATALOGO[0]!.id,
      url: IMAGEM_EXTERNA,
      title: "Arroz Alfa",
      source: "zaffari",
      score: 45,
      score_details: [],
      width: 1000,
      height: 1000,
      background_score: 1,
      status: "pending",
      created_at: "2026-12-14T00:00:00Z",
    });
    await page.goto("/catalogo");
    await page.getByRole("button", { name: "Revisar imagens (1)" }).click();
    const modal = page.getByRole("dialog", { name: "Revisar imagens" });
    await expect(modal.getByText("ARROZ ALFA TIPO 1 5KG")).toBeVisible();
    await expect(modal.getByRole("img").first()).toBeVisible();
    await csp.conferirLimpo();
  });

  test("histórico de importações com confirmação", async ({ page, csp }) => {
    await page.goto("/historico-importacoes");
    await page.getByRole("button", { name: "Desfazer carga" }).first().click();
    const confirmacao = page.getByRole("dialog");
    await expect(confirmacao).toBeVisible();
    await confirmacao.getByRole("button", { name: "Cancelar" }).click();
    await expect(confirmacao).toHaveCount(0);
    await csp.conferirLimpo();
  });

  test("ofertas: planilha, revisão, calendário e arquivo do Clube", async ({ page, csp }) => {
    await enviarPlanilha(page, OFERTAS.slice(0, 1));
    const revisao = await abrirOferta(page, "ARROZ ALFA 5KG");
    await revisao.getByRole("button", { name: "Ver códigos compatíveis" }).click();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Baixar arquivo do Clube" }).click();
    const modal = page.getByRole("dialog", { name: "Configurar arquivo do Clube" });
    await modal.getByLabel("Carrossel", { exact: true }).selectOption({ index: 1 });
    await modal.getByRole("button", { name: "Abrir calendário de ativação automática" }).click();
    const calendario = page.getByRole("dialog", { name: "Calendário de ativação automática" });
    await calendario.getByRole("button", { name: "Próximo mês" }).click();
    await calendario.getByRole("gridcell").nth(10).click();
    await calendario.getByRole("button", { name: "Concluir" }).click();
    await modal
      .getByRole("textbox", { name: "Ativação automática", exact: true })
      .fill("01/03/2030");
    await modal.getByRole("textbox", { name: "Inativar em", exact: true }).fill("03/03/2030");
    await modal.getByLabel("Hora de inativar em (24 h)").fill("23:59");
    const download = page.waitForEvent("download");
    await modal.getByRole("button", { name: "Gerar planilha" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
    await expect(aviso(page, /Planilha do Clube gerada/)).toBeVisible();
    await csp.conferirLimpo();
  });

  test("reativação: planilhas lidas e relatório baixado", async ({ page, csp }) => {
    await page.goto("/reativacao");
    const arquivo = (name: string) => ({
      name,
      mimeType: "application/octet-stream",
      buffer: planilhaDeOfertas(OFERTAS),
    });
    await page.getByTestId("reativacao-sexta-arquivo").setInputFiles(arquivo("SEXTA.xlsx"));
    await expect(page.getByTestId("reativacao-sexta")).toContainText("SEXTA.xlsx");
    await page.getByTestId("reativacao-arquivos").setInputFiles(arquivo("CLUBE A.xlsx"));
    await expect(page.locator("div[data-status]")).toHaveCount(OFERTAS.length);

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Relatório" }).click();
    const { readFile } = await import("node:fs/promises");
    const linhas = lerPlanilha(await readFile(await (await download).path()));
    expect(linhas).toHaveLength(OFERTAS.length + 1);
    await csp.conferirLimpo();
  });

  test("perfil e troca de tema", async ({ page, csp }) => {
    await usarTema(page, "light");
    await page.goto("/painel");
    await page.getByRole("button", { name: "Abrir perfil" }).click();
    const perfil = page.getByRole("dialog", { name: "Perfil e preferências" });
    await perfil.getByRole("button", { name: "Usar tema escuro" }).click();
    await expect(page.locator("html.dark")).toHaveCount(1);
    await perfil.getByRole("button", { name: "Usar tema claro" }).click();
    await expect(page.locator("html.dark")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(perfil).toHaveCount(0);
    await csp.conferirLimpo();
  });

  test("endereço que não existe e volta ao início", async ({ page, csp }) => {
    await page.goto("/endereco-que-nao-existe");
    await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
    await page.getByRole("link", { name: "Voltar ao início" }).click();
    await expect(page).toHaveURL(/\/painel$/);
    await expect(titulo(page, "Visão geral")).toBeVisible();
    await csp.conferirLimpo();
  });
});

test("página de erro do servidor: sem relato e com nova tentativa", async ({ page, csp }) => {
  let pedidos = 0;
  await page.route("**/auth?origem=teste", async (route) => {
    pedidos += 1;
    // Só o corpo é trocado: os cabeçalhos, com a CSP, são os da resposta real.
    await route.fulfill({ response: await route.fetch(), status: 500, body: renderErrorPage() });
  });
  await page.goto("/auth?origem=teste");
  await page.getByText("Try again").click();
  await expect.poll(() => pedidos).toBe(2);
  await expect(page).toHaveURL(/\/auth\?origem=teste$/);
  await csp.conferirLimpo();
});

test.describe("cabeçalhos", () => {
  /** Confere todos os cabeçalhos de segurança e devolve o nonce da resposta. */
  function conferirCabecalhos(resposta: APIResponse | Response): string {
    const cabecalhos = resposta.headers();
    const relatorio = cabecalhos["content-security-policy-report-only"] ?? "";
    const nonce = /'nonce-([^']+)'/.exec(relatorio)?.[1] ?? "";
    expect(Buffer.from(nonce, "base64")).toHaveLength(16);
    expect(relatorio).toBe(politica(nonce));
    expect(cabecalhos).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
    });
    return nonce;
  }

  for (const { rota, status } of [
    { rota: "/auth", status: 200 },
    { rota: "/catalogo", status: 200 },
    { rota: "/endereco-que-nao-existe", status: 404 },
  ])
    test(`${rota}: nonce novo a cada pedido e em todos os scripts`, async ({ request }) => {
      const nonces: string[] = [];
      for (let vez = 0; vez < 2; vez += 1) {
        const resposta = await request.get(rota);
        expect(resposta.status()).toBe(status);
        const nonce = conferirCabecalhos(resposta);
        nonces.push(nonce);

        const html = await resposta.text();
        const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map(([, atributos]) => ({
          inline: !/\ssrc=/i.test(atributos!),
          nonce: /\snonce="([^"]*)"/i.exec(atributos!)?.[1],
        }));
        expect(scripts.filter(({ inline }) => inline).length).toBeGreaterThan(0);
        expect(scripts.filter((script) => script.nonce !== nonce)).toEqual([]);
        // Atributos como onclick não aceitam nonce.
        expect(html).not.toMatch(/<[a-z][^>]*\son[a-z]+=/i);
      }
      expect(nonces[0]).not.toBe(nonces[1]);
    });

  test("redirecionamento", async ({ request }) => {
    const resposta = await request.get("/", { maxRedirects: 0 });
    expect(resposta.status()).toBe(307);
    expect(resposta.headers()["location"]).toBe("/auth");
    conferirCabecalhos(resposta);
  });

  test("resposta de função de servidor, sem relato", async ({ page, csp }) => {
    await page.goto("/catalogo");
    const funcao = page.waitForResponse("**/_serverFn/**");
    await page.getByRole("button", { name: "Buscar imagens" }).click();
    // Sem as variáveis do servidor (ou com o token falso) a função recusa antes de sair para a rede.
    const resposta = await funcao;
    expect([401, 503]).toContain(resposta.status());
    conferirCabecalhos(resposta);
    await csp.conferirLimpo();
  });
});

test.describe("o que a política não prevê é relatado, sem bloqueio", () => {
  /** Espera o relato e confere que foi só relato. */
  async function esperarRelato(csp: ColetorCsp, diretiva: string, bloqueado: string) {
    await expect
      .poll(() => csp.violacoes)
      .toContainEqual(expect.objectContaining({ disposicao: "report", diretiva, bloqueado }));
    // O navegador pode relatar a mesma falta mais de uma vez; nenhuma outra pode aparecer.
    expect(
      csp.violacoes.filter(
        (violacao) =>
          violacao.disposicao !== "report" ||
          violacao.diretiva !== diretiva ||
          violacao.bloqueado !== bloqueado,
      ),
    ).toEqual([]);
    expect(csp.console.length).toBeGreaterThan(0);
  }

  test("script sem nonce no começo do HTML", async ({ page, csp }) => {
    await page.route("**/endereco-que-nao-existe", async (route) => {
      const resposta = await route.fetch();
      const html = (await resposta.text()).replace(
        "<head>",
        "<head><script>window.rodouNoInicio = true</script>",
      );
      await route.fulfill({ response: resposta, body: html });
    });
    await page.goto("/endereco-que-nao-existe");
    expect(await page.evaluate(() => "rodouNoInicio" in window)).toBe(true);
    await esperarRelato(csp, "script-src-elem", "inline");
  });

  test.describe("com a página já aberta", () => {
    test.beforeEach(async ({ page, csp }) => {
      await page.goto("/painel");
      await expect(titulo(page, "Visão geral")).toBeVisible();
      await csp.conferirLimpo();
    });

    test("script sem nonce", async ({ page, csp }) => {
      const rodou = await page.evaluate(() => {
        const script = document.createElement("script");
        script.textContent = "window.rodouDepois = true";
        document.body.append(script);
        return "rodouDepois" in window;
      });
      expect(rodou).toBe(true);
      await esperarRelato(csp, "script-src-elem", "inline");
    });

    test("código montado a partir de texto", async ({ page, csp }) => {
      // Dentro do `evaluate` o navegador não aplica a CSP a eval: roda numa tarefa da página.
      const soma = await page.evaluate(
        () =>
          new Promise((resolver) =>
            setTimeout(() => resolver(new Function("return 1 + 1")() as number)),
          ),
      );
      expect(soma).toBe(2);
      await esperarRelato(csp, "script-src", "eval");
    });

    test("conexão com outro site", async ({ page, csp }) => {
      await page.route("https://externo.example.test/**", (route) =>
        route.fulfill({ headers: { "access-control-allow-origin": "*" }, body: "recebido" }),
      );
      const corpo = await page.evaluate(async () =>
        (await fetch("https://externo.example.test/dados")).text(),
      );
      expect(corpo).toBe("recebido");
      await esperarRelato(csp, "connect-src", "https://externo.example.test/dados");
    });

    test("imagem http://", async ({ page, csp }) => {
      await page.route("http://imagens.example.test/**", (route) =>
        route.fulfill({ contentType: "image/png", body: PIXEL }),
      );
      const largura = await page.evaluate(async () => {
        const imagem = new Image();
        imagem.src = "http://imagens.example.test/foto.png";
        await imagem.decode();
        return imagem.naturalWidth;
      });
      expect(largura).toBe(1);
      await esperarRelato(csp, "img-src", "http://imagens.example.test/foto.png");
    });

    test("iframe", async ({ page, csp }) => {
      await page.route("https://quadro.example.test/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<p>Quadro aberto</p>" }),
      );
      await page.evaluate(() => {
        const quadro = document.createElement("iframe");
        quadro.src = "https://quadro.example.test/";
        document.body.append(quadro);
      });
      await expect(page.frameLocator("iframe").getByText("Quadro aberto")).toBeVisible();
      await esperarRelato(csp, "frame-src", "https://quadro.example.test");
    });
  });
});
