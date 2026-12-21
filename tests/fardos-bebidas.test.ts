import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alterarAgrupamentoOfertas,
  aplicarFardoManual,
  cruzarOferta,
  processarLinhasOfertas,
} from "../src/modules/ofertas/processar-ofertas.ts";
import { aplicarRegras, unidadesPorFardo } from "../src/modules/ofertas/regras-oferta.ts";
import { ehBebida, fardoDeclarado, semFardo } from "../src/modules/ofertas/fardos.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

const produto = (id: string, description: string): Produto => ({
  id,
  description,
  ean: "789000000" + id.padStart(4, "0"),
  internal_code: null,
  promotion_code: null,
  unit: "UN",
  unit_price: null,
  cost: null,
  image_url: null,
  stock_quantity: 10,
});

const ean = (id: string) => "789000000" + id.padStart(4, "0");

const catalogo = [
  produto("1", "CERV BRAHMA CHOPP LT 350ML"),
  produto("2", "CERV BRAHMA CHOPP LT 350ML FD C/12"),
  produto("3", "REFRIG COCA COLA LT 350ML"),
  produto("4", "REFRIG COCA COLA 350ML PACK C/6"),
  produto("5", "REFRIG GUARANA ANTARCTICA 2L"),
  produto("6", "ISOTONICO POWERADE LIMAO 500ML"),
  produto("7", "CHOPP BRAHMA CLARO 1L"),
  produto("8", "REFRIG FANTA LARANJA 3L"),
  produto("9", "REFRIG COCA COLA 200ML"),
  produto("10", "CERV SKOL LT 269ML"),
  produto("11", "CERV HEINEKEN LT 350ML FD C/12"),
  produto("12", "CERVEJA HEINEKEN 330ML LONG NECK"),
];

const oferta = (nome: string, limite: string) =>
  processarLinhasOfertas([{ PRODUTO: nome, OFERTA: "9,99", LIMITE: limite }], catalogo);

test("multiplicadores padrão de fardo por volume e produto", () => {
  const casos: Array<[string, number]> = [
    ["REFRIG GUARANA ANTARCTICA 2L", 8],
    ["REFRIG COCA COLA 2 L", 8],
    ["REFRIG FANTA LARANJA 3L", 6],
    ["REFRIG COCA COLA 200ML", 12],
    ["CERV BRAHMA LATA 350ML", 12],
    ["CERV SKOL LT 269ML", 12],
    ["CERVEJA HEINEKEN 330ML LONG NECK", 24],
    ["CERV CORONA 330 ML EXTRA", 24],
    ["CERVEJA HEINEKEN LATA 473ML", 12],
    ["REFRIG SCHWEPPES TONICA LATA 330ML", 12],
    ["REFRIG COCA COLA LATA 350ML", 12],
    ["ISOTONICO POWERADE LIMAO 500ML", 6],
    ["CHOPP BRAHMA CLARO 1L", 6],
  ];
  for (const [nome, esperado] of casos) assert.equal(unidadesPorFardo(nome), esperado, nome);
});

test("limite em fardos é convertido pelo multiplicador do fardo aberto", () => {
  const casos: Array<[string, string, number]> = [
    ["GUARANA ANTARCTICA 2L", "2 fardos", 16],
    ["FANTA LARANJA 3L", "2 fardos", 12],
    ["COCA COLA 200ML", "1 fardo", 12],
    ["COCA COLA LATA 350ML", "1 fardo", 12],
    ["SKOL LATA 269ML", "2 fardos", 24],
    ["CERVEJA HEINEKEN 330ML LONG NECK", "2 fardos", 48],
    ["POWERADE LIMAO 500ML", "1 fardo", 6],
    ["CHOPP BRAHMA 1L", "3 fardos", 18],
  ];
  for (const [nome, limite, esperado] of casos) {
    const [item] = oferta(nome, limite);
    assert.ok(item, nome);
    assert.equal(item.fardo?.tipo, "avulso", nome);
    assert.equal(item.limite, esperado, nome);
  }
});

test("limite sem fardo não é multiplicado", () => {
  assert.equal(oferta("GUARANA ANTARCTICA 2L", "3 unidades")[0]?.limite, 3);
  assert.equal(aplicarRegras("REFRIG 2L", "2 fardos", "", "1", "UN", 1).limite, 2);
});

test("fardo de Brahma com 12 latas cadastrado fechado vale 1 und", () => {
  for (const nome of [
    "FARDO CERVEJA BRAHMA 350ML C/12",
    "FARDO DE BRAHMA LATA 350ML COM 12 UNDS",
    "BRAHMA 12X350ML",
  ]) {
    const [item, ...resto] = oferta(nome, "2 fardos");
    assert.equal(resto.length, 0, nome);
    assert.deepEqual(item?.codigos, [ean("2")], nome);
    assert.equal(item?.fardo?.tipo, "fechado", nome);
    assert.equal(item?.fardo?.unidadesPorFardo, 1, nome);
    assert.equal(item?.fardo?.quantidadeInterna, 12, nome);
    assert.equal(item?.limite, 2, nome);
    assert.equal(item?.agrupamentoDetectado, "single", nome);
  }
});

test("fardo de Coca 350ml com 6 latas cadastrado fechado vale 1 und", () => {
  const [item] = oferta("FARDO COCA COLA 350ML C/6", "3 fardos");
  assert.deepEqual(item?.codigos, [ean("4")]);
  assert.equal(item?.fardo?.tipo, "fechado");
  assert.equal(item?.limite, 3);
  assert.equal(item?.encontrado, "REFRIG COCA COLA 350ML PACK C/6");
});

test("oferta da lata avulsa não recebe o código do fardo fechado", () => {
  const [brahma] = oferta("CERVEJA BRAHMA LATA 350ML", "1 fardo");
  assert.deepEqual(brahma?.codigos, [ean("1")]);
  assert.equal(brahma?.limite, 12);
  const [coca] = oferta("COCA COLA LATA 350ML", "2 fardos");
  assert.deepEqual(coca?.codigos, [ean("3")]);
  assert.equal(coca?.limite, 24);
});

test("fardo citado sem fardo fechado no catálogo usa a unidade avulsa", () => {
  const [item] = oferta("FARDO REFRI GUARANA ANTARCTICA 2L", "2 fardos");
  assert.deepEqual(item?.codigos, [ean("5")]);
  assert.equal(item?.fardo?.tipo, "avulso");
  assert.equal(item?.limite, 16);
  assert.notEqual(item?.agrupamentoDetectado, "review");
});

test("fardo com quantidade diferente do cadastro fechado pede revisão", () => {
  const [item] = oferta("FARDO CERVEJA BRAHMA 350ML C/24", "1 fardo");
  assert.equal(item?.agrupamentoDetectado, "review");
  assert.ok(item?.motivoRevisao);
  assert.equal(item?.fardo?.tipo, "avulso");
  assert.equal(item?.limite, 24);
});

test("oferta avulsa com apenas o fardo fechado no catálogo pede revisão", () => {
  const [item] = oferta("CERVEJA HEINEKEN LATA 350ML", "1 fardo");
  assert.deepEqual(item?.codigos, [ean("11")]);
  assert.equal(item?.fardo?.tipo, "fechado");
  assert.equal(item?.limite, 1);
  assert.equal(item?.agrupamentoDetectado, "review");
  assert.match(item?.motivoAgrupamento ?? "", /fardo fechado/);
});

test("leitura de expressões de fardo", () => {
  assert.deepEqual(fardoDeclarado("CERV BRAHMA LT 350ML FD C/12"), { quantidade: 12 });
  assert.deepEqual(fardoDeclarado("FARDO COCA 2L"), { quantidade: null });
  assert.deepEqual(fardoDeclarado("COCA COLA 350ML PACK C/6"), { quantidade: 6 });
  assert.deepEqual(fardoDeclarado("BRAHMA 12X350ML"), { quantidade: 12 });
  assert.equal(fardoDeclarado("COCA COLA LATA 350ML"), null);
  assert.equal(fardoDeclarado("SUCO DEL VALLE CX 1L"), null);
  assert.equal(semFardo("CERV BRAHMA LT 350ML FD C/12"), "CERV BRAHMA LT 350ML");
  assert.equal(semFardo("FARDO REFRI GUARANA 1,5L"), "REFRI GUARANA 1,5L");
});

test("regras de fardo não se aplicam a produtos que não são bebida", () => {
  assert.equal(ehBebida("FRALDA POM POM JUMBO C/30"), false);
  assert.equal(fardoDeclarado("FRALDA POM POM JUMBO C/30"), null);
  const [item] = processarLinhasOfertas(
    [{ PRODUTO: "FRALDA POM POM JUMBO C/30", OFERTA: "39,90" }],
    [produto("20", "FRALDA POM POM JUMBO G C/30")],
  );
  assert.equal(item?.fardo, undefined);
});

test("escolha manual: cerveja 350ml em fardo aberto de 24 vence a regra Lata = 12", () => {
  const [item] = oferta("CERVEJA BRAHMA LATA 350ML", "2 fardos");
  assert.equal(item?.limite, 24);
  const manual = aplicarFardoManual(item!, { modo: "avulso", unidades: 24 }, catalogo);
  assert.deepEqual(manual.codigos, [ean("1")]);
  assert.equal(manual.limite, 48);
  assert.equal(manual.fardo?.manual, true);
  assert.deepEqual(manual.fardoManual, { modo: "avulso", unidades: 24 });
  assert.equal(manual.origemId, item?.origemId);
});

test("escolha manual resolve o fardo ambíguo e tira a linha da revisão", () => {
  const [item] = oferta("FARDO CERVEJA BRAHMA 350ML C/24", "1 fardo");
  assert.equal(item?.agrupamentoDetectado, "review");

  const fechado = aplicarFardoManual(item!, { modo: "fechado" }, catalogo);
  assert.deepEqual(fechado.codigos, [ean("2")]);
  assert.equal(fechado.limite, 1);
  assert.equal(fechado.agrupamentoDetectado, "single");
  assert.equal(fechado.motivoRevisao, null);

  const aberto = aplicarFardoManual(item!, { modo: "avulso", unidades: 24 }, catalogo);
  assert.deepEqual(aberto.codigos, [ean("1")]);
  assert.equal(aberto.limite, 24);
  assert.equal(aberto.agrupamentoDetectado, "single");
});

test("escolher fardo fechado sem cadastro fechado pede revisão", () => {
  const [item] = oferta("GUARANA ANTARCTICA 2L", "2 fardos");
  const manual = aplicarFardoManual(item!, { modo: "fechado" }, catalogo);
  assert.equal(manual.limite, 2);
  assert.equal(manual.agrupamentoDetectado, "review");
  assert.match(manual.motivoRevisao ?? "", /fardo fechado/);
});

test("escolha manual sobrevive ao recálculo da linha e ao reagrupamento", () => {
  const [item] = oferta("CERVEJA BRAHMA LATA 350ML", "1 fardo");
  const manual = aplicarFardoManual(item!, { modo: "avulso", unidades: 24 }, catalogo);

  // Recalcular a linha (como ao reabrir o rascunho) mantém a escolha.
  const recalculada = cruzarOferta(
    { ...manual.linhaOrigem, PRODUTO: manual.nome, LIMITE: manual.limiteBruto },
    catalogo,
    manual.nome,
    manual.excecoes,
    manual.fardoManual,
  );
  assert.equal(recalculada?.limite, 24);
  assert.deepEqual(recalculada?.fardoManual, { modo: "avulso", unidades: 24 });

  // Trocar o modo de agrupamento da linha também mantém a escolha.
  const { ofertas } = alterarAgrupamentoOfertas([manual], manual, "auto", catalogo);
  assert.equal(ofertas[0]?.limite, 24);
  assert.deepEqual(ofertas[0]?.fardoManual, { modo: "avulso", unidades: 24 });
});

test("voltar ao automático remove a escolha manual", () => {
  const [item] = oferta("CERVEJA BRAHMA LATA 350ML", "1 fardo");
  const manual = aplicarFardoManual(item!, { modo: "avulso", unidades: 24 }, catalogo);
  const automatico = aplicarFardoManual(manual, null, catalogo);
  assert.equal(automatico.fardoManual, undefined);
  assert.equal(automatico.fardo?.manual, undefined);
  assert.equal(automatico.limite, 12);
});

test("LATA/LT só indica bebida com volume em ml ou L: enlatados não pegam regra de fardo", () => {
  // Planilha CLUBE LOJA 10.12: "MILHO VERDE OLE 1,7KG LT" saía como fardo avulso de 12.
  assert.equal(ehBebida("MILHO VERDE OLE 1,7KG LT"), false);
  assert.equal(ehBebida("MISTURA LACTEA MOCOCA 395G CONDENSADA LT"), false);
  assert.equal(ehBebida("ATUM GOMES DA COSTA 170G LATA"), false);
  assert.equal(fardoDeclarado("MILHO VERDE OLE 1,7KG LT C/12"), null);
  const [milho] = processarLinhasOfertas(
    [{ PRODUTO: "MILHO VERDE OLE 1,7KG LT", OFERTA: 20, CLUBE: 18, LIMITE: "LIMITE DE 02 FARDOS" }],
    [produto("90", "MILHO VERDE OLE 1,7KG LT")],
  );
  assert.equal(milho!.fardo, undefined);
  // Bebidas em lata continuam bebidas, com ou sem a palavra da categoria.
  assert.equal(ehBebida("SKOL LATA 350ML"), true);
  assert.equal(ehBebida("WHISKY JACK DANIELS 330ML HONEY LEMONADE LT"), true);
  assert.equal(ehBebida("CERVEJA BRAHMA LATA"), true);
});
