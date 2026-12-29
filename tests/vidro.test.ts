/**
 * Vidro da barra do celular: opcional, só nela, e com fundo sólido como padrão.
 * O contraste é conferido com as cores reais dos temas sobre fundos extremos.
 */
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";

const raiz = new URL("../src/", import.meta.url);
const ler = async (caminho: string) =>
  (await readFile(new URL(caminho, raiz), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");

type Regra = { contexto: string; seletor: string; corpo: string };

/** Regras do CSS com os blocos `@` que as envolvem. */
function regras(css: string): Regra[] {
  const lista: Regra[] = [];
  const pilha: string[] = [];
  let texto = "";
  for (const letra of css) {
    if (letra === "{") {
      pilha.push(texto.split(";").pop()!.trim().replace(/\s+/g, " "));
      texto = "";
    } else if (letra === "}") {
      const seletor = pilha.pop()!;
      if (!seletor.startsWith("@"))
        lista.push({ contexto: pilha.join(" "), seletor, corpo: texto });
      texto = "";
    } else texto += letra;
  }
  return lista;
}

const VIDRO = ".app-mobile-nav[data-vidro]";
const temDesfoque = ({ corpo }: Regra) => /backdrop-filter:[^;]*blur\(/.test(corpo);

test("a barra do celular só desfoca com data-vidro e dentro de @supports", async () => {
  const todas = regras(await ler("app-overrides.css"));
  const daBarra = todas.filter((regra) => regra.seletor.includes(".app-mobile-nav"));
  const comDesfoque = daBarra.filter(temDesfoque);
  assert.deepEqual(
    comDesfoque.map((regra) => regra.seletor),
    [VIDRO],
  );
  assert.match(comDesfoque[0]!.contexto, /^@supports .*backdrop-filter: blur/);

  // Na ordem inversa, a minificação descarta a propriedade sem prefixo.
  assert.match(
    comDesfoque[0]!.corpo,
    /-webkit-backdrop-filter: blur\(12px\);\s*backdrop-filter: blur\(12px\);/,
  );

  const base = daBarra.find(
    (regra) => regra.seletor === ".app-mobile-nav" && /position: fixed/.test(regra.corpo),
  );
  assert.match(base!.corpo, /background: var\(--card\);/);
});

test("menos transparência, mais contraste e cores forçadas voltam ao sólido", async () => {
  const todas = regras(await ler("app-overrides.css"));
  const solida = todas.findIndex(
    (regra) => regra.seletor === VIDRO && /backdrop-filter: none/.test(regra.corpo),
  );
  assert.ok(solida > todas.findIndex((regra) => regra.seletor === VIDRO && temDesfoque(regra)));
  const { contexto, corpo } = todas[solida]!;
  for (const preferencia of [
    "(prefers-reduced-transparency: reduce)",
    "(prefers-contrast: more)",
    "(forced-colors: active)",
  ])
    assert.ok(contexto.includes(preferencia), preferencia);
  assert.match(corpo, /background: var\(--card\);/);
  assert.match(corpo, /-webkit-backdrop-filter: none/);
});

test("nenhuma outra superfície usa desfoque de fundo", async () => {
  const arquivos = await readdir(raiz, { recursive: true });
  const seletores: string[] = [];
  for (const arquivo of arquivos.filter((nome) => nome.endsWith(".css")))
    seletores.push(
      ...regras(await ler(arquivo))
        .filter(temDesfoque)
        .map((r) => r.seletor),
    );
  assert.deepEqual(seletores.sort(), [VIDRO, ".app-sidebar"].sort());

  for (const arquivo of arquivos.filter((nome) => nome.endsWith(".tsx")))
    assert.doesNotMatch(await ler(arquivo), /backdrop-blur|backdropFilter/, arquivo);
});

type Cor = { rgb: number[]; alfa: number };

function lerCor(valor: string): Cor {
  const hex = valor.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  if (hex) return { rgb: hex.slice(1).map((parte) => parseInt(parte, 16)), alfa: 1 };
  const rgb = valor.match(/^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/);
  assert.ok(rgb, `cor não reconhecida: ${valor}`);
  return { rgb: rgb.slice(1, 4).map(Number), alfa: Number(rgb[4]) / 100 };
}

const sobre = ({ rgb, alfa }: Cor, fundo: number[]) =>
  rgb.map((canal, i) => canal * alfa + fundo[i]! * (1 - alfa));

function luminancia(rgb: number[]) {
  const [r, g, b] = rgb.map((canal) => {
    const v = canal / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contraste(a: number[], b: number[]) {
  const [maior, menor] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (maior! + 0.05) / (menor! + 0.05);
}

const FUNDOS = {
  preto: [0, 0, 0],
  branco: [255, 255, 255],
  vermelho: [255, 0, 0],
  verde: [0, 255, 0],
  laranja: [255, 138, 0],
  azul: [0, 0, 255],
};

for (const tema of [":root", ".dark"])
  test(`rótulos da barra de vidro têm 4,5:1 sobre qualquer fundo (${tema})`, async () => {
    const { corpo } = regras(await ler("styles.css")).find((regra) => regra.seletor === tema)!;
    const cor = (nome: string) =>
      lerCor(corpo.match(new RegExp(`(?:^|\\s)${nome}: ([^;]+);`))![1]!);
    const texto = cor("--foreground").rgb;
    for (const [nome, fundo] of Object.entries(FUNDOS)) {
      const vidro = sobre(cor("--vidro-barra"), fundo);
      for (const [item, atras] of Object.entries({
        normal: vidro,
        ativo: sobre(cor("--primary-soft"), vidro),
        "sob o cursor": sobre(cor("--muted"), vidro),
      })) {
        const valor = contraste(texto, atras);
        assert.ok(valor >= 4.5, `${item} sobre ${nome}: ${valor.toFixed(2)}`);
      }
    }
  });
