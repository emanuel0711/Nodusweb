/**
 * Regras globais decididas no QA da planilha Clube do Horti (itens 1 a 11),
 * testadas fora daquela planilha para valerem em qualquer importação.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import {
  aplicarRegras,
  converterParaKg,
  gramasDaFracaoDePreco,
  lerPrecoPorKg,
  semFracaoDePreco,
  unidadesPorFardo,
} from "../src/modules/ofertas/regras-oferta.ts";
import { processarLinhasOfertas, semPrecoClube } from "../src/modules/ofertas/processar-ofertas.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, codigo: string, extra: Partial<Produto> = {}): Produto {
  const porKg = /\bKG$/.test(description);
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
    ...extra,
  };
}

test("item 2: reconhece a fração do preço só quando o nome declara 'cada/por N g'", () => {
  assert.equal(gramasDaFracaoDePreco("ALHO A GRANEL A CADA 100G"), 100);
  assert.equal(gramasDaFracaoDePreco("Queijo prato cada 100 g"), 100);
  assert.equal(gramasDaFracaoDePreco("PRESUNTO POR 100GR"), 100);
  assert.equal(gramasDaFracaoDePreco("ALHO MR 100G EMBALADO"), null);
  assert.equal(gramasDaFracaoDePreco("BANANA KG"), null);
  assert.equal(semFracaoDePreco("ALHO A GRANEL A CADA 100G"), "alho a granel");
});

test("item 2: preço por Kg fica; preço da fração vira por Kg; sem referência pede conferência", () => {
  assert.deepEqual(lerPrecoPorKg(22.9, 100, 38.99), { porFracao: false, duvida: false });
  assert.deepEqual(lerPrecoPorKg(2.29, 100, 38.99), { porFracao: true, duvida: false });
  assert.deepEqual(lerPrecoPorKg(2.29, 100, null), { porFracao: false, duvida: true });
  assert.equal(converterParaKg(2.29, 100), 22.9);
  assert.equal(converterParaKg(1.99, 100), 19.9);
  assert.equal(converterParaKg(4.49, 250), 17.96);
});

test("item 2: oferta 'a cada 100G' sem preço no catálogo vai para revisão sem converter", () => {
  const [alho] = processarLinhasOfertas(
    [{ PRODUTO: "ALHO A GRANEL A CADA 100G", "Preço Normal": 2.29, "Preço promocional": 1.99 }],
    [produto("ALHO KG", "802")],
  );
  assert.deepEqual(alho!.codigos, ["802"]);
  assert.equal(alho!.preco, 2.29);
  assert.match(alho!.motivoRevisao ?? "", /a cada 100g/);
});

test("item 3: sem preço promocional = linha incompleta para o Clube", () => {
  assert.ok(semPrecoClube({ precoClube: null }));
  assert.ok(semPrecoClube({ precoClube: 0 }));
  assert.ok(!semPrecoClube({ precoClube: 4.99 }));
});

test("item 4: sem limite na planilha = sem limite na oferta", () => {
  assert.equal(aplicarRegras("MELANCIA KG", "", "1434", "").limite, null);
  assert.equal(aplicarRegras("FARINHA DE TRIGO 1KG", "", "", "789").limite, null);
});

test("itens 7 e 8: água 500ml e cerveja 473ml usam 12 por fardo; energético 473ml segue 6", () => {
  assert.equal(unidadesPorFardo("ÁGUA VALLE DO CAÍ 500ML COM GÁS"), 12);
  assert.equal(unidadesPorFardo("AGUA MINERAL 500 ML"), 12);
  assert.equal(unidadesPorFardo("CERVEJA SCHIN 473ML"), 12);
  assert.equal(unidadesPorFardo("CERV HEINEKEN 473 ML"), 12);
  assert.equal(unidadesPorFardo("ENERGETICO MONSTER 473ML"), 6);
  assert.equal(
    aplicarRegras("CERVEJA EISENBAHN 473ML", "LIMITE DE 10 FARDOS", "", "789").limite,
    120,
  );
});

test("item 9: dicionário de erros de digitação vale para oferta e catálogo", () => {
  const catalogo = [produto("ABOBRINHA ITALIA KG", "772"), produto("MACA FUJI KG", "1336")];
  assert.deepEqual(selecionarCodigosOferta("ABORINHA ITÁLIA KG", catalogo, true).codigos, ["772"]);
  assert.deepEqual(selecionarCodigosOferta("MAÇÃ FUGI KG", catalogo, true).codigos, ["1336"]);
  // O catálogo também pode ter a grafia errada.
  const comErro = [produto("MACA FUGI KG", "1335")];
  assert.deepEqual(selecionarCodigosOferta("MAÇÃ FUJI KG", comErro, true).codigos, ["1335"]);
});

test("item 10: 1.150g = 1150g = 1,15kg = 1,150kg; tamanhos diferentes não casam", () => {
  const catalogo = [
    produto("IOGURTE BATAVO 1150G PENSE ZERO MORANGO", "7891097103643"),
    produto("IOGURTE BATAVO 1,15KG PENSE ZERO AMEIXA", "7891097104640"),
    produto("IOGURTE BATAVO 1,150KG PENSE ZERO MAMAO", "7891097106422"),
    produto("IOGURTE BATAVO 170G PENSE ZERO MARACUJA", "7891097108891"),
  ];
  for (const nome of ["IOGURTE BATAVO 1.150g PENSE ZERO", "IOGURTE BATAVO 1150G PENSE ZERO"])
    assert.deepEqual(
      selecionarCodigosOferta(nome, catalogo, false).codigos.sort(),
      ["7891097103643", "7891097104640", "7891097106422"],
      nome,
    );
  // Em kg e L o separador continua decimal: 1.5kg = 1500g.
  const arroz = [produto("ARROZ TOP 1,5KG", "7896049960001")];
  assert.deepEqual(selecionarCodigosOferta("ARROZ TOP 1.5KG", arroz, false).codigos, [
    "7896049960001",
  ]);
});

test("item 11: limite cortado ainda dá o número e a unidade", () => {
  assert.deepEqual(
    aplicarRegras("FILE DE PEITO DE FRANGO S/ OSSO KG", "LIMITE DE 06KG POR", "", ""),
    {
      porQuilo: true,
      unidade: "Kg",
      limite: 6,
    },
  );
  // Sem KG no nome, o KG do limite decide que é por peso.
  assert.equal(
    aplicarRegras("FILE DE PEITO DE FRANGO", "LIMITE DE 06KG POR", "", "").unidade,
    "Kg",
  );
  assert.deepEqual(aplicarRegras("ABACAXI PEROLA", "LIMITE DE 05 UNDS PO", "", "789"), {
    porQuilo: false,
    unidade: "Unidade",
    limite: 5,
  });
  assert.equal(aplicarRegras("REPOLHO VERDE", "LIMITE DE 05 UN", "", "789").limite, 5);
});
