/**
 * Filtros "Revisar:" da tabela de ofertas: contagens, filtro da tabela e total
 * "precisam de revisão" saem da mesma regra (src/modules/ofertas/pendencias.ts).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  correspondeFiltro,
  motivosPendencia,
  opcoesFiltro,
  precisaRevisao,
  type FiltroPendencia,
} from "../src/modules/ofertas/pendencias.ts";
import { conferirCusto, type Oferta } from "../src/modules/ofertas/processar-ofertas.ts";

const NOTA = 0.55;

function oferta(extra: Partial<Oferta> = {}): Oferta {
  return {
    nome: "ARROZ MARCA 5KG",
    preco: 25,
    precoClube: 22.9,
    limiteBruto: "",
    ean: "7890000000001",
    codigo: "7890000000001",
    codigoInterno: "",
    codigos: ["7890000000001"],
    excecoes: [],
    imagem: "https://exemplo/arroz.png",
    encontrado: "ARROZ MARCA 5KG",
    nota: 0.95,
    custoPorCodigo: { "7890000000001": 18 },
    nomesPorCodigo: { "7890000000001": "ARROZ MARCA 5KG" },
    ...extra,
  } as Oferta;
}

const pronta = oferta();
const semCodigo = oferta({ codigos: [], codigo: "", ean: "", motivoRevisao: "Sem candidato" });
const comDuvida = oferta({ motivoRevisao: "Mais de uma marca no catálogo" });
const notaBaixa = oferta({ nota: 0.4 });
const semImagem = oferta({ imagem: "" });
const semPreco = oferta({ precoClube: null });
const clubeIgual = oferta({ precoClube: 25 });
const custoAcima = oferta({ custoPorCodigo: { "7890000000001": 30 } });

test("item pronto não aparece em nenhum filtro de revisão", () => {
  assert.equal(precisaRevisao(pronta, NOTA), false);
  assert.deepEqual(motivosPendencia(pronta, NOTA), {
    sem_imagem: false,
    sem_codigo: false,
    com_duvida: false,
    sem_preco_clube: false,
    custo_acima: false,
    clube_sem_desconto: false,
    verificar_leitura: false,
    match_desatualizado: false,
  });
});

test("cada filtro pega o seu motivo", () => {
  const casos: Array<[Oferta, FiltroPendencia]> = [
    [semImagem, "sem_imagem"],
    [semCodigo, "sem_codigo"],
    [comDuvida, "com_duvida"],
    [notaBaixa, "com_duvida"],
    [semPreco, "sem_preco_clube"],
    [custoAcima, "custo_acima"],
    [clubeIgual, "clube_sem_desconto"],
    [oferta({ precoClube: 26 }), "clube_sem_desconto"],
  ];
  for (const [item, filtro] of casos) {
    assert.equal(correspondeFiltro(item, filtro, NOTA), true, filtro);
    assert.equal(precisaRevisao(item, NOTA), true, filtro);
  }
  // Sem código e com motivo de revisão conta nos dois.
  assert.equal(correspondeFiltro(semCodigo, "com_duvida", NOTA), true);
  assert.equal(correspondeFiltro(notaBaixa, "com_duvida", 0.3), false); // sensibilidade menor
  // Custo igual ao Clube não é pendência; conferido, sai do filtro.
  assert.equal(
    correspondeFiltro(oferta({ custoPorCodigo: { "7890000000001": 22.9 } }), "custo_acima", NOTA),
    false,
  );
  assert.equal(correspondeFiltro(conferirCusto(custoAcima), "custo_acima", NOTA), false);
});

test("revisão manual libera imagem, código e dúvida, mas não os bloqueios de exportação", () => {
  const revisado = { revisadoManualmente: true };
  assert.equal(precisaRevisao({ ...semCodigo, ...revisado }, NOTA), false);
  assert.equal(precisaRevisao({ ...semImagem, ...revisado }, NOTA), false);
  assert.equal(precisaRevisao({ ...comDuvida, ...revisado }, NOTA), false);
  assert.equal(precisaRevisao({ ...clubeIgual, ...revisado }, NOTA), false);
  assert.equal(precisaRevisao({ ...semPreco, ...revisado }, NOTA), true);
  assert.equal(precisaRevisao({ ...custoAcima, ...revisado }, NOTA), true);
  assert.equal(
    correspondeFiltro({ ...comDuvida, codigoRevisadoManualmente: true }, "com_duvida", NOTA),
    false,
  );
});

test("contagens batem com o filtro da tabela; zerados aparecem, menos o custo", () => {
  const ofertas = [pronta, semCodigo, comDuvida, notaBaixa, semImagem, semPreco, custoAcima];
  const opcoes = opcoesFiltro(ofertas, NOTA, "todas");
  assert.deepEqual(
    opcoes.map((o) => [o.valor, o.rotulo, o.total]),
    [
      ["todas", "Todas", 7],
      ["sem_imagem", "Sem imagem", 1],
      ["sem_codigo", "Sem código", 1],
      ["com_duvida", "Com dúvida", 3],
      ["sem_preco_clube", "Sem preço clube", 1],
      ["custo_acima", "Custo acima do Clube", 1],
    ],
  );
  for (const opcao of opcoes) {
    const filtradas = ofertas.filter((o) => correspondeFiltro(o, opcao.valor, NOTA));
    assert.equal(filtradas.length, opcao.total, opcao.valor);
  }

  const valores = (filtro: FiltroPendencia) =>
    opcoesFiltro([pronta], NOTA, filtro).map((o) => [o.valor, o.total]);
  assert.deepEqual(valores("todas"), [
    ["todas", 1],
    ["sem_imagem", 0],
    ["sem_codigo", 0],
    ["com_duvida", 0],
    ["sem_preco_clube", 0],
  ]);
  // "Clube sem desconto" só aparece com item nessa situação.
  assert.deepEqual(
    opcoesFiltro([pronta, clubeIgual], NOTA, "todas")
      .filter((o) => o.valor === "clube_sem_desconto")
      .map((o) => [o.rotulo, o.total]),
    [["Clube sem desconto", 1]],
  );
  // "Match desatualizado" também, e uma confirmação antiga não o libera.
  const renomeada = oferta({ nomeManual: "ARROZ OUTRA 5KG", revisadoManualmente: true });
  assert.deepEqual(
    opcoesFiltro([pronta, renomeada], NOTA, "todas")
      .filter((o) => o.valor === "match_desatualizado")
      .map((o) => [o.rotulo, o.total]),
    [["Match desatualizado", 1]],
  );
  // Em uso, o filtro de custo continua visível mesmo zerado, para dar para voltar.
  assert.equal(valores("custo_acima").at(-1)?.[0], "custo_acima");
});

test("barra de revisão não tem o filtro Com pendência", async () => {
  const pagina = await readFile(
    new URL("../src/routes/_authenticated/ofertas.tsx", import.meta.url),
    "utf8",
  );
  for (const antigo of ["Com pendência", "Pendentes", "Preço ou custo"]) {
    assert.equal(pagina.includes(`"${antigo}"`), false, antigo);
  }
  assert.match(pagina, /opcoesFiltro\(ofertas, notaMinima, filtro\)/);
  assert.match(pagina, /correspondeFiltro\(item, filtroPendencia, notaMinima\)/);
  const hook = await readFile(
    new URL("../src/modules/ofertas/use-ofertas.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    hook,
    /precisamRevisao: ofertas\.filter\(\(item\) => precisaRevisao\(item, notaMinima\)\)/,
  );
});

test("sensibilidade fixa em 0,55 e sem coluna Confiança na tela", async () => {
  const { NOTA_MINIMA } = await import("../src/modules/ofertas/pendencias.ts");
  assert.equal(NOTA_MINIMA, 0.55);
  const pagina = await readFile(
    new URL("../src/routes/_authenticated/ofertas.tsx", import.meta.url),
    "utf8",
  );
  for (const removido of ["Sensibilidade", "Confiança", "setNotaMinima"]) {
    assert.equal(pagina.includes(removido), false, removido);
  }
});
