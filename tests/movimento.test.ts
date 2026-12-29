import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const raiz = new URL("../", import.meta.url);
const ler = (caminho: string) => readFile(new URL(caminho, raiz), "utf8");

const PROPRIEDADES_LEVES = new Set(["transform", "scale", "translate", "opacity"]);
const DURACAO_MAXIMA_MS = 200;

async function lerEstilo() {
  const css = (await ler("src/movimento.css")).replace(/\/\*[\s\S]*?\*\//g, "");
  const inicioReduzido = css.indexOf("@media (prefers-reduced-motion: reduce)");
  assert.notEqual(inicioReduzido, -1, "falta o bloco de movimento reduzido");
  return { css, normal: css.slice(0, inicioReduzido), reduzido: css.slice(inicioReduzido) };
}

async function lerFontes() {
  const arquivos = (await readdir(new URL("src/", raiz), { recursive: true })).filter((nome) =>
    /\.(tsx?|css)$/.test(nome),
  );
  return Promise.all(
    arquivos.map(async (nome) => ({ nome, texto: await ler(`src/${nome.replaceAll("\\", "/")}`) })),
  );
}

const seletoresMov = (css: string) =>
  new Set([...css.matchAll(/\[data-mov="([^"]+)"\]/g)].map((achado) => achado[1]!));

test("movimento.css só anima transform e opacidade", async () => {
  const { css, normal } = await lerEstilo();

  const quadros = [...css.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.equal(quadros.length, css.match(/@keyframes/g)?.length);
  for (const [, corpo] of quadros)
    for (const [, propriedade] of corpo!.matchAll(/([\w-]+)\s*:/g))
      assert.ok(PROPRIEDADES_LEVES.has(propriedade!), `@keyframes anima ${propriedade}`);

  for (const [, valor] of normal.matchAll(/transition:\s*([^;]+);/g))
    for (const trecho of valor!.replace(/\([^()]*\)/g, "").split(",")) {
      const propriedade = trecho.trim().split(/\s+/)[0]!;
      assert.ok(PROPRIEDADES_LEVES.has(propriedade), `transition anima ${propriedade}`);
    }
  assert.doesNotMatch(css, /transition-property|infinite/);
});

test("nenhuma duração passa de 200ms", async () => {
  const { css } = await lerEstilo();
  const duracoes = [...css.matchAll(/(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g)].map(
    ([, numero, unidade]) => Number(numero) * (unidade === "s" ? 1000 : 1),
  );
  assert.ok(duracoes.length > 0);
  for (const duracao of duracoes) assert.ok(duracao <= DURACAO_MAXIMA_MS, `${duracao}ms`);
});

test("cada data-mov usado tem regra, e cada regra tem uso e versão sem movimento", async () => {
  const { normal, reduzido } = await lerEstilo();
  const usados = new Set<string>();
  for (const { nome, texto } of await lerFontes()) {
    if (!nome.endsWith(".tsx")) continue;
    for (const [, direto, expressao] of texto.matchAll(/data-mov=(?:"([^"]+)"|\{([^}]+)\})/g)) {
      const valores = direto ? [direto] : [...expressao!.matchAll(/"([^"]+)"/g)].map((v) => v[1]!);
      assert.ok(valores.length > 0, `${nome}: valor de data-mov precisa ser literal`);
      for (const valor of valores) usados.add(valor);
    }
  }
  const comRegra = [...seletoresMov(normal)].sort();
  assert.deepEqual([...usados].sort(), comRegra);
  assert.deepEqual([...seletoresMov(reduzido)].sort(), comRegra);
  for (const [, corpo] of reduzido.matchAll(/\[data-mov=[^{]+\{([^}]*)\}/g))
    assert.match(corpo!.trim(), /^(?:(?:animation|transition|transform): none;\s*)+$/);
});

test("sem transition-all em src e sem biblioteca de animação", async () => {
  for (const { nome, texto } of await lerFontes())
    assert.doesNotMatch(texto, /\btransition-all\b|transition:\s*all\b/, nome);

  const pacote = JSON.parse(await ler("package.json")) as Record<string, Record<string, string>>;
  const dependencias = Object.keys({ ...pacote.dependencies, ...pacote.devDependencies });
  assert.deepEqual(
    dependencias.filter((nome) =>
      /^(?:framer-motion|motion|gsap|animejs|lottie|popmotion|velocity-animate|@react-spring\/|react-spring|react-transition-group|@formkit\/auto-animate)/.test(
        nome,
      ),
    ),
    [],
  );
});
