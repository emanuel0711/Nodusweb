import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { MINIMO_COMPONENTE, MINIMO_TEXTO, usarTema } from "./apoio/contraste";
import { coletarCsp, type ColetorCsp } from "./apoio/csp";
import { CATALOGO, OFERTAS } from "./apoio/dados";
import { fotografar, menorContraste, type Area, type Rgb } from "./apoio/pixels";
import { planilhaDeOfertas } from "./apoio/planilha";
import { prepararSupabaseFalso, type ProdutoFalso } from "./apoio/supabase-falso";

/**
 * Barra flutuante de vidro do celular e movimento da interface: tudo ao alcance do
 * toque, legível sobre qualquer conteúdo, sólida onde o vidro não cabe e parada
 * para quem pede menos movimento.
 */
const ALTURA = 844;
const VAO = 8;

const PRODUTOS: ProdutoFalso[] = [
  ...CATALOGO,
  ...Array.from({ length: 15 }, (_, i) => ({
    ...CATALOGO[0]!,
    id: `p-extra-${i}`,
    internal_code: String(9001 + i),
    ean: String(7892000000000 + i),
    description: `PRODUTO DE TESTE ${i + 1} 500G`,
  })),
  // Mesma descrição com outro preço: a seção Conflitos tem o que mostrar.
  { ...CATALOGO[4]!, id: "p-sabao-repetido", ean: "7891000400029", unit_price: 15.9 },
];

const TELAS = [
  { rota: "/painel", rotulo: "Visão geral", titulo: "Visão geral" },
  { rota: "/catalogo", rotulo: "Catálogo", titulo: "Catálogo de produtos" },
  { rota: "/historico-importacoes", rotulo: "Histórico", titulo: "Histórico de importações" },
  { rota: "/ofertas", rotulo: "Ofertas", titulo: "Automação de ofertas" },
  { rota: "/reativacao", rotulo: "Reativação", titulo: "Reativação sexta e sábado" },
] as const;

/** Todo teste daqui termina sem relato da CSP nem falha de hidratação. */
const test = base.extend<{ csp: ColetorCsp }>({
  hasTouch: true,
  viewport: { width: 390, height: ALTURA },
  csp: [
    async ({ page }, usar) => {
      const csp = await coletarCsp(page);
      const supabase = await prepararSupabaseFalso(page, { produtos: PRODUTOS });
      await usar(csp);
      await csp.conferirLimpo();
      expect(supabase.bloqueados).toEqual([]);
    },
    { auto: true },
  ],
});

const barraMovel = (page: Page) => page.getByRole("navigation", { name: "Navegação móvel" });
const itensDa = (barra: Locator) => barra.locator("a, button").filter({ visible: true });
const titulo = (page: Page, nome: string) => page.getByRole("heading", { name: nome, level: 1 });

async function abrir(page: Page, rota: (typeof TELAS)[number]["rota"]) {
  await page.goto(rota);
  await expect(titulo(page, TELAS.find((tela) => tela.rota === rota)!.titulo)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
}

async function caixaDe(alvo: Locator): Promise<Area> {
  const caixa = await alvo.boundingBox();
  expect(caixa).not.toBeNull();
  return caixa!;
}

async function tocarNoCentro(page: Page, alvo: Locator) {
  const { x, y, width, height } = await caixaDe(alvo);
  await page.touchscreen.tap(x + width / 2, y + height / 2);
}

/** Valor em px de --altura-barra-movel, resolvido pelo navegador. */
const alturaReservada = (page: Page) =>
  page.evaluate(() => {
    const regua = document.createElement("div");
    regua.style.cssText = "position:absolute;height:var(--altura-barra-movel)";
    document.body.append(regua);
    const { height } = regua.getBoundingClientRect();
    regua.remove();
    return height;
  });

test.describe("alcance", () => {
  test("390px: cada item recebe o toque no centro e abre a sua tela", async ({ page }) => {
    await abrir(page, "/painel");
    const barra = barraMovel(page);
    for (const tela of [...TELAS.slice(1), TELAS[0]]) {
      await tocarNoCentro(page, barra.getByRole("link", { name: tela.rotulo }));
      await expect(page).toHaveURL(new RegExp(`${tela.rota}$`));
      await expect(titulo(page, tela.titulo)).toBeVisible();
      await expect(barra.locator('[data-active="true"]')).toHaveText(tela.rotulo);
    }
    await tocarNoCentro(page, barra.getByRole("button", { name: "Perfil" }));
    await expect(page.getByRole("dialog", { name: "Perfil e preferências" })).toBeVisible();
  });

  for (const largura of [320, 390, 600, 820])
    test(`${largura}px: barra dentro da janela, sem rótulo cortado`, async ({ page }) => {
      await page.setViewportSize({ width: largura, height: ALTURA });
      // Reativação ativa: o rótulo mais longo, em negrito.
      await abrir(page, "/reativacao");
      const barra = barraMovel(page);
      const caixa = await caixaDe(barra);
      expect(caixa.x).toBeGreaterThanOrEqual(0);
      expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
      expect(caixa.y + caixa.height).toBeCloseTo(ALTURA - VAO, 1);
      expect(await alturaReservada(page)).toBeCloseTo(ALTURA - caixa.y, 1);

      const itens = await itensDa(barra).evaluateAll((elementos) =>
        elementos.map((elemento) => {
          const { left, right, top, bottom } = elemento.getBoundingClientRect();
          const texto = document.createRange();
          texto.selectNodeContents(elemento.querySelector("span") ?? elemento);
          const rotulo = texto.getBoundingClientRect();
          const atingido = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          return {
            nome: elemento.textContent || elemento.getAttribute("aria-label"),
            esquerda: left,
            direita: right,
            largura: right - left,
            altura: bottom - top,
            recebeToque: atingido !== null && elemento.contains(atingido),
            rotuloInteiro:
              rotulo.left >= left - 0.5 &&
              rotulo.right <= right + 0.5 &&
              elemento.scrollWidth <= elemento.clientWidth + 1,
          };
        }),
      );
      expect(itens.length).toBeGreaterThanOrEqual(TELAS.length + 1);
      itens.forEach((item, i) => {
        const onde = `${item.nome} a ${largura}px`;
        expect.soft(item.recebeToque, onde).toBe(true);
        expect.soft(item.rotuloInteiro, onde).toBe(true);
        expect.soft(item.largura, onde).toBeGreaterThanOrEqual(40);
        expect.soft(item.altura, onde).toBeGreaterThanOrEqual(44);
        const limiteEsquerdo = i ? itens[i - 1]!.direita : caixa.x;
        expect.soft(item.esquerda, onde).toBeGreaterThanOrEqual(limiteEsquerdo - 0.5);
        expect.soft(item.direita, onde).toBeLessThanOrEqual(caixa.x + caixa.width);
      });
    });

  for (const largura of [320, 390, 820])
    test(`${largura}px: o fim de cada tela aparece acima da barra`, async ({ page }) => {
      await page.setViewportSize({ width: largura, height: ALTURA });
      for (const tela of TELAS) {
        await abrir(page, tela.rota);
        const { y: topoDaBarra } = await caixaDe(barraMovel(page));
        await expect
          .poll(
            () =>
              page.locator(".app-footer").evaluate((rodape) => {
                window.scrollTo({
                  top: document.documentElement.scrollHeight,
                  behavior: "instant",
                });
                return rodape.getBoundingClientRect().bottom;
              }),
            { message: tela.rota },
          )
          .toBeLessThanOrEqual(topoDaBarra);
      }
    });

  test("a área segura do aparelho sobe a barra e entra no espaço reservado", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: 34 } });
    await abrir(page, "/painel");
    const caixa = await caixaDe(barraMovel(page));
    expect(caixa.y + caixa.height).toBeCloseTo(ALTURA - VAO - 34, 1);
    expect(await alturaReservada(page)).toBeCloseTo(ALTURA - caixa.y, 1);
  });

  test("perfil e avisos ficam por cima da barra", async ({ page }) => {
    await abrir(page, "/reativacao");
    const barra = barraMovel(page);
    const caixa = await caixaDe(barra);

    await page.getByTestId("reativacao-sexta-arquivo").setInputFiles({
      name: "SEXTA.xlsx",
      mimeType: "application/octet-stream",
      buffer: planilhaDeOfertas(OFERTAS),
    });
    const aviso = page.locator("[data-sonner-toast]").first();
    await expect(aviso).toBeVisible();
    const doAviso = await caixaDe(aviso);
    expect(doAviso.y + doAviso.height).toBeLessThanOrEqual(caixa.y);
    const camada = (alvo: Locator) =>
      alvo.evaluate((elemento) => Number(getComputedStyle(elemento).zIndex));
    expect(await camada(page.locator("[data-sonner-toaster]"))).toBeGreaterThan(
      await camada(barra),
    );

    await barra.getByRole("button", { name: "Perfil" }).click();
    await expect(page.getByRole("dialog", { name: "Perfil e preferências" })).toBeVisible();
    // Com o modal aberto a barra some da árvore de acessibilidade: a busca é pela classe.
    const naBarra = await page
      .locator(".app-mobile-nav")
      .evaluate((elemento, { x, y, width, height }) => {
        const atingido = document.elementFromPoint(x + width / 2, y + height / 2);
        return atingido !== null && elemento.contains(atingido);
      }, caixa);
    expect(naBarra).toBe(false);
  });

  test("a 1280px não há barra nem espaço reservado", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await abrir(page, "/painel");
    await expect(page.locator(".app-mobile-nav")).toBeHidden();
    expect(await alturaReservada(page)).toBe(0);
  });
});

/** Fundos extremos; as listras alternam claro e escuro dentro do alcance do desfoque. */
const FUNDOS = {
  preto: "#000",
  branco: "#fff",
  vermelho: "#f00",
  verde: "#0f0",
  azul: "#00f",
  laranja: "#ff8a00",
  listras: "repeating-linear-gradient(90deg, #000 0 40px, #fff 40px 80px)",
} as const;

/** Cobre a página com um fundo, logo atrás da barra (z-index 100). */
async function porAtras(page: Page, fundo: string) {
  await page.evaluate((valor) => {
    let painel = document.getElementById("fundo-de-teste");
    if (!painel) {
      painel = document.createElement("div");
      painel.id = "fundo-de-teste";
      painel.style.cssText = "position:fixed;inset:0;z-index:99";
      document.body.append(painel);
    }
    painel.style.background = valor;
  }, fundo);
}

/** Miolo da barra, sem os cantos arredondados e sem a borda. */
const mioloDe = ({ x, y, width, height }: Area): Area => ({
  x: x + 24,
  y: y + 2,
  width: width - 48,
  height: height - 4,
});

/** Áreas de rótulos e ícones, e a cor (opaca) com que são desenhados. */
function lerItens(barra: Locator) {
  return itensDa(barra).evaluateAll((elementos) => {
    const tela = document.createElement("canvas");
    tela.width = tela.height = 1;
    const pincel = tela.getContext("2d", { willReadFrequently: true })!;
    return elementos.map((elemento) => {
      const area = (alvo: Element) => {
        const { x, y, width, height } = alvo.getBoundingClientRect();
        return { x, y, width, height };
      };
      pincel.clearRect(0, 0, 1, 1);
      pincel.fillStyle = getComputedStyle(elemento).color;
      pincel.fillRect(0, 0, 1, 1);
      const [r, g, b, alfa] = pincel.getImageData(0, 0, 1, 1).data;
      const rotulo = elemento.querySelector("span");
      return {
        nome: elemento.textContent || elemento.getAttribute("aria-label")!,
        ativo: elemento.getAttribute("data-active") === "true",
        cor: [r!, g!, b!] as [number, number, number],
        alfa: alfa!,
        icone: area(elemento.querySelector("svg")!),
        rotulo: rotulo && area(rotulo),
      };
    });
  });
}

/** Esconde só o desenho dos itens: ficam o vidro e a pílula do ativo, que são o fundo deles. */
const apagarDesenho = (page: Page) =>
  page.addStyleTag({
    content: ".app-mobile-nav svg, .app-mobile-nav span { visibility: hidden !important; }",
  });

for (const tema of ["light", "dark"] as const)
  test(`contraste real sobre qualquer fundo, normal e ativo (${tema})`, async ({ page }) => {
    await usarTema(page, tema);
    await abrir(page, "/catalogo");
    const itens = await lerItens(barraMovel(page));
    expect(itens.filter((item) => item.ativo).map((item) => item.nome)).toEqual(["Catálogo"]);
    expect(itens.every((item) => item.alfa === 255)).toBe(true);
    await apagarDesenho(page);

    const piores = { rótulo: Infinity, ícone: Infinity, "rótulo ativo": Infinity };
    for (const [nomeDoFundo, fundo] of Object.entries(FUNDOS)) {
      await porAtras(page, fundo);
      const foto = await fotografar(page);
      for (const item of itens) {
        const onde = `${item.nome} sobre ${nomeDoFundo}`;
        const icone = menorContraste(item.cor, foto.coresEm(item.icone));
        expect.soft(icone, `ícone de ${onde}`).toBeGreaterThanOrEqual(MINIMO_COMPONENTE);
        piores.ícone = Math.min(piores.ícone, icone);
        if (!item.rotulo) continue;
        const rotulo = menorContraste(item.cor, foto.coresEm(item.rotulo));
        expect.soft(rotulo, `rótulo de ${onde}`).toBeGreaterThanOrEqual(MINIMO_TEXTO);
        const chave = item.ativo ? "rótulo ativo" : "rótulo";
        piores[chave] = Math.min(piores[chave], rotulo);
      }
    }
    test.info().annotations.push({
      type: "menor contraste",
      description: Object.entries(piores)
        .map(([alvo, valor]) => `${alvo} ${valor.toFixed(2)}`)
        .join(", "),
    });
  });

/** Elementos desenhados na tela que desfocam o que está atrás. */
const elementosComDesfoque = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .filter(
        (elemento) =>
          elemento.checkVisibility() && getComputedStyle(elemento).backdropFilter !== "none",
      )
      .map((elemento) => elemento.className),
  );

/** Fotografa o miolo da barra sobre preto e sobre branco. */
async function mioloSobreExtremos(page: Page) {
  const miolo = mioloDe(await caixaDe(barraMovel(page)));
  await apagarDesenho(page);
  const cores: Record<"preto" | "branco", Rgb[]> = { preto: [], branco: [] };
  for (const fundo of ["preto", "branco"] as const) {
    await porAtras(page, FUNDOS[fundo]);
    cores[fundo] = (await fotografar(page)).coresEm(miolo);
  }
  return cores;
}

async function conferirSolida(page: Page) {
  const barra = barraMovel(page);
  await expect(barra).toHaveCSS("backdrop-filter", "none");
  await expect(barra).toHaveCSS("opacity", "1");
  // "rgb(...)" sem alfa, e os mesmos pixels sobre preto e sobre branco: nada atravessa.
  await expect(barra).toHaveCSS("background-color", /^rgb\(\d+, \d+, \d+\)$/);
  expect(await elementosComDesfoque(page)).toEqual([]);
  const { preto, branco } = await mioloSobreExtremos(page);
  expect(preto).toEqual(branco);
}

test.describe("vidro e alternativas sólidas", () => {
  test("o vidro vem ligado, só na barra, e deixa passar um pouco do fundo", async ({ page }) => {
    await abrir(page, "/catalogo");
    const barra = barraMovel(page);
    await expect(barra).toHaveAttribute("data-vidro");
    await expect(barra).toHaveCSS("backdrop-filter", /blur\(\d+px\)/);
    expect(await elementosComDesfoque(page)).toEqual(["app-mobile-nav"]);
    const { preto, branco } = await mioloSobreExtremos(page);
    expect(preto).not.toEqual(branco);
  });

  for (const tema of ["light", "dark"] as const) {
    test(`navegador sem backdrop-filter: fundo sólido (${tema})`, async ({ page }) => {
      await usarTema(page, tema);
      let trocas = 0;
      await page.route("**/assets/*.css", async (route) => {
        const resposta = await route.fetch();
        const css = (await resposta.text()).replace(/@supports[^{]*backdrop-filter[^{]*\{/g, () => {
          trocas += 1;
          return "@supports (propriedade-inexistente: 1) {";
        });
        await route.fulfill({ response: resposta, body: css });
      });
      await abrir(page, "/catalogo");
      expect(trocas).toBeGreaterThan(0);
      await conferirSolida(page);
    });

    test(`prefers-reduced-transparency: fundo sólido (${tema})`, async ({ page }) => {
      await usarTema(page, tema);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
      });
      await abrir(page, "/catalogo");
      expect(
        await page.evaluate(() => matchMedia("(prefers-reduced-transparency: reduce)").matches),
      ).toBe(true);
      await conferirSolida(page);
    });

    test(`prefers-contrast: more: fundo sólido (${tema})`, async ({ page }) => {
      await usarTema(page, tema);
      await page.emulateMedia({ contrast: "more" });
      await abrir(page, "/catalogo");
      await conferirSolida(page);
    });

    test(`sem data-vidro: mesma forma, fundo sólido (${tema})`, async ({ page }) => {
      await usarTema(page, tema);
      await abrir(page, "/catalogo");
      const barra = barraMovel(page);
      const comVidro = await caixaDe(barra);
      await barra.evaluate((elemento) => elemento.removeAttribute("data-vidro"));
      expect(await caixaDe(barra)).toEqual(comVidro);
      await conferirSolida(page);
    });
  }

  test("cores forçadas: sem desfoque", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await abrir(page, "/catalogo");
    await expect(barraMovel(page)).toHaveCSS("backdrop-filter", "none");
  });
});

interface Movimento {
  evento: string;
  nome: string;
  alvo: string | null;
}

/** Anota animações e transições de forma em elementos com data-mov, desde a abertura. */
async function anotarMovimentos(page: Page): Promise<() => Promise<Movimento[]>> {
  await page.addInitScript(() => {
    const anotados: Movimento[] = [];
    Object.assign(window, { movimentosAnotados: anotados });
    const DE_FORMA = ["transform", "scale", "translate", "rotate", "opacity"];
    const anotar = (evento: AnimationEvent | TransitionEvent) => {
      const alvo = evento.target as Element;
      if (!alvo.hasAttribute("data-mov")) return;
      const nome = "propertyName" in evento ? evento.propertyName : evento.animationName;
      if ("propertyName" in evento && !DE_FORMA.includes(nome)) return;
      anotados.push({ evento: evento.type, nome, alvo: alvo.getAttribute("data-mov") });
    };
    document.addEventListener("animationstart", anotar, true);
    document.addEventListener("transitionrun", anotar, true);
  });
  return () =>
    page.evaluate(
      () => (window as unknown as { movimentosAnotados: Movimento[] }).movimentosAnotados,
    );
}

/**
 * Clica e, antes de o navegador pintar, descreve cada `surgir` visível: a animação,
 * a opacidade e a posição. Depois espera o fim e descreve de novo.
 */
function clicarEObservar(botao: Locator) {
  return botao.evaluate(async (elemento) => {
    const quadro = () => new Promise((resolver) => requestAnimationFrame(resolver));
    const descrever = () =>
      [...document.querySelectorAll('[data-mov="surgir"]')]
        .filter((alvo) => alvo.checkVisibility())
        .map((alvo) => {
          const estilo = getComputedStyle(alvo);
          const { x, y, width, height } = alvo.getBoundingClientRect();
          return {
            opacidade: estilo.opacity,
            transform: estilo.transform,
            posicao: [x, y, width, height].map(Math.round),
          };
        });
    const doMovimento = () =>
      document
        .getAnimations()
        .filter((animacao) => (animacao.effect as KeyframeEffect).target?.hasAttribute("data-mov"));

    (elemento as HTMLElement).click();
    do await quadro();
    while (!descrever().length);
    const animacoes = doMovimento();
    const inicio = descrever();
    const duracoes = animacoes.map((animacao) =>
      Number(animacao.effect!.getComputedTiming().endTime),
    );
    await Promise.all(animacoes.map((animacao) => animacao.finished));
    return { duracoes, inicio, fim: descrever(), restantes: doMovimento().length };
  });
}

/** Abre Conflitos uma vez e volta: dali em diante, trocar de seção não espera dados. */
async function carregarSecoes(page: Page) {
  await page.getByRole("button", { name: /^Conflitos/ }).click();
  await expect(page.getByText("Cadastros com a mesma descrição")).toBeVisible();
  await page.getByRole("button", { name: "Produtos" }).click();
  await expect(page.locator(".catalog-image-panel")).toBeVisible();
  await page.waitForLoadState("networkidle");
}

const PARADO = { opacidade: "1", transform: "none" };

async function abrirReativacaoComLista(page: Page) {
  await abrir(page, "/reativacao");
  await page.getByTestId("reativacao-sexta-arquivo").setInputFiles({
    name: "SEXTA.xlsx",
    mimeType: "application/octet-stream",
    buffer: planilhaDeOfertas(OFERTAS),
  });
  await page.getByTestId("reativacao-arquivos").setInputFiles({
    name: "CLUBE.xlsx",
    mimeType: "application/octet-stream",
    buffer: planilhaDeOfertas([OFERTAS[0]!]),
  });
  await expect(page.locator('div[data-status="pronto"]')).toHaveCount(1);
}

/** Aperta sem soltar, lê a forma do elemento e solta fora dele, sem clicar. */
async function formaAoApertar(page: Page, alvo: Locator) {
  const { x, y, width, height } = await caixaDe(alvo);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await alvo.evaluate((elemento) =>
    Promise.all(elemento.getAnimations().map((animacao) => animacao.finished)),
  );
  const forma = await alvo.evaluate((elemento) => {
    const { transform, scale } = getComputedStyle(elemento);
    return { transform, scale };
  });
  await page.mouse.move(195, 200);
  await page.mouse.up();
  return forma;
}

test.describe("movimento reduzido", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("nada anima nem muda de forma, e o conteúdo aparece na hora", async ({ page }) => {
    const movimentos = await anotarMovimentos(page);
    await abrir(page, "/catalogo");
    await carregarSecoes(page);
    for (const secao of [/^Conflitos/, "Produtos"]) {
      const troca = await clicarEObservar(page.getByRole("button", { name: secao }));
      expect(troca.duracoes).toEqual([]);
      for (const alvo of troca.inicio) expect(alvo).toMatchObject(PARADO);
      expect(troca.fim).toEqual(troca.inicio);
    }
    const barra = barraMovel(page);
    const parado = { transform: "none", scale: "none" };
    expect(await formaAoApertar(page, barra.getByRole("link", { name: "Ofertas" }))).toEqual(
      parado,
    );
    expect(await formaAoApertar(page, barra.getByRole("button", { name: "Perfil" }))).toEqual(
      parado,
    );
    expect(await movimentos()).toEqual([]);

    await abrirReativacaoComLista(page);
    const alternar = page.getByRole("button", { name: "Carrossel e período" });
    await alternar.click();
    await expect(page.getByLabel("Carrossel", { exact: true })).toHaveCount(0);
    const abertura = await clicarEObservar(alternar);
    expect(abertura.duracoes).toEqual([]);
    for (const alvo of abertura.inicio) expect(alvo).toMatchObject(PARADO);
    expect(await movimentos()).toEqual([]);
  });
});

test.describe("movimento normal", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("a troca de seção surge, acaba logo e não desloca nada", async ({ page }) => {
    const movimentos = await anotarMovimentos(page);
    await abrir(page, "/catalogo");
    // Abrir a página não anima: o movimento só responde a uma ação.
    expect(await movimentos()).toEqual([]);

    const painel = page.locator(".catalog-image-panel");
    await painel.evaluate((elemento) => Object.assign(elemento, { mesmoElemento: true }));
    await carregarSecoes(page);
    for (const secao of [/^Conflitos/, "Produtos"]) {
      const troca = await clicarEObservar(page.getByRole("button", { name: secao }));
      expect(troca.duracoes.length).toBeGreaterThan(0);
      for (const duracao of troca.duracoes) expect(duracao).toBeLessThanOrEqual(250);
      expect(troca.restantes).toBe(0);
      for (const alvo of troca.fim) expect(alvo).toMatchObject(PARADO);
      expect(troca.fim.map((alvo) => alvo.posicao)).toEqual(
        troca.inicio.map((alvo) => alvo.posicao),
      );
    }
    await expect(painel).toBeVisible();
    // Trocar de seção não remonta o painel de imagens, que guarda a busca em andamento.
    expect(await painel.evaluate((elemento) => "mesmoElemento" in elemento)).toBe(true);
    expect((await movimentos()).map(({ evento, alvo }) => `${evento} ${alvo}`)).toContain(
      "animationstart surgir",
    );
  });

  test("o item da barra cede ao toque e volta ao lugar", async ({ page }) => {
    await abrir(page, "/catalogo");
    const ofertas = barraMovel(page).getByRole("link", { name: "Ofertas" });
    const apertado = await formaAoApertar(page, ofertas);
    expect(apertado.transform).toBe("matrix(0.97, 0, 0, 0.97, 0, 0)");
    await expect(ofertas).toHaveCSS("transform", "none");
    await expect(page).toHaveURL(/\/catalogo$/);
  });

  test("o painel da exportação surge e a seta gira", async ({ page }) => {
    const movimentos = await anotarMovimentos(page);
    await abrirReativacaoComLista(page);
    const alternar = page.getByRole("button", { name: "Carrossel e período" });
    await expect(alternar).toHaveAttribute("aria-expanded", "true");
    expect(await movimentos()).toEqual([]);
    await alternar.click();
    await expect(page.getByLabel("Carrossel", { exact: true })).toHaveCount(0);
    const abertura = await clicarEObservar(alternar);
    expect(abertura.duracoes.length).toBeGreaterThan(0);
    for (const duracao of abertura.duracoes) expect(duracao).toBeLessThanOrEqual(250);
    for (const alvo of abertura.fim) expect(alvo).toMatchObject(PARADO);
    expect(abertura.fim.map((alvo) => alvo.posicao)).toEqual(
      abertura.inicio.map((alvo) => alvo.posicao),
    );
    expect((await movimentos()).map(({ evento, alvo }) => `${evento} ${alvo}`)).toContain(
      "transitionrun girar",
    );
  });
});
