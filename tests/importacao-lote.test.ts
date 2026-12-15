/**
 * Importação de vários arquivos no Catálogo: a conferência inicial barra o
 * lote inteiro antes de gravar, e o resumo conta cada situação.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  problemasDoLote,
  resultadoVazio,
  textoResumoImportacao,
} from "../src/modules/catalogo/importacao-lote.ts";
import { categoriaPeloNomeDoArquivo } from "../src/modules/planilhas/campos.ts";

const lido = (arquivo: string, produtos = 10) => ({
  arquivo,
  categoria: categoriaPeloNomeDoArquivo(arquivo),
  produtos,
});

test("lote com categorias diferentes e produtos válidos passa na conferência", () => {
  assert.deepEqual(problemasDoLote([lido("BEBIDAS.csv"), lido("SALGADOS.xlsx")]), []);
});

test("dois arquivos da mesma categoria barram o lote", () => {
  const problemas = problemasDoLote([
    lido("BEBIDAS.csv"),
    lido("BEBIDAS (1).csv"),
    lido("SALGADOS.csv"),
  ]);
  assert.equal(problemas.length, 1);
  assert.match(
    problemas[0]!,
    /BEBIDAS\.csv, BEBIDAS \(1\)\.csv viram a mesma categoria \(BEBIDAS\)/,
  );
});

test("maiúsculas e acentos não escondem a categoria repetida", () => {
  const problemas = problemasDoLote([lido("AÇOUGUE.csv"), lido("acougue.xlsx")]);
  assert.equal(problemas.length, 1);
});

test("arquivo sem produto válido ou ilegível barra o lote", () => {
  const problemas = problemasDoLote([
    lido("BEBIDAS.csv", 0),
    { ...lido("SALGADOS.xlsx", 0), erroLeitura: "arquivo corrompido" },
    lido("HORTI.csv"),
  ]);
  assert.deepEqual(problemas, [
    "BEBIDAS.csv: nenhum produto válido.",
    "SALGADOS.xlsx: não foi possível ler a planilha (arquivo corrompido).",
  ]);
});

test("resumo conta importados, bloqueados, falhas e não importados", () => {
  const importado = { ...resultadoVazio("A.csv", "A", "importado"), inseridos: 3 };
  const texto = textoResumoImportacao([
    importado,
    importado,
    resultadoVazio("B.csv", "B", "bloqueado", "outra categoria"),
    resultadoVazio("C.csv", "C", "falhou", "timeout"),
    resultadoVazio("D.csv", "D", "nao_importado"),
  ]);
  assert.equal(
    texto,
    "2 de 5 arquivo(s) importado(s), 1 bloqueado(s), 1 com falha, 1 não importado(s).",
  );
  assert.equal(textoResumoImportacao([importado]), "1 de 1 arquivo(s) importado(s).");
});
