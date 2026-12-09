/**
 * Regressão das planilhas de oferta de 20.11 a 13.12 (18 arquivos: SEG, SEXTA
 * E SÁBADO, TERÇA DAS BEBIDAS, CLUBE DO HORTI, CARNE, FRIOS, LOJA, BEBIDAS,
 * ERVA/DOCE/PET, ARROZ/ÓLEO/AÇÚCAR/LEITE), cruzadas com o catálogo completo.
 *
 * Cada caso abaixo é uma linha real que ficava sem código porque a oferta e o
 * ERP escrevem o mesmo produto de jeitos diferentes. As descrições do catálogo
 * são as reais; códigos, estoque e custo são fictícios (o repositório é
 * público).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, codigo: string, porKg = false): Produto {
  return {
    id: codigo,
    description,
    ean: porKg ? null : codigo,
    internal_code: porKg ? codigo : null,
    promotion_code: null,
    unit: porKg ? "KG" : "UN",
    unit_price: null,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: 10,
  };
}

function codigos(oferta: string, catalogo: Produto[], porKg = false): string[] {
  return selecionarCodigosOferta(oferta, catalogo, porKg).codigos;
}

test("leve/pague com rolos: L32RL P30RL é um pacote de 32 rolos, não duas medidas", () => {
  const catalogo = [
    produto("PAPEL HIGIEN SIRIUS PREMIER 20MT L32RL P30RL FL DP", "1"),
    produto("PAPEL HIGIEN SIRIUS 30MT 12RL FL SP NEUTRO", "2"),
  ];
  assert.deepEqual(codigos("PAPEL HIGIEN SIRIUS PREMIER 20M L32RL", catalogo), ["1"]);
  assert.deepEqual(codigos("PAPEL HIG SIRIUS PREMIER 20M L32RL P30RL FL DP", catalogo), ["1"]);
});

test("ZERO AÇÚCAR na oferta = SEM AÇÚCAR no ERP, sem puxar a versão comum", () => {
  const catalogo = [
    produto("REFRIG SPRITE 2L LIMAO PET", "1"),
    produto("REFRIG SPRITE 2L SEM ACUCAR PET", "2"),
  ];
  assert.deepEqual(codigos("REFRIGERANTE SPRITE 2L ZERO AÇUCAR", catalogo), ["2"]);
  assert.deepEqual(codigos("REFRIGERANTE SPRITE 2L ZERO AÇUCAR PET", catalogo), ["2"]);
  assert.deepEqual(codigos("REFRIGERANTE SPRITE 2L", catalogo), ["1"]);
});

test("apóstrofo não quebra a marca: GOTAS D'OR = GOTAS DOR", () => {
  const catalogo = [produto("FILTRADO GOTAS DOR GARIBALDI 660ML BRANCO", "1")];
  assert.deepEqual(codigos("FILTRADO GOTAS D'OR GARIBALDI 660ML (EXCETO ZERO ALCOOL)", catalogo), [
    "1",
  ]);
});

test("SUINO na oferta = SUINA no ERP, mantendo com pele separado de sem pele", () => {
  const catalogo = [
    produto("CARNE SUINA PERNIL C/PELE", "406", true),
    produto("CARNE SUINA AVE SERRA PERNIL S/PELE RESF TEMP KG", "6234", true),
  ];
  assert.deepEqual(codigos("PERNIL SUINO COM PELE KG", catalogo, true), ["406"]);
});

test("abreviações do ERP: SANIT, TRADIC, HORT, INTEG, BD", () => {
  assert.deepEqual(
    codigos("AGUA SANITARIA QBOA 1L", [
      produto("AGUA SANIT QBOA 1L", "1"),
      produto("AMACIANTE QBOA 500ML MACIEZ CARINHO", "2"),
    ]),
    ["1"],
  );
  assert.deepEqual(
    codigos("REQUEIJÃO VIGOR 400G TRADIC", [
      produto("REQUEIJAO VIGOR 400G TRADICIONAL", "1"),
      produto("REQUEIJAO VIGOR 400G LIGHT", "2"),
      produto("REQUEIJAO VIGOR 400G ZERO LACTOSE", "3"),
    ]),
    ["1"],
  );
  assert.deepEqual(
    codigos("RÚCULA HORTI FLACH", [
      produto("RUCULA  HORT FLACH UN", "1"),
      produto("RUCULA VERDURAS BECKER", "2"),
    ]),
    ["1"],
  );
  assert.deepEqual(
    codigos("IOGURTE HOLANDES 1,8KG NATURAL INTEGRAL BALDE", [
      produto("IOGURTE HOLANDES 1.8KG NATURAL INTEG BD", "1"),
      produto("IOGURTE HOLANDES 1.8KG TRAD INTEG MORANGO BD", "2"),
    ]),
    ["1"],
  );
});

test("garrafão é só a embalagem, como garrafa e GRF", () => {
  assert.notDeepEqual(
    selecionarCodigosOferta(
      "BEBIDA LACTEA BIOLAT 1,150G GARRAFÃO",
      [
        produto("BEB LACTEA BIOLAT 1,150G MORANGO GRF", "1"),
        produto("BEB LACTEA BIOLAT 180G COCO GRF", "2"),
      ],
      false,
    ).motivo,
    "Nenhum código compatível encontrado no catálogo.",
  );
});

test("iogurte INTEGRAL não leva o DESNATADO da mesma marca", () => {
  const catalogo = [
    produto("IOGURTE FRIMESA 165G NATURAL DESNATADO COPO", "1"),
    produto("IOGURTE FRIMESA 165G NATURAL INTEGRAL COPO", "2"),
  ];
  assert.deepEqual(codigos("IOGURTE FRIMESA 165G NATURAL INTEGRAL", catalogo), ["2"]);
  assert.deepEqual(codigos("IOGURTE FRIMESA 165G NATURAL DESNATADO", catalogo), ["1"]);
});

test("dicionário de erros de digitação: EISENHBAN (oferta) e ACHOLATADO (ERP)", () => {
  assert.deepEqual(
    codigos("CERVEJA EISENHBAN 473ML", [
      produto("CERVEJA EISENBAHN 473ML PILSEN LATA", "1"),
      produto("CERVEJA EISENBAHN 473ML AMERICAN IPA LT", "2"),
    ]),
    ["1"],
  );
  assert.deepEqual(
    codigos("ACHOCOLATADO EM PÓ NESCAU 350G FATOR CRESCER", [
      produto("ACHOLATADO PO NESCAU 350G FATOR CRESCER", "1"),
      produto("ACHOC PO NESCAU 350G EMB 20G GRTS", "2"),
    ]),
    ["1"],
  );
});

test("descrição mais curta sem estoque não ganha sozinha de várias famílias com saldo", () => {
  // Antes, "MORANGO" (1 palavra, estoque zerado) ganhava de "SALADA FRUTA",
  // "ACAI BANANA" e "FRUTAS VERMELHAS" (com saldo) só por ter o nome mais curto.
  const catalogo = [
    { ...produto("BEB LACTEA BIOLAT 1,150G MORANGO GRF", "1"), stock_quantity: 0 },
    produto("BEB LACTEA BIOLAT 1,150G SALADA FRUTA GRF", "2"),
    produto("BEB LACTEA BIOLAT 1,150G ACAI BANANA", "3"),
    produto("BEB LACTEA BIOLAT 1,150G FRUTAS VERMELHAS", "4"),
  ];
  const selecao = selecionarCodigosOferta("BEBIDA LACTEA BIOLAT 1,150G GARRAFÃO", catalogo, false);
  assert.deepEqual(selecao.codigos, []);
  assert.match(selecao.motivo ?? "", /Mais de uma família/);
  // Com uma só família com saldo, vale o item 15: a mais curta na frente e a
  // com saldo junto.
  const umComEstoque = catalogo.map((p) => (p.ean === "4" ? p : { ...p, stock_quantity: 0 }));
  assert.deepEqual(
    selecionarCodigosOferta("BEBIDA LACTEA BIOLAT 1,150G GARRAFÃO", umComEstoque, false).codigos,
    ["1", "4"],
  );
});

test("S/AÇÚCAR do ERP é a versão zero: o pack tradicional não leva o pack sem açúcar", () => {
  const catalogo = [
    produto("REFRIG COCA COLA 350ML PACK. PROMO C/6UN", "1"),
    produto("REFRIG COCA COLA 350ML PACK. S/ACUCAR C/6UN", "2"),
  ];
  assert.deepEqual(codigos("REFRIG COCA COLA 350ML PACK C/6UN tradicional", catalogo), ["1"]);
  assert.deepEqual(codigos("REFRIG COCA COLA 350ML PACK C/6UN zero", catalogo), ["2"]);
});

test("SUGAR FREE é a versão zero: não entra na oferta que não pede zero", () => {
  const catalogo = [
    produto("ENERGETICO RED BULL 250ML ENERG DRINK", "1"),
    produto("ENERGETICO RED BULL 250ML TROPICAL", "2"),
    produto("ENERGETICO RED BULL 250ML SUGAR FREE", "3"),
    produto("ENERGETICO RED BULL 250ML SUGAR FREE POMELO", "4"),
  ];
  const comum = codigos("ENERGÉTICO RED BULL 250ML", catalogo);
  assert.ok(!comum.includes("3") && !comum.includes("4"), `veio ${comum.join(",")}`);
  assert.ok(comum.includes("1"));
  assert.deepEqual(codigos("ENERGÉTICO RED BULL 250ML ZERO", catalogo).sort(), ["3", "4"]);
});
