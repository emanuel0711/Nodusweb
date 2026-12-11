/**
 * Compatibilidade exata com o layout atual: a ingestão flexível não pode mudar
 * nada em planilha que já é lida hoje. `lerMatrizPlanilha` devolve as mesmas
 * linhas de `lerPlanilha`, e o layout reconhecido segue pelo mesmo array.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { lerMatrizPlanilha, lerPlanilha } from "../src/modules/planilhas/planilha.ts";
import { processarLinhasOfertas } from "../src/modules/ofertas/processar-ofertas.ts";
import {
  ARQUIVO_HORTI,
  PASTA,
  catalogoDaFixture,
  csv,
  esperadoHorti,
  lerComoATela,
  resumoGravado,
} from "./ingestao-apoio.ts";

function arquivos(): File[] {
  const pasta = new URL("catalogo/", PASTA);
  return [
    new File([readFileSync(new URL(ARQUIVO_HORTI, PASTA))], ARQUIVO_HORTI),
    ...readdirSync(pasta)
      .sort()
      .map((nome) => new File([readFileSync(new URL(encodeURIComponent(nome), pasta))], nome)),
    csv("PRODUTO;OFERTA;CLUBE;LIMITE\nFrisco sabores 25g;5,99;4,99;3 unidades", "ofertas.csv"),
  ];
}

const valoresAtivos = (linha: object) => (linha as { __valoresAtivos?: unknown[] }).__valoresAtivos;

for (const preservarColunaA of [false, true])
  test(`lerMatrizPlanilha devolve as mesmas linhas de lerPlanilha (preservarColunaA=${preservarColunaA})`, async () => {
    for (const arquivo of arquivos()) {
      const antes = await lerPlanilha(arquivo, { preservarColunaA });
      const { linhas } = await lerMatrizPlanilha(arquivo, { preservarColunaA });
      assert.deepStrictEqual(linhas, antes, arquivo.name);
      assert.deepStrictEqual(linhas.map(valoresAtivos), antes.map(valoresAtivos), arquivo.name);
    }
  });

test("planilha real no modelo de cartaz é o layout padrão e segue pelo mesmo array", async () => {
  const arquivo = new File([readFileSync(new URL(ARQUIVO_HORTI, PASTA))], ARQUIVO_HORTI);
  const { leitura, deteccao, linhas } = await lerComoATela(arquivo);
  assert.equal(deteccao.tipo, "padrao");
  assert.strictEqual(linhas, leitura.linhas);
});

test("layout padrão: o cruzamento continua igual ao gravado no main", async () => {
  const arquivo = new File([readFileSync(new URL(ARQUIVO_HORTI, PASTA))], ARQUIVO_HORTI);
  const { linhas } = await lerComoATela(arquivo);
  assert.deepEqual(
    resumoGravado(processarLinhasOfertas(linhas!, await catalogoDaFixture())),
    esperadoHorti(),
  );
});

test("CSV simples PRODUTO;OFERTA;CLUBE;LIMITE também é padrão", async () => {
  const { leitura, deteccao, linhas } = await lerComoATela(
    csv("PRODUTO;OFERTA;CLUBE;LIMITE\nFrisco sabores 25g;5,99;4,99;3 unidades", "ofertas.csv"),
  );
  assert.equal(deteccao.tipo, "padrao");
  assert.strictEqual(linhas, leitura.linhas);
});

test("planilha só com nome e preço normal continua padrão (comportamento de hoje)", async () => {
  const { deteccao } = await lerComoATela(csv("Produto;Preço\nArroz 5kg;19,90", "ofertas.csv"));
  assert.equal(deteccao.tipo, "padrao");
});

test("colunas reordenadas, extras e título acima do cabeçalho: ainda padrão, sem mapeamento", async () => {
  const { deteccao } = await lerComoATela(
    csv(
      "Tabela da semana;;\n;;\nFORNECEDOR;PRECO PROMOCIONAL;ESTOQUE;DESCRICAO;PRECO NORMAL\nACME;2,99;40;BANANA CATURRA KG;3,29",
      "ofertas.csv",
    ),
  );
  assert.equal(deteccao.tipo, "padrao");
});

test("preço que o leitor atual perderia não segue pelo caminho de identidade", async () => {
  // Hoje "Preço normal (R$)" não é lido (só nome exato) e o Clube recebe preço 0.
  const { deteccao } = await lerComoATela(
    csv("Produto;Preço normal (R$);Preço Clube\nArroz Tio João 5kg;21,90;19,90", "ofertas.csv"),
  );
  assert.equal(deteccao.tipo, "automatico");
});
