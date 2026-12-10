/**
 * Paginação do Catálogo sem a tabela sumir (auditoria de 10/12/2026, PR 4).
 *
 * Antes, cada troca de página trocava a tabela por "Carregando produtos" e a
 * paginação voltava a "1 de 1" até a resposta chegar.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const hook = await readFile(
  new URL("../src/modules/catalogo/use-catalogo.ts", import.meta.url),
  "utf8",
);

test("a página atual fica na tela enquanto a próxima carrega", () => {
  assert.match(hook, /placeholderData:\s*keepPreviousData/);
});

test("a página seguinte é buscada antes do clique, com a mesma consulta", () => {
  assert.match(hook, /prefetchQuery\(\s*consultaPaginaCatalogo\(/);
  assert.match(hook, /useQuery\(\{\s*\.\.\.consultaPaginaCatalogo\(/);
  // Não busca a seguinte a partir de dados antigos nem além da última página.
  assert.match(hook, /pagina \+ 1 < totalPaginas && !produtos\.isPlaceholderData/);
});
