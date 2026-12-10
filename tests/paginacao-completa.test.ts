/**
 * Cargas completas e mais rápidas do catálogo e da memória de códigos
 * (auditoria de 10/12/2026, PR 3).
 *
 * - O PostgREST devolve no máximo "Max rows" linhas por pedido. Antes, uma
 *   página com menos de 1000 linhas encerrava a carga: com o limite do projeto
 *   abaixo de 1000, o catálogo virava só a primeira página, sem aviso.
 * - As páginas seguintes saem em paralelo, ordenadas por id.
 * - A memória de códigos (offer_match_memory) passa de 1000 linhas.
 * - Uma importação de vários arquivos baixa o catálogo uma vez e recarrega só
 *   a categoria importada depois de cada arquivo.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { carregarEmPaginas, type PedidoPagina } from "../src/shared/paginacao.ts";
import { trocarCategoria, type Produto } from "../src/modules/catalogo/catalogo.ts";

/** Servidor falso: `total` linhas, no máximo `limite` por pedido, com latência. */
function servidor(total: number, limite: number, latenciaMs = 5) {
  const linhas = Array.from({ length: total }, (_, i) => ({ id: i }));
  const pedidos: Array<{ inicio: number; fim: number; contar: boolean }> = [];
  let simultaneos = 0;
  let maximoSimultaneo = 0;
  const buscar = async ({ inicio, fim, contar }: PedidoPagina) => {
    pedidos.push({ inicio, fim, contar });
    simultaneos++;
    maximoSimultaneo = Math.max(maximoSimultaneo, simultaneos);
    await new Promise((resolve) => setTimeout(resolve, latenciaMs));
    simultaneos--;
    const ate = Math.min(fim + 1, inicio + limite);
    return { dados: linhas.slice(inicio, ate), total: contar ? total : null };
  };
  return { buscar, pedidos, maximoSimultaneo: () => maximoSimultaneo };
}

test("traz todas as linhas mesmo com o limite do servidor abaixo de 1000", async () => {
  const falso = servidor(2_345, 500);
  const linhas = await carregarEmPaginas(falso.buscar);
  assert.equal(linhas.length, 2_345);
  assert.deepEqual(
    linhas.map((l) => l.id),
    Array.from({ length: 2_345 }, (_, i) => i),
  );
});

test("catálogo de 23.241 linhas: completo, em ordem e com páginas em paralelo", async () => {
  const falso = servidor(23_241, 1000);
  const linhas = await carregarEmPaginas(falso.buscar, { paralelas: 4 });
  assert.equal(linhas.length, 23_241);
  assert.equal(linhas.at(-1)!.id, 23_240);
  assert.equal(falso.pedidos.length, 24);
  assert.equal(falso.pedidos.filter((p) => p.contar).length, 1);
  assert.equal(falso.maximoSimultaneo(), 4);
});

test("memória de códigos com 1.500 linhas volta inteira", async () => {
  const falso = servidor(1_500, 1000);
  assert.equal((await carregarEmPaginas(falso.buscar)).length, 1_500);
});

test("sem contagem do servidor, continua até uma página vazia", async () => {
  const linhas = Array.from({ length: 1_200 }, (_, i) => ({ id: i }));
  const buscar = async ({ inicio, fim }: PedidoPagina) => ({
    dados: linhas.slice(inicio, Math.min(fim + 1, inicio + 500)),
    total: null,
  });
  assert.equal((await carregarEmPaginas(buscar)).length, 1_200);
});

test("tabela vazia e erro do servidor", async () => {
  assert.deepEqual(await carregarEmPaginas(servidor(0, 1000).buscar), []);
  await assert.rejects(
    carregarEmPaginas(async () => {
      throw new Error("falhou");
    }),
    /falhou/,
  );
});

test("importação troca só a categoria recarregada, mantendo as outras", () => {
  const produto = (id: string, category: string) =>
    ({ id, category, description: id }) as unknown as Produto;
  const existentes = [produto("a1", "A"), produto("b1", "B"), produto("a2", "A")];
  const novos = [produto("a3", "A")];
  assert.deepEqual(
    trocarCategoria(existentes, "A", novos).map((p) => p.id),
    ["b1", "a3"],
  );
});

test("telas usam a carga paginada e a importação baixa o catálogo uma vez", async () => {
  const ler = (caminho: string) => readFile(new URL(`../src/${caminho}`, import.meta.url), "utf8");
  const catalogo = await ler("modules/catalogo/catalogo.ts");
  assert.match(catalogo, /carregarEmPaginas(<\w+>)?\(/);
  assert.doesNotMatch(catalogo, /registros\.length < 1000/);
  const hookCatalogo = await ler("modules/catalogo/use-catalogo.ts");
  assert.doesNotMatch(hookCatalogo, /pagina\.length < (1000|tamanhoPagina)/);
  assert.match(hookCatalogo, /carregarProdutosDaCategoria\(/);
  // A carga do catálogo inteiro fica fora do laço dos arquivos.
  const laco = hookCatalogo.slice(hookCatalogo.indexOf("for (const arquivo of"));
  assert.doesNotMatch(
    laco.slice(0, laco.indexOf('cliente.rpc("import_catalog"')),
    /carregarTodosProdutos\(/,
  );
  const hookOfertas = await ler("modules/ofertas/use-ofertas.ts");
  assert.match(hookOfertas, /carregarEmPaginas(<\w+>)?\(/);
});
