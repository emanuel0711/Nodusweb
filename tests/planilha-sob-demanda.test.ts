/**
 * A rota Reativação não pode baixar o `xlsx` antes de um arquivo ser lido ou
 * exportado: nenhum caminho de imports estáticos da rota pode chegar nele.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { carregarSobDemanda } from "../src/modules/planilhas/carregar-sob-demanda.ts";
import { lerArquivoCampanha } from "../src/modules/reactivation/ler-campanhas.ts";
import { lerPlanilhaSexta } from "../src/modules/reactivation/ler-sexta.ts";

const RAIZ = fileURLToPath(new URL("../", import.meta.url));
const PLANILHA = "src/modules/planilhas/planilha.ts";
const RELATORIO = "src/modules/reactivation/relatorio-reativacao.ts";
/** A rota e as rotas-pai, que carregam junto com ela. */
const ENTRADAS = [
  "src/routes/__root.tsx",
  "src/routes/_authenticated/route.tsx",
  "src/routes/_authenticated/reativacao.tsx",
];

/** Arquivo do projeto apontado pelo import, ou `null` para pacote externo. */
function resolverNoProjeto(origem: string, destino: string): string | null {
  if (!destino.startsWith("@/") && !destino.startsWith(".")) return null;
  const semSufixo = destino.replace(/\?.*$/, "");
  const base = semSufixo.startsWith("@/")
    ? resolve(RAIZ, "src", semSufixo.slice(2))
    : resolve(RAIZ, dirname(origem), semSufixo);
  const achado = [".ts", ".tsx", "/index.ts", "/index.tsx", ""]
    .map((sufixo) => base + sufixo)
    .find((caminho) => existsSync(caminho));
  // Import que o teste não sabe seguir é um buraco na garantia, não um caminho livre.
  assert.ok(achado, `Import não resolvido: ${destino} em ${origem}`);
  return relative(RAIZ, achado);
}

/** Imports e reexports que ficam no JavaScript (fora `import type`/`export type`) e os `import()`. */
function importsDoArquivo(arquivo: string): { estaticos: string[]; dinamicos: string[] } {
  const fonte = ts.createSourceFile(
    arquivo,
    readFileSync(resolve(RAIZ, arquivo), "utf8"),
    ts.ScriptTarget.ES2022,
    true,
  );
  const estaticos: string[] = [];
  const dinamicos: string[] = [];
  const visitar = (no: ts.Node): void => {
    if (ts.isImportDeclaration(no) && ts.isStringLiteral(no.moduleSpecifier)) {
      if (!no.importClause?.isTypeOnly) estaticos.push(no.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(no) && no.moduleSpecifier) {
      if (!no.isTypeOnly && ts.isStringLiteral(no.moduleSpecifier))
        estaticos.push(no.moduleSpecifier.text);
    } else if (ts.isCallExpression(no) && no.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [destino] = no.arguments;
      if (destino && ts.isStringLiteral(destino)) dinamicos.push(destino.text);
    }
    ts.forEachChild(no, visitar);
  };
  visitar(fonte);
  return { estaticos, dinamicos };
}

/** Percorre os imports estáticos e guarda, para cada módulo alcançado, quem o importou. */
function grafoEstatico(entradas: readonly string[]) {
  const importadoPor = new Map<string, string | null>(entradas.map((entrada) => [entrada, null]));
  const dinamicos = new Set<string>();
  const fila = [...entradas];
  for (let arquivo = fila.shift(); arquivo; arquivo = fila.shift()) {
    if (!/\.tsx?$/.test(arquivo)) continue;
    const imports = importsDoArquivo(arquivo);
    for (const destino of imports.dinamicos)
      dinamicos.add(resolverNoProjeto(arquivo, destino) ?? destino);
    for (const destino of imports.estaticos) {
      const interno = resolverNoProjeto(arquivo, destino);
      const modulo = interno ?? destino;
      if (importadoPor.has(modulo)) continue;
      importadoPor.set(modulo, arquivo);
      if (interno) fila.push(interno);
    }
  }
  return { importadoPor, dinamicos };
}

/** "rota -> ... -> módulo", para a falha do teste dizer por onde ele entrou. */
function caminhoAte(importadoPor: Map<string, string | null>, modulo: string): string {
  const passos = [modulo];
  for (let origem = importadoPor.get(modulo); origem; origem = importadoPor.get(origem))
    passos.unshift(origem);
  return passos.join(" -> ");
}

test("a rota Reativação não alcança o xlsx por import estático", () => {
  const { importadoPor, dinamicos } = grafoEstatico(ENTRADAS);
  for (const modulo of ["xlsx", PLANILHA, RELATORIO])
    assert.ok(!importadoPor.has(modulo), caminhoAte(importadoPor, modulo));
  // O percurso passou mesmo pelos módulos da tela, e o xlsx entra só sob demanda.
  for (const modulo of [
    "src/modules/reactivation/use-reativacao.ts",
    "src/modules/reactivation/ler-campanhas.ts",
    "src/modules/reactivation/ler-sexta.ts",
    "src/modules/reactivation/exportar-reativacao.ts",
    "src/components/reativacao/PainelPlanilhas.tsx",
    "src/components/reativacao/ListaComparacao.tsx",
  ])
    assert.ok(importadoPor.has(modulo), modulo);
  assert.ok(dinamicos.has(PLANILHA));
  assert.ok(dinamicos.has(RELATORIO));
});

test("o percurso enxerga o xlsx quando o import é estático", () => {
  assert.ok(grafoEstatico([PLANILHA]).importadoPor.has("xlsx"));
  assert.ok(grafoEstatico([RELATORIO]).importadoPor.has("xlsx"));
});

test("falha ao baixar o módulo vira mensagem em português, com a causa preservada", async () => {
  const causa = new TypeError("Failed to fetch dynamically imported module");
  await assert.rejects(
    carregarSobDemanda(() => Promise.reject(causa)),
    (erro: Error) => {
      assert.match(erro.message, /módulo de planilhas não carregou/);
      assert.equal(erro.cause, causa);
      return true;
    },
  );
  assert.equal(await carregarSobDemanda(() => Promise.resolve(7)), 7);
});

test("leitor que não baixou é erro da tela, e não arquivo 'não lido' salvo no lote", async () => {
  const arquivo = new File(["PRODUTO;OFERTA;CLUBE\nCAFE TESTE 500G;9,99;8,99\n"], "campanha.csv");
  const semRede = registerHooks({
    resolve(destino, contexto, seguir) {
      if (destino === "@/modules/planilhas/planilha") throw new TypeError("sem rede");
      return seguir(destino, contexto);
    },
  });
  try {
    await assert.rejects(lerArquivoCampanha(arquivo), /módulo de planilhas não carregou/);
    await assert.rejects(lerPlanilhaSexta(arquivo, [], []), /módulo de planilhas não carregou/);
  } finally {
    semRede.deregister();
  }
  // De volta à rede, a mesma ação lê o arquivo.
  assert.equal((await lerArquivoCampanha(arquivo)).situacao, "lido");
});
