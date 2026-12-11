/**
 * Layouts alternativos da mesma planilha real (CLUBE DO HORTI): só mudam
 * cabeçalhos, ordem, colunas e formato. Depois da ingestão, o cruzamento tem
 * de ser idêntico ao do layout padrão, campo a campo, e ao gravado no main.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { processarLinhasOfertas } from "../src/modules/ofertas/processar-ofertas.ts";
import { aplicarMapeamento } from "../src/modules/planilhas/ingestao/index.ts";
import {
  catalogoDaFixture,
  csv,
  esperadoHorti,
  lerComoATela,
  matrizDoHorti,
  resumoCompleto,
  resumoGravado,
  xlsx,
} from "./ingestao-apoio.ts";

const original = matrizDoHorti();
const [cabecalhoOriginal, ...dadosOriginais] = original as [string[], ...unknown[][]];
const coluna = (nome: string) => cabecalhoOriginal.indexOf(nome);

/** Monta uma variante: novos nomes, só as colunas pedidas, na ordem pedida. */
function variante(colunas: Array<[origem: string | null, nome: string]>, dados = dadosOriginais) {
  return [
    colunas.map(([, nome]) => nome),
    ...dados.map((linha) =>
      colunas.map(([origem], i) => (origem === null ? `extra ${i}` : linha[coluna(origem)])),
    ),
  ];
}

let referencia: Promise<unknown> | null = null;
async function resultadoPadrao() {
  referencia ??= (async () => {
    const { linhas } = await lerComoATela(xlsx(original));
    return resumoCompleto(processarLinhasOfertas(linhas!, await catalogoDaFixture()));
  })();
  return referencia;
}

async function conferir(
  arquivo: File,
  tipoEsperado: "padrao" | "automatico" | "perfil" | "ambiguo",
) {
  const { deteccao, linhas, leitura } = await lerComoATela(arquivo);
  assert.equal(deteccao.tipo, tipoEsperado);
  const finais =
    linhas ?? aplicarMapeamento(leitura, deteccao.tipo === "ambiguo" ? deteccao.sugestao : null!);
  const ofertas = processarLinhasOfertas(finais, await catalogoDaFixture());
  assert.deepEqual(resumoGravado(ofertas), esperadoHorti());
  assert.deepEqual(resumoCompleto(ofertas), await resultadoPadrao());
}

test("cabeçalhos renomeados (Produto / Preço De / Preço Por / Limite por CPF)", async () => {
  await conferir(
    xlsx(
      variante([
        ["DESCRICAO", "Produto"],
        ["REFERENCIA", "Limite por CPF"],
        ["PRECO NORMAL", "Preço De"],
        ["PRECO PROMOCIONAL", "Preço Por"],
      ]),
    ),
    "automatico",
  );
});

test("colunas embaralhadas e linhas de título acima do cabeçalho", async () => {
  const matriz = variante([
    ["PRECO PROMOCIONAL", "Por"],
    [null, "Fornecedor"],
    ["DESCRICAO", "Descrição do item"],
    ["PRECO NORMAL", "De"],
    ["REFERENCIA", "Limite"],
  ]);
  await conferir(
    xlsx([["Tabela de ofertas ACME"], ["Válida de 08 a 09/12"], [], ...matriz]),
    "automatico",
  );
});

test("sem cabeçalho de preço que decida: De/Por pelo menor valor", async () => {
  await conferir(
    xlsx(
      variante([
        ["DESCRICAO", "Item"],
        ["PRECO NORMAL", "Valor"],
        ["PRECO PROMOCIONAL", "Valor Oferta"],
        ["REFERENCIA", "Limite por CPF"],
      ]),
    ),
    "automatico",
  );
});

test("colunas irrelevantes a mais (estoque, custo, fornecedor) não mudam nada", async () => {
  const dados = dadosOriginais.map((linha, i) => [...linha, 100 + i, 1.11, "ACME"]);
  const matriz = [
    ["Produto", "Limite", "Preço De", "Preço Por", "Estoque", "Custo", "Fornecedor"],
    ...dados.map((l) => [
      l[coluna("DESCRICAO")],
      l[coluna("REFERENCIA")],
      l[coluna("PRECO NORMAL")],
      l[coluna("PRECO PROMOCIONAL")],
      l[13],
      l[14],
      l[15],
    ]),
  ];
  await conferir(xlsx(matriz), "automatico");
});

test('colunas opcionais ausentes e preço normal com nome diferente ("Preço normal (R$)")', async () => {
  await conferir(
    xlsx(
      variante([
        ["DESCRICAO", "Mercadoria"],
        ["PRECO PROMOCIONAL", "Preço Clube"],
        ["REFERENCIA", "Limite"],
        ["PRECO NORMAL", "Preço normal (R$)"],
      ]),
    ),
    "automatico",
  );
});

test("formato: cabeçalho com quebra de linha e NBSP, preços como texto R$", async () => {
  const matriz = variante([
    ["DESCRICAO", " DESCRIÇÃO\nDO PRODUTO "],
    ["PRECO NORMAL", "PREÇO DE"],
    ["PRECO PROMOCIONAL", "PREÇO\nPOR"],
    ["REFERENCIA", "LIMITE"],
  ]).map((linha, i) =>
    i === 0
      ? linha
      : linha.map((valor, j) =>
          (j === 1 || j === 2) && typeof valor === "number"
            ? `R$ ${valor.toFixed(2).replace(".", ",")}`
            : valor,
        ),
  );
  await conferir(xlsx(matriz), "automatico");
});

function emCsv(matriz: unknown[][], separador: string, decimal: string): string {
  return matriz
    .map((linha) =>
      linha
        .map((valor) =>
          typeof valor === "number"
            ? String(valor).replace(".", decimal)
            : `"${String(valor ?? "").replace(/"/g, '""')}"`,
        )
        .join(separador),
    )
    .join("\r\n");
}

test("CSV com ponto e vírgula em Latin-1 (vírgula decimal)", async () => {
  const matriz = variante([
    ["DESCRICAO", "Produto"],
    ["PRECO NORMAL", "Preço De"],
    ["PRECO PROMOCIONAL", "Preço Por"],
    ["REFERENCIA", "Limite"],
  ]);
  await conferir(csv(emCsv(matriz, ";", ","), "fornecedor.csv", true), "automatico");
});

test("CSV com vírgula (ponto decimal)", async () => {
  const matriz = variante([
    ["DESCRICAO", "Produto"],
    ["PRECO NORMAL", "Preço De"],
    ["PRECO PROMOCIONAL", "Preço Por"],
    ["REFERENCIA", "Limite"],
  ]);
  await conferir(csv(emCsv(matriz, ",", "."), "fornecedor.csv"), "automatico");
});
