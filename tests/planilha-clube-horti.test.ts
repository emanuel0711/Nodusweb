/**
 * Regressão com uma planilha real de ofertas (CLUBE DO HORTI 08.12-09.12.xlsx,
 * modelo de cartaz: REFERENCIA = limite, EAN = aviso de vigência) cruzada com
 * um recorte do catálogo real exportado em CSV (ponto e vírgula, Latin-1).
 *
 * O recorte em tests/fixtures/planilhas/catalogo traz só descrição, códigos,
 * unidade, estoque e preço de venda dos produtos parecidos com as ofertas;
 * custo e fornecedor ficaram de fora. Com ele, o cruzamento dá o mesmo
 * resultado que com o catálogo completo (23.241 produtos), exceto o aviso de
 * custo acima do preço Clube, que depende do custo (testado em
 * regras-qa-itens-12-16.test.ts com dados sintéticos).
 *
 * Os itens 1 a 16 do relatório de QA têm decisão e viraram testes.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { categoriaPeloNomeDoArquivo, lerPlanilha } from "../src/modules/planilhas/planilha.ts";
import { linhaParaProdutos, type Produto } from "../src/modules/catalogo/catalogo.ts";
import {
  processarLinhasOfertas,
  semPrecoClube,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";

const PASTA = new URL("./fixtures/planilhas/", import.meta.url);
const ARQUIVO_OFERTAS = "CLUBE DO HORTI 08.12-09.12.xlsx";

function arquivo(nome: string, url: URL): File {
  return new File([readFileSync(url)], nome);
}

async function lerOfertas() {
  return lerPlanilha(arquivo(ARQUIVO_OFERTAS, new URL(ARQUIVO_OFERTAS, PASTA)), {
    preservarColunaA: true,
  });
}

async function lerCatalogo(): Promise<{ produtos: Produto[]; linhasSemProduto: number }> {
  const pasta = new URL("catalogo/", PASTA);
  const produtos: Produto[] = [];
  let linhasSemProduto = 0;
  for (const nome of readdirSync(pasta).sort()) {
    const linhas = await lerPlanilha(arquivo(nome, new URL(encodeURIComponent(nome), pasta)));
    for (const linha of linhas) {
      const convertidos = linhaParaProdutos(linha, categoriaPeloNomeDoArquivo(nome), "2026-12-08");
      if (!convertidos.length) linhasSemProduto++;
      for (const p of convertidos)
        produtos.push({ ...p, id: `${nome}-${produtos.length}`, image_url: p.image_url ?? "" });
    }
  }
  return { produtos, linhasSemProduto };
}

let cache: Promise<Map<number, Oferta[]>> | null = null;
/** Ofertas por linha da planilha (linha 1 = cabeçalho), cruzadas linha a linha. */
function ofertasPorLinha() {
  cache ??= (async () => {
    const [linhas, { produtos }] = await Promise.all([lerOfertas(), lerCatalogo()]);
    return new Map(linhas.map((linha, i) => [i + 2, processarLinhasOfertas([linha], produtos)]));
  })();
  return cache;
}

test("planilha do Clube do Horti: lê as 38 linhas de produto, sem perder nenhuma", async () => {
  const linhas = await lerOfertas();
  assert.equal(linhas.length, 38);
  assert.deepEqual(Object.keys(linhas[0]!).slice(0, 5), [
    "DESCRICAO",
    "REFERENCIA",
    "EAN",
    "PRECO NORMAL",
    "PRECO PROMOCIONAL",
  ]);
  const ofertas = processarLinhasOfertas(linhas, []);
  // Leite (3 tipos) e Coca 200ml (2 sabores) viram variantes separadas.
  assert.equal(ofertas.length, 41);
  assert.ok(ofertas.every((o) => o.nome && o.preco != null));
});

test("catálogo em CSV Latin-1 com R$ e vírgula decimal importa sem linhas perdidas", async () => {
  const { produtos, linhasSemProduto } = await lerCatalogo();
  assert.equal(linhasSemProduto, 0);
  assert.ok(produtos.length > 2800);
  const alho = produtos.find((p) => p.description === "ALHO KG");
  assert.equal(alho?.internal_code, "802");
  assert.equal(alho?.unit, "KG");
  assert.ok(produtos.some((p) => p.description === "ACUCAR ALTO ALEGRE 1KG REFINADO"));
});

test("aviso de vigência na coluna EAN não vira código de barras", async () => {
  const porLinha = await ofertasPorLinha();
  for (const ofertas of porLinha.values())
    for (const oferta of ofertas) assert.ok(!/OFERTA/i.test(oferta.ean), oferta.nome);
});

/** Linhas já resolvidas: código, limite e unidade esperados. */
const ESPERADO: [linha: number, codigos: string, limite: number | null, unidade: string][] = [
  [2, "840", 5, "Kg"], // BANANA CATURRA KG
  [3, "1380", 10, "Kg"], // MAMÃO FORMOSA KG
  [5, "1083", 10, "Kg"], // LARANJA SUCO KG: "suco" não ativa regra de fardo em item por Kg
  [7, "1458", 5, "Kg"], // MELÃO ESPANHOL KG
  [8, "1663", 5, "Unidade"], // ABACAXI PÉROLA UND
  [10, "1335", 5, "Kg"], // MAÇÃ FUGI KG: o catálogo também grafa "FUGI"
  [13, "864", 5, "Kg"], // BATATA DOCE KG
  [14, "7898943152107", 5, "Unidade"], // BANDEJA DE BRÓCOLIS, preço promocional como texto
  [15, "10399", 5, "Unidade"], // REPOLHO VERDE UND
  [16, "1007", 5, "Kg"], // CENOURA KG
  [19, "1533", 5, "Kg"], // PEPINO SALADA KG
  [20, "857", 5, "Kg"], // BATATA BRANCA KG
  [21, "5159", 5, "Kg"], // PEPINO JAPONÊS KG
  [25, "7896275985318", 3, "Unidade"], // QUEIJO ... MUSSARELA FAT
  [28, "7896049962101", 10, "Unidade"], // ARROZ TOP 1KG: peso da embalagem, vendido por unidade
  [29, "7896508200034", 10, "Unidade"], // AÇUCAR ALTO ALEGRE 1KG REFINADO
  [36, "7896279600538", 20, "Unidade"], // ÓLEO DE SOJA COAMO 900ML
];

for (const [linha, codigos, limite, unidade] of ESPERADO) {
  test(`linha ${linha}: código ${codigos}, limite ${limite} ${unidade}`, async () => {
    const ofertas = (await ofertasPorLinha()).get(linha)!;
    assert.equal(ofertas.length, 1);
    const [oferta] = ofertas;
    assert.equal(oferta!.codigos.join(";"), codigos, oferta!.nome);
    assert.equal(oferta!.limite, limite);
    assert.equal(oferta!.unidade, unidade);
  });
}

test("linha 32: Pepsi 2L com limite em fardos usa 8 por fardo (2L = 8)", async () => {
  const [pepsi] = (await ofertasPorLinha()).get(32)!;
  assert.equal(pepsi!.limite, 40);
  assert.equal(pepsi!.fardo?.unidadesPorFardo, 8);
});

// Decisões do QA (itens 1 a 11 do relatório), aplicadas nesta planilha.

test("item 1: uva em bandeja com limite '05KG' fica em 5 bandejas", async () => {
  const [uva] = (await ofertasPorLinha()).get(6)!;
  assert.equal(uva!.unidade, "Unidade");
  assert.equal(uva!.limite, 5);
});

test("item 2: ALHO A GRANEL A CADA 100G acha ALHO KG e mantém o preço que já é por Kg", async () => {
  const [alho] = (await ofertasPorLinha()).get(22)!;
  assert.deepEqual(alho!.codigos, ["802"]);
  assert.equal(alho!.unidade, "Kg");
  assert.equal(alho!.limite, 5);
  // 22,90 está mais perto dos R$ 38,99/kg do catálogo do que 229,00.
  assert.equal(alho!.preco, 22.9);
  assert.equal(alho!.precoClube, 19.9);
});

test("item 2: o mesmo alho com preço da fração (2,29 a cada 100g) vira R$ 22,90/kg", async () => {
  const [linhas, { produtos }] = await Promise.all([lerOfertas(), lerCatalogo()]);
  const linha = { ...linhas[20]!, "PRECO NORMAL": 2.29, "PRECO PROMOCIONAL": 1.99 };
  const [alho] = processarLinhasOfertas([linha], produtos);
  assert.equal(alho!.preco, 22.9);
  assert.equal(alho!.precoClube, 19.9);
});

test("item 3: milho sem preço promocional fica marcado e não pode ser exportado", async () => {
  const [milho] = (await ofertasPorLinha()).get(17)!;
  assert.equal(milho!.precoClube, null);
  assert.ok(semPrecoClube(milho!));
  const outras = [...(await ofertasPorLinha()).entries()].filter(([linha]) => linha !== 17);
  assert.ok(outras.every(([, ofertas]) => ofertas.every((o) => !semPrecoClube(o))));
});

test("item 4: linhas sem limite saem sem limite (11, 17, 24, 39)", async () => {
  const porLinha = await ofertasPorLinha();
  for (const linha of [11, 17, 24, 39]) assert.equal(porLinha.get(linha)![0]!.limite, null);
});

test("item 5: leite Dalia em 3 tipos fica separado, 12 cada", async () => {
  const leites = (await ofertasPorLinha()).get(27)!;
  assert.deepEqual(
    leites.map((o) => o.nome),
    ["LEITE DALIA 1L integral", "LEITE DALIA 1L semidesnatado", "LEITE DALIA 1L desnatado"],
  );
  assert.ok(leites.every((o) => o.limite === 12 && o.agrupamentoDetectado === "split"));
});

test("item 6: Coca 200ml tradicional e zero separadas, 5 fardos x 12 = 60 cada", async () => {
  const cocas = (await ofertasPorLinha()).get(33)!;
  assert.deepEqual(
    cocas.map((o) => [o.codigos.join(";"), o.limite, o.fardo?.tipo]),
    [
      ["78908901", 60, "avulso"],
      // Coluna B (EAN-8) é o código principal; este recorte não expande o Código 2.
      ["78933873", 60, "avulso"],
    ],
  );
});

test("item 7: água 500ml com e sem gás, 5 fardos x 12 = 60", async () => {
  const porLinha = await ofertasPorLinha();
  assert.deepEqual(
    [34, 35].map((linha) => [
      porLinha.get(linha)![0]!.codigos.join(";"),
      porLinha.get(linha)![0]!.limite,
    ]),
    [
      ["7898571360578", 60],
      ["7898571360561", 60],
    ],
  );
});

test("item 8: cerveja 473ml usa 12 por fardo (Eisenbahn 10 fardos = 120, Schin 5 = 60)", async () => {
  const porLinha = await ofertasPorLinha();
  assert.equal(porLinha.get(37)![0]!.limite, 120);
  assert.equal(porLinha.get(38)![0]!.limite, 60);
  assert.equal(porLinha.get(38)![0]!.codigos.join(";"), "7896052602391");
});

test("item 9: ABORINHA (erro de digitação) acha ABOBRINHA ITALIA KG", async () => {
  const [abobrinha] = (await ofertasPorLinha()).get(18)!;
  assert.deepEqual(abobrinha!.codigos, ["772"]);
  assert.equal(abobrinha!.motivoRevisao, null);
});

test("item 10: iogurte 1.150g acha os Pense Zero 1150G do catálogo", async () => {
  const [iogurte] = (await ofertasPorLinha()).get(26)!;
  assert.equal(iogurte!.codigos.length, 5);
  assert.ok(
    Object.values(iogurte!.nomesPorCodigo ?? {}).every((n) => /1150G PENSE ZERO/.test(n)),
    JSON.stringify(iogurte!.nomesPorCodigo),
  );
});

test("item 11: limite cortado 'LIMITE DE 06KG POR' vira 6 kg", async () => {
  const [frango] = (await ofertasPorLinha()).get(30)!;
  assert.deepEqual(frango!.codigos, ["581"]);
  assert.equal(frango!.limite, 6);
  assert.equal(frango!.unidade, "Kg");
});

// Decisões do QA (itens 12 a 16), todas globais.

test("item 12: Pepsi 2L não leva o kit Guaraná+Pepsi; o kit fica só para escolha manual", async () => {
  const [pepsi] = (await ofertasPorLinha()).get(32)!;
  assert.deepEqual(pepsi!.codigos, ["7892840800000", "7892840802717"]); // 2L PET e 2L TWIST PET
  const kit = pepsi!.decisoesPorCodigo?.["7891991298254"];
  assert.equal(kit?.status, "descartado");
  assert.match(kit?.motivos.join(" ") ?? "", /kit ou combo/);
});

test("item 13: Eisenbahn 473ml sem estilo fica só com a Pilsen", async () => {
  const [cerveja] = (await ofertasPorLinha()).get(37)!;
  assert.deepEqual(cerveja!.codigos, ["7898367983356"]); // 473ML PILSEN LATA
  const ipa = cerveja!.decisoesPorCodigo?.["7898367984513"];
  assert.equal(ipa?.status, "descartado");
  assert.match(ipa?.motivos.join(" ") ?? "", /outro estilo de cerveja/);
});

test("item 14: farinha de trigo sem marca vai para revisão com todas as marcas de 1kg", async () => {
  const [farinha] = (await ofertasPorLinha()).get(24)!;
  assert.deepEqual(farinha!.codigos, []);
  assert.match(farinha!.motivoRevisao ?? "", /não informa a marca/);
  const nomes = Object.values(farinha!.decisoesPorCodigo ?? {}).map((d) => d.nome);
  for (const marca of ["ORQUIDEA", "FARINA", "ISABELA", "ORIGINALE"])
    assert.ok(
      nomes.some((nome) => nome.includes(marca)),
      marca,
    );
});

test("item 15: Dalia semidesnatado leva a comum e a Essencial, com a comum na frente", async () => {
  const [, semi] = (await ofertasPorLinha()).get(27)!;
  // 7898681791637 = LEITE UHT DALIA 1L SEMIDESNATADO (sem estoque, preferido)
  // 7898681796663 = LEITE UHT DALIA 1L ESSENCIAL SEMIDESNATADO
  assert.deepEqual(semi!.codigos, ["7898681791637", "7898681796663"]);
  assert.equal(semi!.ean, "7898681791637");
  assert.match(semi!.encontrado ?? "", /^LEITE UHT DALIA 1L SEMIDESNATADO \//);
  // O zero lactose continua fora: é outra variante.
  assert.ok(!semi!.codigos.includes("7898681791651"));
});

test("item 16: sinônimos e qualificadores acham o item do catálogo", async () => {
  const porLinha = await ofertasPorLinha();
  const esperado: [number, string][] = [
    [4, "1403"], // MANGA TOMMY KG -> MANGA KG (variedade)
    [12, "74468323520"], // ALFACE FOLHAS VERDES -> ALFACE VERDE FOLHAS UN (plural)
    [31, "7896275986513"], // LINGUIÇA ... FRIMESA 600G -> LING FRIMESA 600G (sinônimo)
    [39, "1564"], // PÊSSEGO NACIONAL KG -> PESSEGO KG (origem)
  ];
  for (const [linha, codigo] of esperado) {
    const [oferta] = porLinha.get(linha)!;
    assert.deepEqual(oferta!.codigos, [codigo], oferta!.nome);
    assert.equal(oferta!.motivoRevisao, null, oferta!.nome);
  }
});

test("item 14 nas outras linhas: uva, morango, ovos e farinha sem marca vão para revisão", async () => {
  const porLinha = await ofertasPorLinha();
  const semCodigo = [...porLinha.entries()]
    .filter(([, ofertas]) => ofertas.some((o) => !o.codigos.length))
    .map(([linha]) => linha);
  // Antes, uva, morango e ovos saíam pela descrição mais curta ou pelo estoque.
  assert.deepEqual(semCodigo, [6, 9, 23, 24]);
  const marcas: [number, string[]][] = [
    [9, ["SEIDEL", "VENTURA"]], // MORANGO BANDEJA 250G
    [23, ["ASI NUTREGGS", "AVIMOR"]], // BANDEJA DE OVOS BRANCOS COM 20UN
  ];
  for (const [linha, esperadas] of marcas) {
    const [oferta] = porLinha.get(linha)!;
    for (const marca of esperadas) assert.match(oferta!.motivoRevisao ?? "", new RegExp(marca));
  }
  // O limite e a unidade continuam certos enquanto a marca não é escolhida.
  assert.deepEqual(
    [9, 23].map((linha) => [porLinha.get(linha)![0]!.limite, porLinha.get(linha)![0]!.unidade]),
    [
      [4, "Unidade"],
      [5, "Unidade"],
    ],
  );
});
