/**
 * "Buscar imagens" do Catálogo segue a seleção da tela (texto da busca +
 * arquivo/categoria). A tabela e a fila de imagens montam a consulta com a
 * mesma função, então este teste confere os filtros que ela gera.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  aplicarSelecaoCatalogo,
  filtrosBuscaCatalogo,
  SEM_CATEGORIA,
  TODAS,
} from "../src/modules/catalogo/catalogo.ts";
import { descreverSelecao } from "../src/modules/imagens/selecao-imagens.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

/** Construtor falso que só registra os filtros, como o do Supabase. */
class ConsultaFalsa {
  filtros: string[] = [];
  or(valor: string) {
    this.filtros.push(`or:${valor}`);
    return this;
  }
  eq(coluna: string, valor: string) {
    this.filtros.push(`eq:${coluna}=${valor}`);
    return this;
  }
  is(coluna: string, valor: null) {
    this.filtros.push(`is:${coluna}=${String(valor)}`);
    return this;
  }
}

const filtrar = (busca: string, categoria: string, codigo = false) =>
  aplicarSelecaoCatalogo(new ConsultaFalsa(), { busca, categoria }, codigo).filtros;

test("Caso A: texto sem categoria vira um filtro por palavra, sem filtro de categoria", () => {
  assert.deepEqual(
    filtrar("salgadinho ame", TODAS),
    filtrosBuscaCatalogo("salgadinho ame").map((filtro) => `or:${filtro}`),
  );
});

test("Caso B: texto + categoria combinam (AND) as palavras e a categoria", () => {
  assert.deepEqual(filtrar("lata", "BEBIDAS"), [
    ...filtrosBuscaCatalogo("lata").map((filtro) => `or:${filtro}`),
    "eq:category=BEBIDAS",
  ]);
});

test("sem texto, só a categoria; 'Sem categoria' vira category is null", () => {
  assert.deepEqual(filtrar("", "SALGADOS"), ["eq:category=SALGADOS"]);
  assert.deepEqual(filtrar("  ", SEM_CATEGORIA), ["is:category=null"]);
  assert.deepEqual(filtrar("", TODAS), []);
});

test("código exato digitado busca só o código, como a tabela", () => {
  assert.deepEqual(filtrar("1663", "BEBIDAS", true), [
    "or:internal_code.eq.1663,promotion_code.eq.1663,ean.eq.1663,additional_eans.cs.{1663}",
    "eq:category=BEBIDAS",
  ]);
  // Sem confirmação de código, o número é tratado como texto ("carvão 4 kg").
  assert.deepEqual(
    filtrar("4", TODAS),
    filtrosBuscaCatalogo("4").map((f) => `or:${f}`),
  );
});

test("a tabela do Catálogo e a fila de imagens usam a mesma seleção", async () => {
  const catalogo = await ler("src/modules/catalogo/use-catalogo.ts");
  const imagens = await ler("src/modules/imagens/use-imagens-pendentes.ts");
  assert.match(catalogo, /aplicarSelecaoCatalogo\(/);
  assert.match(imagens, /aplicarSelecaoCatalogo\(consulta, escopo, escopo\.somenteCodigoExato\)/);
  // Nenhum filtro de categoria escrito à mão sobrou na fila de imagens.
  assert.doesNotMatch(imagens, /\.eq\("category"/);
  // A fila é lida no clique, com o escopo atual, e não de uma lista em cache.
  assert.match(imagens, /await carregarFila\(escopo\)/);
});

test("o painel mostra a seleção que será buscada", () => {
  assert.equal(descreverSelecao(TODAS, ""), "Todas as categorias");
  assert.equal(descreverSelecao("BEBIDAS", " lata "), "BEBIDAS · busca “lata”");
  assert.equal(descreverSelecao(SEM_CATEGORIA, "x"), "Sem categoria · busca “x”");
});
