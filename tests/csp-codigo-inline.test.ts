/**
 * O uso normal do app não pode gerar relatórios falsos na CSP: nada de código
 * inline no HTML e nada de `eval`, nem o teste de `new Function` que o Zod faz.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { config, z } from "zod";
import { renderErrorPage } from "../src/lib/error-page";

const raiz = new URL("../", import.meta.url);

async function arquivos(pasta: string, extensoes: RegExp): Promise<string[]> {
  const lista = await readdir(new URL(pasta, raiz), { recursive: true });
  return lista.filter((nome) => extensoes.test(nome)).map((nome) => `${pasta}/${nome}`);
}

const ler = (caminho: string) => readFile(new URL(caminho, raiz), "utf8");

const semComentarios = (codigo: string) =>
  codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

const PROIBIDOS = {
  "evento inline no HTML": /\son[a-z]+\s*=\s*\\?["']/,
  "endereço javascript:": /["'`]\s*javascript:/i,
  dangerouslySetInnerHTML: /dangerouslySetInnerHTML/,
  "eval ou new Function": /\beval\s*\(|\bnew\s+Function\b/,
};

test("src e public não têm código inline nem eval", async () => {
  const caminhos = [
    ...(await arquivos("src", /\.tsx?$/)),
    ...(await arquivos("public", /\.(js|svg|html)$/)),
  ];
  assert.ok(caminhos.includes("src/lib/error-page.ts"));
  assert.ok(caminhos.includes("public/tema-inicial.js"));
  for (const caminho of caminhos) {
    const codigo = semComentarios(await ler(caminho));
    for (const [nome, padrao] of Object.entries(PROIBIDOS))
      assert.doesNotMatch(codigo, padrao, `${nome} em ${caminho}`);
  }
});

test("a página de erro recarrega o mesmo endereço por link, sem script", () => {
  const pagina = renderErrorPage();
  assert.doesNotMatch(pagina, /<script|<button|\son[a-z]+\s*=/i);
  assert.match(pagina, /<a class="primary" href="">Try again<\/a>/);
  assert.match(pagina, /<a class="secondary" href="\/">Go home<\/a>/);
});

const CHAMADA = "desligarEvalDoZod();";
const MODULOS_NO_NAVEGADOR = [
  "src/modules/planilhas/ingestao/perfis-layout.ts",
  "src/modules/reactivation/estado-reativacao.ts",
  "src/shared/recuperar-ofertas.ts",
  "src/shared/senha.ts",
];

test("todo módulo do navegador que monta objetos Zod desliga o eval antes", async () => {
  const comObjetos: string[] = [];
  for (const caminho of await arquivos("src", /\.tsx?$/)) {
    const codigo = semComentarios(await ler(caminho));
    if (!/from "zod"/.test(codigo) || !/\bz\s*\.\s*\w*object\(/i.test(codigo)) continue;
    if (caminho.endsWith(".functions.ts")) {
      // Só validam no servidor: a chamada levaria o Zod às telas que usam a função.
      assert.ok(!codigo.includes(CHAMADA), caminho);
      continue;
    }
    comObjetos.push(caminho);
    const chamada = codigo.indexOf(CHAMADA);
    assert.ok(chamada >= 0 && chamada < codigo.search(/=\s*z\b/), caminho);
  }
  assert.deepEqual(comObjetos.sort(), MODULOS_NO_NAVEGADOR);
});

/** Importa o código em um processo novo e conta quantas vezes `Function` foi construída. */
function contarNewFunction(codigo: string): number {
  const saida = execFileSync(
    process.execPath,
    [
      "--import",
      "./tests/register.mjs",
      "--input-type=module",
      "--eval",
      `let vezes = 0;
      globalThis.Function = new Proxy(Function, {
        construct(alvo, argumentos) {
          vezes += 1;
          return Reflect.construct(alvo, argumentos);
        },
      });
      ${codigo}
      console.log(vezes);`,
    ],
    { cwd: fileURLToPath(raiz), encoding: "utf8" },
  );
  return Number(saida.trim());
}

test("nenhum módulo do navegador aciona o new Function do Zod", () => {
  const controle = `const { z } = await import("zod"); z.object({ a: z.string() }).safeParse({});`;
  assert.ok(contarNewFunction(controle) > 0, "sem a chamada, o Zod testa new Function");
  for (const modulo of MODULOS_NO_NAVEGADOR)
    assert.equal(contarNewFunction(`await import("./${modulo}"); ${controle}`), 0, modulo);
});

test("a validação do Zod dá o mesmo resultado com e sem a compilação", () => {
  const montar = () =>
    z.object({
      email: z.string().trim().email("Informe um e-mail válido").max(20),
      itens: z.array(z.object({ preco: z.number().nullable(), nota: z.string().optional() })),
      tipo: z.discriminatedUnion("tipo", [
        z.object({ tipo: z.literal("arquivo"), nome: z.string().min(1) }),
        z.object({ tipo: z.literal("ofertas") }),
      ]),
    });
  const anterior = config().jitless ?? false;
  config({ jitless: false });
  const compilado = montar();
  config({ jitless: true });
  const interpretado = montar();
  config({ jitless: anterior });

  const entradas = [
    { email: " ana@exemplo.com ", itens: [{ preco: 1, extra: 1 }], tipo: { tipo: "ofertas" } },
    { email: "ana", itens: [{ preco: "1" }, {}], tipo: { tipo: "arquivo", nome: "" } },
    { email: 1, itens: null, tipo: { tipo: "outro" } },
    {},
    null,
  ];
  for (const entrada of entradas) {
    const a = compilado.safeParse(entrada);
    const b = interpretado.safeParse(entrada);
    assert.deepEqual([b.success, b.data, b.error?.issues], [a.success, a.data, a.error?.issues]);
  }
});
