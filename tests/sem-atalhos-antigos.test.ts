/**
 * Os atalhos de compatibilidade em src/lib (catalogo, codigos-oferta,
 * comparar-textos, planilha) foram removidos na auditoria de 10/12/2026
 * (PR 7). Cada regra tem um endereço só: src/modules ou src/shared.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";

const raiz = new URL("../", import.meta.url);
const REMOVIDOS = ["catalogo", "codigos-oferta", "comparar-textos", "planilha"];

async function arquivos(pasta: string): Promise<string[]> {
  const lista: string[] = [];
  for (const entrada of await readdir(new URL(pasta, raiz), { withFileTypes: true })) {
    const caminho = `${pasta}/${entrada.name}`;
    if (entrada.isDirectory()) lista.push(...(await arquivos(caminho)));
    else if (/\.tsx?$/.test(entrada.name)) lista.push(caminho);
  }
  return lista;
}

test("nenhum código importa os atalhos removidos de src/lib", async () => {
  const proibido = new RegExp(`["']@/lib/(${REMOVIDOS.join("|")})["']`);
  for (const caminho of await arquivos("src"))
    assert.doesNotMatch(await readFile(new URL(caminho, raiz), "utf8"), proibido, caminho);
  for (const nome of REMOVIDOS) assert.ok(!existsSync(new URL(`src/lib/${nome}.ts`, raiz)), nome);
});
