/**
 * Planilhas de encarte bagunçadas: células mescladas, colunas vazias ou de
 * gestão, produto sem cabeçalho, cabeçalho repetido, blocos lado a lado, abas e
 * tabela sem cabeçalho. Os formatos vêm de encartes reais; os valores são
 * fictícios (o repositório é público).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { catalogoDaFixture, csv, lerComoATela, resumoCompleto, xlsx } from "./ingestao-apoio.ts";
import {
  prepararMatriz,
  separarCabecalhosDeSecao,
} from "../src/modules/planilhas/ingestao/index.ts";
import { lerMatrizPlanilha, lerPlanilha } from "../src/modules/planilhas/planilha.ts";
import {
  lerCamposDaLinha,
  processarLinhasOfertas,
} from "../src/modules/ofertas/processar-ofertas.ts";
import { aplicarRegras } from "../src/modules/ofertas/regras-oferta.ts";
import { motivosLeitura } from "../src/modules/ofertas/verificar-leitura.ts";
import { lerArquivoCampanha } from "../src/modules/reactivation/ler-campanhas.ts";

type Celulas = unknown[][];
const PADRAO = ["PRODUTO", "PREÇO", "CLUBE", "LIMITE"];
const BANANA = ["BANANA CATURRA KG", 3.49, 2.99, "LIMITE 5KG"];
const CAFE = ["CAFE ALFA 500G", 21.99, 19.99, "3 UND"];
const ARROZ = ["ARROZ BETA 5KG PARBO", 18.99, 17.99, "6 UND"];
const LEITE = ["LEITE GAMA 1L INTEGRAL", 5.49, 4.99, "12 UND"];
const PRODUTOS = [BANANA, CAFE, ARROZ, LEITE];

/** Livro com mesclas ("B1:C1"), célula inicial e uma ou mais abas. */
function livro(
  abas: { celulas: Celulas; mesclas?: string[]; origem?: string; oculta?: boolean }[],
): File {
  const arquivo = XLSX.utils.book_new();
  abas.forEach(({ celulas, mesclas = [], origem = "A1" }, indice) => {
    const aba = XLSX.utils.aoa_to_sheet([]);
    XLSX.utils.sheet_add_aoa(aba, celulas, { origin: origem });
    // Uma planilha que começa na coluna D diz isso no intervalo dela.
    if (origem !== "A1") aba["!ref"] = aba["!ref"]!.replace(/^A1/, origem);
    aba["!merges"] = mesclas.map((mescla) => XLSX.utils.decode_range(mescla));
    XLSX.utils.book_append_sheet(arquivo, aba, `Aba ${indice + 1}`);
  });
  arquivo.Workbook = { Sheets: abas.map(({ oculta }) => ({ Hidden: oculta ? 1 : 0 })) };
  return new File(
    [XLSX.write(arquivo, { type: "array", bookType: "xlsx" }) as ArrayBuffer],
    "encarte.xlsx",
  );
}

/** Passa pelo caminho da tela e resume cada oferta: nome, normal, Clube e texto do limite. */
async function ofertas(arquivo: File) {
  const { linhas, deteccao } = await lerComoATela(arquivo);
  assert.ok(linhas, `foi para o diálogo: ${JSON.stringify(deteccao)}`);
  const separadas = separarCabecalhosDeSecao(linhas);
  return {
    tipo: deteccao.tipo,
    ignoradas: separadas.secoes,
    linhas: separadas.linhas,
    lidas: separadas.linhas.map((linha) => {
      const { nome, preco, precoClube, limiteBruto } = lerCamposDaLinha(linha);
      return [nome, preco, precoClube, limiteBruto];
    }),
  };
}

test("planilha comum: a matriz preparada é o mesmo array", () => {
  const matriz = [PADRAO, ...PRODUTOS];
  assert.equal(prepararMatriz(matriz).matriz, matriz);
});

test("padrão 1: dados a partir da coluna D e coluna com o número da linha", async () => {
  const numerada = [["", ...PADRAO], ...PRODUTOS.map((p, i) => [i + 1, ...p])];
  assert.deepEqual((await ofertas(livro([{ celulas: numerada, origem: "D3" }]))).lidas, PRODUTOS);
  const { primeiraColuna } = await lerMatrizPlanilha(livro([{ celulas: numerada, origem: "D3" }]));
  assert.equal(primeiraColuna, 3);
  // Colunas vazias de verdade, sem o intervalo começar na D.
  const vazias = numerada.map((linha) => ["", "", "", ...linha]);
  assert.deepEqual((await ofertas(xlsx(vazias))).lidas, PRODUTOS);
});

test("padrão 1: o número da linha não vira limite de produto sem limite", async () => {
  for (const titulo of ["", "Nº", "ITEM"]) {
    const { lidas } = await ofertas(
      xlsx([
        [titulo, ...PADRAO],
        ...PRODUTOS.map(([nome, normal, clube], i) => [i + 1, nome, normal, clube, ""]),
      ]),
    );
    assert.deepEqual(
      lidas,
      PRODUTOS.map(([nome, normal, clube]) => [nome, normal, clube, ""]),
      titulo,
    );
  }
});

test("padrão 2: título mesclado acima do cabeçalho", async () => {
  const cabecalho = ["", "PRODUTO", "MARKUP", "PREÇO", "CLUBES", "LIMITE CLUBES", "MARKUP"];
  const dados = PRODUTOS.map(([nome, normal, clube, limite], i) => [
    i + 1,
    nome,
    30,
    normal,
    clube,
    limite,
    20,
  ]);
  const casos: [unknown[], string[]][] = [
    [
      ["", "SUGESTÃO ENCARTE", "", "CLUBE", ""],
      ["B1:C1", "D1:E1"],
    ],
    [
      ["", "SUGESTÃO ENCARTE VIRADA 02-03/01", "", "", "", "CLUBE", ""],
      ["B1:E1", "F1:G1"],
    ],
    [["", "", "", "OFERTAS DO CLUBE", "", "", ""], ["D1:G1"]],
  ];
  for (const [titulo, mesclas] of casos)
    assert.deepEqual(
      (await ofertas(livro([{ celulas: [titulo, cabecalho, ...dados], mesclas }]))).lidas,
      PRODUTOS,
      mesclas.join(" "),
    );
});

test("padrão 3: coluna do produto sem cabeçalho ou com o título do encarte", async () => {
  for (const titulo of [
    "",
    "SUGESTÃO ENCARTE VIRADA 02-03/01",
    "POMOÇÃO 02 E 03/01",
    "PROMOÇÃO 02 E 03/01",
  ]) {
    const { tipo, lidas } = await ofertas(
      xlsx([["", titulo, "PREÇO", "CLUBES", "LIMITE"], ...PRODUTOS.map((p, i) => [i + 1, ...p])]),
    );
    assert.deepEqual([tipo, lidas], ["automatico", PRODUTOS], titulo);
  }
});

test("padrão 3: com duas colunas de texto sem cabeçalho, pergunta em vez de escolher", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([
      ["", "", "PREÇO", "CLUBES"],
      ...PRODUTOS.map(([nome, normal, clube]) => ["FORNECEDOR DELTA LTDA", nome, normal, clube]),
    ]),
  );
  assert.equal(deteccao.tipo, "ambiguo");
});

test("padrão 4: custo, venda e markup repetido não são preço nem limite", async () => {
  const montar = (cabecalho: string[], valores: (p: unknown[]) => unknown[]) =>
    ofertas(xlsx([cabecalho, ...PRODUTOS.map(valores)]));
  const semLimite = PRODUTOS.map(([nome, normal, clube]) => [nome, normal, clube, ""]);
  // Custo e markup inteiros: sem ignorar a coluna, o motor leria limite 2 ou 30.
  const completa = await montar(
    ["PRODUTO", "CUSTO", "VENDA", "MARKUP", "PREÇO", "PREÇOS PARA CLUBES", "MARKUP"],
    ([nome, normal, clube]) => [nome, 2, 25, 30, normal, clube, 20],
  );
  assert.deepEqual(completa.lidas, semLimite);
  // Sem outro preço normal, "VENDA" é o preço normal.
  const comVenda = await montar(
    ["PRODUTO", "PREÇO DE CUSTO", "VENDA", "MARKUP", "CLUBES", "MARKUP"],
    ([nome, normal, clube]) => [nome, 2, normal, 30, clube, 20],
  );
  assert.deepEqual(comVenda.lidas, semLimite);
  // O custo nem chega à linha guardada com a oferta.
  assert.ok(completa.linhas.every((linha) => !Object.keys(linha).some((k) => /custo/i.test(k))));
});

test("padrão 5: cabeçalhos com espaço, plural e sem acento", async () => {
  for (const normal of ["PREÇO", "PRECO ", " VENDA ", "NORMAL", "PREÇOS"])
    for (const clube of ["PREÇOS PARA CLUBES", "CLUBES ", "CLUBE", "PREÇO CLUBES"])
      for (const limite of ["LIMITE CLUBES ", "LIMITE"])
        assert.deepEqual(
          (await ofertas(xlsx([["PRODUTOS ", normal, clube, limite], ...PRODUTOS]))).lidas,
          PRODUTOS,
          [normal, clube, limite].join("|"),
        );
});

test("padrão 6: formatos de limite dos encartes, com e sem limite", async () => {
  const casos: [string, string, number | null, string][] = [
    ["CAFE ALFA 500G", "LIMITE 3UND POR CPF", 3, "Unidade"],
    ["PICANHA BOV KG", "6 KG POR CPF", 6, "Kg"],
    ["CAFE ALFA 500G", "5UND POR CPF", 5, "Unidade"],
    ["REFRIG ALFA COLA 2L", "LIMITE 5 FARDO POR CPF", 40, "Unidade"],
    ["REFRIG ALFA COLA 2L", "LIMITE 5 CX POR CPF", 40, "Unidade"],
    ["CAFE ALFA 500G", "3 UNIDADES POR CPF", 3, "Unidade"],
    ["CAFE ALFA 500G", "", null, "Unidade"],
  ];
  const { lidas } = await ofertas(
    xlsx([
      ["", "", "CUSTO", "PREÇO", "CLUBES", "LIMITE CLUBES"],
      ...casos.map(([nome, limite], i) => [i + 1, nome, 2, 9.99, 8.99, limite]),
    ]),
  );
  assert.equal(lidas.length, casos.length);
  lidas.forEach(([nome, , , limite], i) => {
    const regras = aplicarRegras(String(nome), limite, "", "");
    assert.deepEqual([regras.limite, regras.unidade], casos[i]!.slice(2), String(limite));
  });
});

test("limite mesclado: copiado para cada item e marcado para conferir", async () => {
  const arquivo = () =>
    livro([
      {
        // A linha vazia no meio prova que as mesclas valem antes de ela sair.
        celulas: [
          ["OFERTAS"],
          [],
          PADRAO,
          ["CAFE ALFA 500G", 21.99, 19.99, "6 UND POR CPF"],
          ["ARROZ BETA 5KG PARBO", 18.99, 17.99],
          [],
          ["LEITE GAMA 1L INTEGRAL", 5.49, 4.99],
          ["OLEO DELTA 900ML", 7.49, 6.99, "2 UND"],
        ],
        mesclas: ["D4:D7"],
      },
    ]);
  const { lidas, linhas } = await ofertas(arquivo());
  assert.deepEqual(
    lidas.map(([nome, , , limite]) => [nome, limite]),
    [
      ["CAFE ALFA 500G", "6 UND POR CPF"],
      ["ARROZ BETA 5KG PARBO", "6 UND POR CPF"],
      ["LEITE GAMA 1L INTEGRAL", "6 UND POR CPF"],
      ["OLEO DELTA 900ML", "2 UND"],
    ],
  );
  const cruzadas = processarLinhasOfertas(linhas, []);
  assert.deepEqual(
    cruzadas.map((oferta) => motivosLeitura(oferta).some((m) => /mesclada/.test(m))),
    [true, true, true, false],
  );
  // O aviso não muda nada no cruzamento, com ou sem limite.
  const catalogo = await catalogoDaFixture();
  for (const LIMITE of ["6 UND POR CPF", ""]) {
    const linha = { PRODUTO: "BANANA CATURRA KG", OFERTA: 3.49, CLUBE: 2.99, LIMITE };
    const aviso = Object.fromEntries(
      Object.entries(linhas[1]!).filter(([chave]) => !PADRAO.includes(chave)),
    );
    assert.equal(Object.keys(aviso).length, 1);
    assert.deepEqual(
      resumoCompleto(processarLinhasOfertas([{ ...linha, ...aviso }], catalogo)),
      resumoCompleto(processarLinhasOfertas([linha], catalogo)),
    );
  }
});

test("limite mesclado também é marcado quando as colunas são mapeadas", async () => {
  const { tipo, linhas } = await ofertas(
    livro([
      {
        celulas: [["PRODUTO", "VENDA", "CLUBES", "LIMITE CLUBES"], CAFE, ARROZ.slice(0, 3), LEITE],
        mesclas: ["D2:D3"],
      },
    ]),
  );
  assert.equal(tipo, "automatico");
  assert.deepEqual(
    processarLinhasOfertas(linhas, []).map((o) => motivosLeitura(o).length),
    [1, 1, 0],
  );
});

test("preço mesclado da família vale para todos; mescla sozinha não cria oferta", async () => {
  const { lidas } = await ofertas(
    livro([
      {
        celulas: [
          PADRAO,
          ["SUCO ALFA UVA 25G", 1.29, 0.99, "10 UND"],
          ["SUCO ALFA MANGA 25G"],
          CAFE,
          [],
          LEITE,
        ],
        mesclas: ["B2:B3", "C2:C3", "D2:D3", "A4:A5", "B4:B5"],
      },
    ]),
  );
  assert.deepEqual(lidas, [
    ["SUCO ALFA UVA 25G", 1.29, 0.99, "10 UND"],
    ["SUCO ALFA MANGA 25G", 1.29, 0.99, "10 UND"],
    CAFE,
    LEITE,
  ]);
});

test("cabeçalho em duas linhas não vira oferta vazia", async () => {
  const { lidas } = await ofertas(
    livro([
      {
        celulas: [["PRODUTO", "PREÇO", "", "LIMITE"], ["", "NORMAL", "CLUBE", ""], ...PRODUTOS],
        mesclas: ["A1:A2", "B1:C1", "D1:D2"],
      },
    ]),
  );
  assert.deepEqual(lidas, PRODUTOS);
});

test("cabeçalho repetido, avisos e total saem e aparecem no resumo", async () => {
  const { lidas, ignoradas } = await ofertas(
    xlsx([
      PADRAO,
      BANANA,
      CAFE,
      PADRAO,
      ARROZ,
      LEITE,
      ["TOTAL", 49.96],
      ["Ofertas válidas até 12/12 ou enquanto durarem os estoques"],
      ["OBS: limite por CPF"],
    ]),
  );
  assert.deepEqual(lidas, PRODUTOS);
  assert.deepEqual(ignoradas, [
    "PRODUTO | PREÇO | CLUBE | LIMITE",
    "TOTAL | 49.96",
    "Ofertas válidas até 12/12 ou enquanto durarem os estoques",
    "OBS: limite por CPF",
  ]);
  // Produto sem preço ou com palavra parecida não é aviso.
  const produtos = [
    ["LAVA ROUPAS OMO TOTAL 800G"],
    ["LIMPADOR VALIDO 500ML"],
    ["OBSESSAO 70% 90G"],
    ["CAFE ALFA 500G DE 21,99 CLUBE 19,99 LIMITE DE 6 POR CPF"],
  ];
  assert.equal((await ofertas(xlsx([PADRAO, ...PRODUTOS, ...produtos]))).lidas.length, 8);
});

test("blocos lado a lado: o da direita entra depois do da esquerda", async () => {
  const comVao = xlsx([
    [...PADRAO, "", ...PADRAO],
    [...BANANA, "", ...ARROZ],
    [...CAFE, "", ...LEITE],
    ["OLEO DELTA 900ML", 7.49, 6.99, "2 UND"],
  ]);
  assert.deepEqual((await ofertas(comVao)).lidas, [
    BANANA,
    CAFE,
    ["OLEO DELTA 900ML", 7.49, 6.99, "2 UND"],
    ARROZ,
    LEITE,
  ]);
  const comCodigo = xlsx([
    ["COD", ...PADRAO, "COD", ...PADRAO],
    ["A9", ...BANANA, "B7", ...ARROZ],
    ["A8", ...CAFE, "B6", ...LEITE],
  ]);
  assert.deepEqual((await ofertas(comCodigo)).lidas, PRODUTOS);
  // Duas colunas de nome na mesma tabela não são dois blocos.
  const { matriz } = await lerMatrizPlanilha(
    xlsx([
      ["PRODUTO", "DESCRIÇÃO", "PREÇO", "CLUBE"],
      ["CAFE", "CAFE ALFA 500G", 21.99, 19.99],
    ]),
  );
  assert.equal(matriz.length, 2);
});

test("abas: usa a primeira com tabela de ofertas e ignora capa e aba oculta", async () => {
  const tabela = (produto: unknown[]) => ({ celulas: [PADRAO, produto, LEITE] });
  const capa = { celulas: [["CAPA"], ["Mercado Alfa"]] };
  const nomes = async (...abas: Parameters<typeof livro>[0]) =>
    (await ofertas(livro(abas))).lidas[0]![0];
  assert.equal(await nomes(tabela(CAFE), tabela(ARROZ)), CAFE[0]);
  assert.equal(await nomes(capa, tabela(ARROZ), tabela(CAFE)), ARROZ[0]);
  assert.equal(await nomes({ celulas: [] }, tabela(ARROZ)), ARROZ[0]);
  assert.equal(await nomes(capa, { ...tabela(CAFE), oculta: true }, tabela(ARROZ)), ARROZ[0]);
});

test("tabela sem cabeçalho: vai para o diálogo sem perder o primeiro produto", async () => {
  const { leitura, deteccao } = await lerComoATela(xlsx([["OFERTAS"], ...PRODUTOS]));
  assert.equal(leitura.cabecalhoCriado, 1);
  assert.deepEqual(leitura.matriz[1], ["COLUNA 1", "COLUNA 2", "COLUNA 3", "COLUNA 4"]);
  assert.deepEqual(deteccao.tipo === "ambiguo" && deteccao.sugestao, {
    indiceCabecalho: 1,
    colunas: { nome: 0, precoNormal: 1, precoClube: 2, limite: 3 },
  });
  assert.equal(leitura.linhas.length, PRODUTOS.length);
  // Cabeçalho com nomes desconhecidos continua sendo cabeçalho.
  const desconhecido = await lerMatrizPlanilha(xlsx([["ALFA", "BETA", "GAMA", "D"], ...PRODUTOS]));
  assert.equal(desconhecido.cabecalhoCriado, undefined);
});

test("nome dividido em colunas é juntado; nome já completo fica como está", async () => {
  const cabecalho = ["PRODUTO", "MARCA", "PESO", "PREÇO", "CLUBE"];
  const dividido = await ofertas(
    xlsx([
      cabecalho,
      ["ARROZ", "BETA", "5KG", 18.99, 17.99],
      ["CAFE", "ALFA", "500 G", 21.99, 19.99],
    ]),
  );
  assert.deepEqual(
    dividido.lidas.map(([nome]) => nome),
    ["ARROZ BETA 5KG", "CAFE ALFA 500 G"],
  );
  const completo = await ofertas(
    xlsx([
      cabecalho,
      ["ARROZ BETA 5 KG", "BETA", "5KG", 18.99, 17.99],
      ["CAFE ALFA 500G", "ALFA", 500, 21.99, 19.99],
    ]),
  );
  assert.deepEqual(
    completo.lidas.map(([nome]) => nome),
    ["ARROZ BETA 5 KG", "CAFE ALFA 500G"],
  );
});

test("Verificar leitura: limite no nome, preço em centavos e quebra de linha", () => {
  const base = {
    preco: 18.99,
    precoClube: 17.99,
    limite: 6,
    limiteBruto: "6 UND",
    porQuilo: false,
  };
  const motivos = (mudanca: object) =>
    motivosLeitura({ ...base, nome: "ARROZ BETA 5KG", ...mudanca }).join(" ");
  assert.equal(motivos({}), "");
  assert.match(motivos({ nome: "ARROZ BETA 5KG LIM 6 CPF" }), /limite dentro/);
  assert.match(motivos({ nome: "ARROZ BETA 5KG LIMITE 3UND" }), /limite dentro/);
  assert.match(motivos({ nome: "ARROZ BETA 5KG\nCAFE ALFA 500G" }), /quebra de linha/);
  assert.match(motivos({ preco: 1899, precoClube: 1799 }), /falta a vírgula/);
  assert.equal(motivos({ preco: 20, precoClube: 18 }), "");
  assert.equal(motivos({ nome: "LIMPADOR LIMAO 500ML" }), "");
});

test("lerPlanilha (catálogo) não passa pela arrumação", async () => {
  const celulas = [
    ["", "PRODUTO", "CUSTO", "PREÇO"],
    [1, "CAFE ALFA 500G", 15, 21.99],
    [2, "ARROZ BETA 5KG", 12, 18.99],
    [3, "LEITE GAMA 1L", 3, 5.49],
  ];
  const [primeira] = await lerPlanilha(xlsx(celulas));
  assert.deepEqual(
    { ...primeira },
    {
      "Coluna 1": 1,
      PRODUTO: "CAFE ALFA 500G",
      CUSTO: 15,
      PREÇO: 21.99,
    },
  );
  // CSV do catálogo: a coluna A continua de fora.
  const texto = "COD;PRODUTO;CUSTO\n1;CAFE ALFA 500G;15,00";
  assert.deepEqual(
    { ...(await lerPlanilha(csv(texto)))[0] },
    {
      PRODUTO: "CAFE ALFA 500G",
      CUSTO: "15,00",
    },
  );
  const real = new URL("fixtures/planilhas/CLUBE DO HORTI 08.12-09.12.xlsx", import.meta.url);
  const arquivo = () => new File([readFileSync(real)], "horti.xlsx");
  assert.deepEqual(
    await lerPlanilha(arquivo()),
    (await lerMatrizPlanilha(arquivo(), { preservarColunaA: true })).linhas,
  );
});

test("Reativação lê o mesmo encarte bagunçado, sem os avisos do rodapé", async () => {
  const campanha = await lerArquivoCampanha(
    livro([
      {
        celulas: [
          ["", "SUGESTÃO ENCARTE", "", "", ""],
          ["", "", "PREÇO", "CLUBES", "LIMITE CLUBES"],
          ...PRODUTOS.map((p, i) => [i + 1, ...p]),
          ["", "Ofertas válidas enquanto durarem os estoques"],
        ],
        mesclas: ["B1:E1"],
      },
    ]),
  );
  assert.equal(campanha.situacao, "lido");
  assert.deepEqual(
    campanha.registros.map((r) => [r.descricao, r.precoNormal, r.precoClube, r.limiteBruto]),
    PRODUTOS,
  );
});
