/**
 * Ofertas digitadas em texto livre: o leitor (`interpretar-texto.ts`) e a prévia
 * que cruza com o catálogo sem mexer na lista (`previa-texto.ts`).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { catalogoDaFixture, matrizDoHorti, resumoCompleto } from "./ingestao-apoio.ts";
import { interpretarTextoDeOfertas } from "../src/modules/planilhas/ingestao/interpretar-texto.ts";
import { lerPrecosRotulados } from "../src/modules/planilhas/ingestao/precos-rotulados.ts";
import {
  BLOQUEIO_SEM_PRECO_NORMAL,
  montarPreviaDoTexto,
} from "../src/modules/ofertas/previa-texto.ts";
import {
  alterarAgrupamentoOfertas,
  garantirIds,
  processarLinhasOfertas,
} from "../src/modules/ofertas/processar-ofertas.ts";
import { contarDigitadas } from "../src/modules/ofertas/ofertas-digitadas.ts";
import { rotulosPendencia } from "../src/modules/ofertas/pendencias.ts";
import { aplicarRegras } from "../src/modules/ofertas/regras-oferta.ts";

const EXEMPLO = "arroz blue ville 5kg parbo 18,99 clube 17,99 lim 6 cpf";

function ler(texto: string) {
  const lidas = interpretarTextoDeOfertas(texto);
  assert.equal(lidas.length, 1, texto);
  return lidas[0]!;
}
/** [situação, nome, preço normal, Clube, limite]. */
function resumo(texto: string) {
  const { situacao, linha } = ler(texto);
  return [situacao, linha?.PRODUTO, linha?.OFERTA, linha?.CLUBE, linha?.LIMITE];
}

interface OfertaReal {
  nome: string;
  normal: number;
  clube: number;
  limite: string;
}

/** Ofertas das planilhas das fixtures: DESCRICAO, REFERENCIA (limite), PRECO NORMAL e PROMOCIONAL. */
function ofertasDasFixtures(): OfertaReal[] {
  const matrizes: unknown[][][] = [matrizDoHorti()];
  for (const nome of ["planilhas-reais.json", "fim-de-semana-11-12-dez.json"])
    matrizes.push(
      ...Object.values(
        JSON.parse(
          readFileSync(new URL(`./fixtures/reativacao/${nome}`, import.meta.url), "utf8"),
        ) as Record<string, unknown[][]>,
      ),
    );
  const ofertas = new Map<string, OfertaReal>();
  for (const [cabecalho, ...linhas] of matrizes) {
    const coluna = (nome: string) => cabecalho!.indexOf(nome);
    for (const linha of linhas) {
      const nome = String(linha[coluna("DESCRICAO")] ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const normal = linha[coluna("PRECO NORMAL")];
      const clube = linha[coluna("PRECO PROMOCIONAL")];
      const limite = String(linha[coluna("REFERENCIA")] ?? "").trim();
      if (!nome || typeof normal !== "number" || typeof clube !== "number") continue;
      ofertas.set(JSON.stringify([nome, normal, clube, limite]), { nome, normal, clube, limite });
    }
  }
  return [...ofertas.values()];
}

const brl = (valor: number) => valor.toFixed(2).replace(".", ",");
const ESTILOS: Record<string, (oferta: OfertaReal) => string> = {
  "18,99 clube 17,99 lim 6 cpf": (o) =>
    `${o.nome.toLowerCase()} ${brl(o.normal)} clube ${brl(o.clube)} ${o.limite
      .replace(/LIMITE DE/i, "lim")
      .replace(/POR/i, "")
      .toLowerCase()}`,
  "de 18,99 por 17,99 limite": (o) =>
    `${o.nome} de ${brl(o.normal)} por ${brl(o.clube)} ${o.limite}`,
  "R$ 18,99 normal 17,99 clube": (o) =>
    `${o.nome} R$ ${brl(o.normal)} normal ${brl(o.clube)} clube, ${o.limite}`,
  "centavos com ponto": (o) =>
    `${o.nome} ${o.normal.toFixed(2)} clube ${o.clube.toFixed(2)} ${o.limite}`,
  "limite antes dos preços": (o) =>
    `${o.nome} ${o.limite} oferta ${brl(o.normal)} clube ${brl(o.clube)}`,
};

test("cinco jeitos de digitar os nomes das fixtures: nada errado sai como lida", () => {
  const ofertas = ofertasDasFixtures();
  assert.ok(ofertas.length > 100, `poucas ofertas nas fixtures: ${ofertas.length}`);
  for (const [estilo, escrever] of Object.entries(ESTILOS)) {
    let lidas = 0;
    for (const oferta of ofertas) {
      const texto = escrever(oferta);
      const { situacao, linha } = ler(texto);
      if (situacao !== "lida") continue;
      lidas++;
      const regras = (limite: string) => aplicarRegras(oferta.nome, limite, "", "");
      assert.deepEqual(
        [linha!.PRODUTO.toLowerCase(), linha!.OFERTA, linha!.CLUBE, regras(linha!.LIMITE)],
        [oferta.nome.toLowerCase(), oferta.normal, oferta.clube, regras(oferta.limite)],
        `${estilo}: ${texto}`,
      );
    }
    // O teste não pode passar só porque tudo foi para conferência.
    assert.ok(lidas >= ofertas.length * 0.95, `${estilo}: só ${lidas} de ${ofertas.length} lidas`);
  }
});

test("o exemplo do pedido vira a linha canônica, sem o texto original dentro dela", () => {
  const { trechoOriginal, ...lida } = ler(EXEMPLO);
  assert.equal(trechoOriginal, EXEMPLO);
  assert.deepEqual(lida, {
    situacao: "lida",
    motivos: [],
    linha: {
      PRODUTO: "arroz blue ville 5kg parbo",
      OFERTA: 18.99,
      CLUBE: 17.99,
      LIMITE: "lim 6 cpf",
    },
  });
});

test("linhas e ; separam ofertas; vírgula, E e marcador de lista não", () => {
  const lidas = interpretarTextoDeOfertas(
    "- LEITE DALIA 1L INTE, SEMI E DESN 4,99 clube 4,49\r\n\n1) COCA COLA 2L TRAD E ZERO 9,79 clube 9,49; *CAFE ALFA 500G* 21,99 clube 19,99",
  );
  assert.deepEqual(
    lidas.map(({ situacao, linha }) => [situacao, linha?.PRODUTO]),
    [
      ["lida", "LEITE DALIA 1L INTE, SEMI E DESN"],
      ["lida", "COCA COLA 2L TRAD E ZERO"],
      ["lida", "CAFE ALFA 500G"],
    ],
  );
  assert.deepEqual(interpretarTextoDeOfertas(" \n ; "), []);
});

test("preços: rótulo antes ou depois, R$, milhar e tamanho que parece preço", () => {
  const casos: [string, string, number, number][] = [
    ["cafe alfa 500g 21,99 no clube 19,99", "cafe alfa 500g", 21.99, 19.99],
    ["cafe alfa 500g 21,99 19,99 clube", "cafe alfa 500g", 21.99, 19.99],
    ["cafe alfa 500g clube 19,99 normal 21,99", "cafe alfa 500g", 21.99, 19.99],
    ["cafe alfa 500g promoção 21,99 clube 19,99", "cafe alfa 500g", 21.99, 19.99],
    ["cafe alfa 500g preço normal: R$ 21 preço clube: R$ 19", "cafe alfa 500g", 21, 19],
    ["tv alfa 50 pol 1.234,56 clube 999,99", "tv alfa 50 pol", 1234.56, 999.99],
    ["suco uva 1,50L 9,99 clube 8,99", "suco uva 1,50L", 9.99, 8.99],
    ["achocolatado alfa 2,01KG 39,99 clube 35,99", "achocolatado alfa 2,01KG", 39.99, 35.99],
    ["alho a granel a cada 100g 2,29 clube 1,99", "alho a granel a cada 100g", 2.29, 1.99],
    [
      "papel higien alfa premium max 30,99 clube 28,99",
      "papel higien alfa premium max",
      30.99,
      28.99,
    ],
  ];
  for (const [texto, nome, normal, clube] of casos)
    assert.deepEqual(resumo(texto), ["lida", nome, normal, clube, ""], texto);
});

test("KG do preço vira a unidade do nome; com peso no nome, pede conferência", () => {
  assert.deepEqual(resumo("banana caturra 3,49 kg clube 2,99/kg"), [
    "lida",
    "banana caturra KG",
    3.49,
    2.99,
    "",
  ]);
  assert.equal(resumo("banana caturra kg 3,49 kg clube 2,99 kg")[1], "banana caturra kg");
  assert.equal(ler("arroz alfa 5kg 18,99 kg clube 17,99").situacao, "conferir");
  // "3,49kg" colado pode ser peso: nunca vira preço calado.
  assert.equal(ler("tomate longa vida 3,49kg clube 2,99").situacao, "conferir");
});

test("limite: palavras, unidades, fardo com c/6 e texto cortado da planilha", () => {
  const casos: [string, string, number][] = [
    ["lim 6 cpf", "lim 6 cpf", 6],
    ["limite de 05 fardos por cpf", "limite de 05 fardos por cpf", 40],
    ["LIMITE DE 5 FARDOS C/6 UNDS POR CPF", "LIMITE DE 5 FARDOS C/6 UNDS POR CPF", 40],
    ["LIMITE DE 06 UNDS POR", "LIMITE DE 06 UNDS POR", 6],
    ["máx. 3 und por cliente", "máx. 3 und por cliente", 3],
    ["6 und por cpf", "6 und por cpf", 6],
    ["6x cpf", "6x cpf", 6],
    ["lim 4 bandejas", "lim 4 bandejas", 4],
    // As regras de fardo só conhecem o singular de caixa, cx e fd.
    ["limite 5 caixas", "limite 5 caixa", 40],
    ["lim 5 fds", "lim 5 fd", 40],
  ];
  for (const [digitado, limite, unidades] of casos) {
    const texto = `REFRIG ALFA COLA 2L 9,79 clube 9,49 ${digitado}`;
    assert.deepEqual(resumo(texto), ["lida", "REFRIG ALFA COLA 2L", 9.79, 9.49, limite], texto);
    assert.equal(aplicarRegras("REFRIG ALFA COLA 2L", limite, "", "").limite, unidades, texto);
  }
  assert.equal(resumo("queijo alfa kg 39,99 clube 35,99 lim 2,5kg")[4], "lim 2,5kg");
  assert.equal(resumo("arroz alfa 5kg 18,99 clube 17,99 sem limite")[4], "");
});

test("na dúvida a linha vai para conferência, com o motivo", () => {
  const casos: [string, number | null, number | null, RegExp][] = [
    ["carvao alfa 3kg 15,90", 15.9, null, /Um preço só/],
    ["leite alfa 1l 4,99 clube", null, 4.99, /Falta o preço normal/],
    ["cafe alfa 500g 21,99 19,99", 21.99, 19.99, /menor entrou como Clube/],
    ["cafe alfa 500g 19,99 21,99", 21.99, 19.99, /menor entrou como Clube/],
    ["picanha alfa kg de 69,90 por 59,90 clube 54,90", null, 54.9, /Mais de dois preços/],
    ["cafe alfa 500g 19,99 clube 21,99", 19.99, 21.99, /não é menor/],
    ["papel alfa max 4 un 5,99 clube 4,99", 5.99, 4.99, /parte do nome/],
    ["cafe alfa 500g 21,99 clube 19,99 6 und", 21.99, 19.99, /Texto fora do nome: "6 und"/],
    ["cafe alfa 500g 21,99 clube 19,99 por und", 21.99, 19.99, /Texto fora do nome: "por und"/],
    ["cafe alfa 500g limite 21,99 clube 19,99", 21.99, 19.99, /Sobrou palavra/],
    ["cafe alfa 500g 21 clube 19,99", null, 19.99, /número solto/],
    ["cafe alfa 500g lim 3 21,99 clube 19,99 lim 6", 21.99, 19.99, /Mais de um limite/],
    ["cafe 21,99 clube 19,99", 21.99, 19.99, /uma palavra só/],
  ];
  for (const [texto, normal, clube, motivo] of casos) {
    const { situacao, motivos, linha } = ler(texto);
    assert.deepEqual([situacao, linha?.OFERTA, linha?.CLUBE], ["conferir", normal, clube], texto);
    assert.match(motivos.join(" "), motivo, texto);
  }
});

test("quantidade, texto sem preço, sem nome ou longo demais não é lido", () => {
  for (const texto of [
    "sabao alfa 5un leve 3 pague 2 9,99",
    "suco alfa 1L 3 por 10,00",
    "suco alfa 1L 3 x 9,99",
    "suco alfa 1L 9,99 50% off na segunda unidade",
    "OFERTAS DA SEMANA",
    "arroz alfa 5kg 19 clube 17",
    "clube 17,99 normal 18,99",
    `${"arroz ".repeat(60)}18,99 clube 17,99`,
  ]) {
    const { situacao, motivos, linha } = ler(texto);
    assert.deepEqual([situacao, linha, motivos.length], ["nao_lida", null, 1], texto);
  }
});

test("os rótulos compartilhados não mudam o leitor estrito das planilhas", () => {
  assert.deepEqual(lerPrecosRotulados("CAFÉ ALFA 500G PROMOÇÃO 21,99 CLUBE 19,99"), {
    nome: "CAFÉ ALFA 500G",
    precoNormal: 21.99,
    precoClube: 19.99,
  });
  assert.equal(lerPrecosRotulados("CAFÉ ALFA 500G OFERTA 21,99 CLUBE 19,99"), null);
});

test("prévia: mesmo resultado do motor das planilhas, com os mesmos avisos", async () => {
  const catalogo = await catalogoDaFixture();
  const [linha] = await montarPreviaDoTexto(
    "BANANA CATURRA KG 3,49 clube 2,99 lim 5kg",
    catalogo,
    [],
  );
  const semOrigem = (ofertas: Parameters<typeof resumoCompleto>[0]) =>
    resumoCompleto(ofertas).map(({ origemId: _origem, ...resto }) => resto);
  assert.deepEqual(
    semOrigem(linha!.ofertas.map(({ oferta }) => oferta)),
    semOrigem(
      processarLinhasOfertas(
        [{ PRODUTO: "BANANA CATURRA KG", OFERTA: 3.49, CLUBE: 2.99, LIMITE: "lim 5kg" }],
        catalogo,
      ),
    ),
  );
  const [{ oferta, pendencias, clubeSemDesconto }] = linha!.ofertas as [
    (typeof linha)["ofertas"][number],
  ];
  assert.ok(oferta.id && oferta.codigos.length);
  assert.deepEqual([oferta.limite, oferta.unidade], [5, "Kg"]);
  assert.deepEqual(
    [linha!.bloqueio, pendencias.sem_preco_clube, clubeSemDesconto],
    [null, false, null],
  );
});

test("prévia: bloqueia sem preço normal; sem Clube entra e fica pendente", async () => {
  const [semNormal, semClube, naoLida, invertido] = await montarPreviaDoTexto(
    "leite alfa 1l 4,99 clube\ncarvao alfa 3kg 15,90\nsuco alfa 1L 3 por 10,00\ncafe alfa 500g 19,99 clube 21,99",
    [],
    [],
  );
  assert.equal(semNormal!.bloqueio, BLOQUEIO_SEM_PRECO_NORMAL);
  assert.equal(semClube!.bloqueio, null);
  assert.equal(semClube!.ofertas[0]!.pendencias.sem_preco_clube, true);
  assert.deepEqual(rotulosPendencia(semClube!.ofertas[0]!.pendencias), [
    "Sem imagem",
    "Sem código",
    "Com dúvida",
    "Sem preço clube",
  ]);
  assert.match(naoLida!.bloqueio!, /Promoção por quantidade/);
  assert.deepEqual(naoLida!.ofertas, []);
  assert.equal(invertido!.ofertas[0]!.clubeSemDesconto, "maior");
});

test("prévia: avisa repetida da lista e do próprio texto, sem alterar a lista", async () => {
  const lista = [{ nome: "ARROZ BLUE VILLE 5KG PARBO" }];
  const previa = await montarPreviaDoTexto(
    `${EXEMPLO}\ncafe alfa 500g 21,99 clube 19,99\nCAFE ALFA 500G 20,99 clube 18,99`,
    [],
    lista,
  );
  assert.deepEqual(
    previa.map(({ ofertas }) => ofertas[0]!.repetidaDe),
    ["ARROZ BLUE VILLE 5KG PARBO", null, "cafe alfa 500g"],
  );
  assert.deepEqual(lista, [{ nome: "ARROZ BLUE VILLE 5KG PARBO" }]);
});

test("prévia: origem própria; Manter agrupado na digitada não apaga a da planilha", async () => {
  const catalogo = await catalogoDaFixture();
  const planilha = garantirIds(
    processarLinhasOfertas(
      [{ PRODUTO: "BANANA CATURRA KG", OFERTA: 3.49, CLUBE: 2.99, LIMITE: "5kg" }],
      catalogo,
    ),
  );
  const digitar = async () =>
    (await montarPreviaDoTexto("COCA COLA 2L TRAD E ZERO 9,79 clube 9,49", catalogo, planilha))
      .flatMap(({ ofertas }) => ofertas)
      .map(({ oferta }) => oferta);
  const primeira = await digitar();
  const segunda = await digitar();
  const origens = [planilha, primeira, segunda].map((lote) => new Set(lote.map((o) => o.origemId)));
  assert.equal(new Set(origens.flatMap((origem) => [...origem])).size, 3);
  const juntas = [...planilha, ...primeira];
  // Só as digitadas fazem o envio de uma planilha perguntar antes.
  assert.equal(contarDigitadas(planilha), 0);
  assert.equal(contarDigitadas(juntas), primeira.length);
  const { ofertas } = alterarAgrupamentoOfertas(juntas, primeira[0]!, "grouped", catalogo);
  assert.equal(ofertas[0], planilha[0]);
  assert.equal(ofertas.length, 2);
  // Agrupar de novo não tira a marca de digitada.
  assert.equal(contarDigitadas(ofertas), 1);
});
