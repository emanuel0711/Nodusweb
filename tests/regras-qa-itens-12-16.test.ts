/**
 * Regras globais decididas no QA da planilha Clube do Horti (itens 12 a 16) e
 * o aviso de custo acima do preço Clube, testados com catálogos sintéticos
 * para valerem em qualquer importação.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import {
  alterarAgrupamentoOfertas,
  conferirCusto,
  conferirCustoPorId,
  cruzarOferta,
  custoAcimaDoClube,
  garantirIds,
  itensComCustoAcimaDoClube,
  manterAjustesManuais,
  ofertaParaExportar,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";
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

// Item 12: kits e combos.

test("item 12: kit ou combo com '+' não entra quando a oferta não fala em kit", () => {
  const comum = produto("REFRIG MARCA 2L PET", "7890000001001");
  const kit = produto("KIT REFRIG OUTRA 2L+MARCA 2L", "7890000001002");
  const combo = produto("REFRIG MARCA 2L + COPO", "7890000001003");
  const r = selecionarCodigosOferta("REFRIGERANTE MARCA 2L", [comum, kit, combo], false);
  assert.deepEqual(r.codigos, [comum.ean]);
  assert.equal(r.decisoesPorCodigo?.[kit.ean!]?.status, "descartado");
  assert.match(r.decisoesPorCodigo?.[kit.ean!]?.motivos.join(" ") ?? "", /kit ou combo/);
});

test("item 12: oferta que fala em kit continua achando o kit", () => {
  const kit = produto("KIT SHAMPOO MARCA 300ML + COND 300ML", "7890000001011");
  const shampoo = produto("SHAMPOO MARCA 300ML", "7890000001012");
  assert.deepEqual(
    selecionarCodigosOferta("KIT SHAMPOO MARCA 300ML + COND", [kit, shampoo], false).codigos,
    [kit.ean],
  );
});

// Item 13: estilo de cerveja.

test("item 13: cerveja sem estilo na oferta fica com a Pilsen", () => {
  const pilsen = produto("CERVEJA MARCA 473ML PILSEN LATA", "7890000001101");
  const ipa = produto("CERVEJA MARCA 473ML AMERICAN IPA LT", "7890000001102");
  const r = selecionarCodigosOferta("CERVEJA MARCA 473ML", [pilsen, ipa], false);
  assert.deepEqual(r.codigos, [pilsen.ean]);
  assert.match(r.decisoesPorCodigo?.[ipa.ean!]?.motivos.join(" ") ?? "", /outro estilo/);
});

test("item 13: estilo pedido na oferta é respeitado", () => {
  const pilsen = produto("CERVEJA MARCA 473ML PILSEN LATA", "7890000001111");
  const ipa = produto("CERVEJA MARCA 473ML AMERICAN IPA LT", "7890000001112");
  assert.deepEqual(
    selecionarCodigosOferta("CERVEJA MARCA IPA 473ML", [pilsen, ipa], false).codigos,
    [ipa.ean],
  );
});

test("item 13: sem Pilsen e com vários estilos, a oferta vai para revisão", () => {
  const ipa = produto("CERVEJA MARCA 473ML IPA LT", "7890000001121");
  const weiss = produto("CERVEJA MARCA 473ML WEISS LT", "7890000001122");
  const r = selecionarCodigosOferta("CERVEJA MARCA 473ML", [ipa, weiss], false);
  assert.deepEqual(r.codigos, []);
  assert.match(r.motivo ?? "", /estilo da cerveja/);
});

test("item 13: cerveja cujo cadastro não tem estilo segue como antes", () => {
  const lata = produto("CERVEJA MARCA 350ML LATA", "7890000001131");
  assert.deepEqual(selecionarCodigosOferta("CERVEJA MARCA 350ML", [lata], false).codigos, [
    lata.ean,
  ]);
});

// Item 14: oferta sem marca.

test("item 14: sem marca e com várias marcas, vai para revisão com todas", () => {
  const itens = [
    produto("FARINHA TRIGO ALFA 1KG TIPO 1", "7890000001201", { stock_quantity: 500 }),
    produto("FARINHA TRIGO BETA 1KG T1", "7890000001202", { stock_quantity: 0 }),
  ];
  const r = selecionarCodigosOferta("FARINHA DE TRIGO 1KG", itens, false);
  assert.deepEqual(r.codigos, []);
  assert.match(r.motivo ?? "", /não informa a marca e 2 marcas são compatíveis \(ALFA, BETA\)/);
  assert.deepEqual(r.candidatos?.map((p) => p.ean).sort(), itens.map((p) => p.ean).sort());
});

test("item 14: com a marca na oferta, a escolha continua automática", () => {
  const itens = [
    produto("FARINHA TRIGO ALFA 1KG TIPO 1", "7890000001211"),
    produto("FARINHA TRIGO BETA 1KG T1", "7890000001212"),
  ];
  assert.deepEqual(selecionarCodigosOferta("FARINHA DE TRIGO ALFA 1KG", itens, false).codigos, [
    itens[0]!.ean,
  ]);
});

test("item 14: tamanhos (P, G) e sabores não contam como marca", () => {
  const itens = [
    produto("REFRESCO PO MARCA LARANJA 25G", "7890000001221"),
    produto("REFRESCO PO MARCA UVA 25G", "7890000001222"),
  ];
  assert.equal(selecionarCodigosOferta("REFRESCO MARCA 25G", itens, false).codigos.length, 2);
});

// Item 15: linha padrão.

test("item 15: padrão sem estoque entra junto com a linha com estoque, e vem na frente", () => {
  const comum = produto("LEITE UHT MARCA 1L SEMIDESNATADO", "7890000001302", {
    stock_quantity: 0,
  });
  const linha = produto("LEITE UHT MARCA 1L ESSENCIAL SEMIDESNATADO", "7890000001301", {
    stock_quantity: 178,
  });
  const r = selecionarCodigosOferta("LEITE MARCA 1L SEMIDESNATADO", [linha, comum], false);
  // A comum vem primeiro mesmo com código maior: é a versão preferida.
  assert.deepEqual(r.codigos, [comum.ean, linha.ean]);
  assert.match(r.decisoesPorCodigo?.[comum.ean!]?.motivos.join(" ") ?? "", /versão padrão/);
  assert.match(r.decisoesPorCodigo?.[linha.ean!]?.motivos.join(" ") ?? "", /linha não pedida/);
});

test("item 15: padrão com estoque fica sozinho; a linha extra só aparece para escolha", () => {
  const comum = produto("LEITE UHT MARCA 1L SEMIDESNATADO", "7890000001311");
  const linha = produto("LEITE UHT MARCA 1L ESSENCIAL SEMIDESNATADO", "7890000001312");
  const r = selecionarCodigosOferta("LEITE MARCA 1L SEMIDESNATADO", [comum, linha], false);
  assert.deepEqual(r.codigos, [comum.ean]);
  assert.equal(r.decisoesPorCodigo?.[linha.ean!]?.status, "descartado");
});

test("item 15: a oferta que nomeia a linha fica só com ela", () => {
  const comum = produto("LEITE UHT MARCA 1L SEMIDESNATADO", "7890000001321");
  const linha = produto("LEITE UHT MARCA 1L ESSENCIAL SEMIDESNATADO", "7890000001322");
  assert.deepEqual(
    selecionarCodigosOferta("LEITE MARCA ESSENCIAL 1L SEMIDESNATADO", [comum, linha], false)
      .codigos,
    [linha.ean],
  );
});

test("item 15: a versão padrão dá o EAN, o nome e a imagem da oferta", () => {
  const comum = produto("LEITE UHT MARCA 1L SEMIDESNATADO", "7890000001332", {
    stock_quantity: 0,
    image_url: "https://exemplo.test/comum.png",
  });
  const linha = produto("LEITE UHT MARCA 1L ESSENCIAL SEMIDESNATADO", "7890000001331", {
    image_url: "https://exemplo.test/linha.png",
  });
  const oferta = cruzarOferta(
    { PRODUTO: "LEITE MARCA 1L SEMIDESNATADO", OFERTA: 6, CLUBE: 5, LIMITE: "" },
    [linha, comum],
  )!;
  assert.equal(oferta.ean, comum.ean);
  assert.equal(oferta.imagem, comum.image_url);
  assert.match(oferta.encontrado ?? "", /^LEITE UHT MARCA 1L SEMIDESNATADO \//);
});

// Item 16: sinônimos e qualificadores.

test("item 16: LINGUIÇA = LING e VERDES = VERDE nos dois lados", () => {
  const ling = produto("LING MARCA 600G SUINA CHURRASCO", "7890000001401");
  assert.deepEqual(
    selecionarCodigosOferta("LINGUIÇA CHURRASCO MARCA 600G", [ling], false).codigos,
    [ling.ean],
  );
  const alface = produto("ALFACE VERDE FOLHAS UN", "7890000001402");
  assert.deepEqual(selecionarCodigosOferta("ALFACE FOLHAS VERDES", [alface], false).codigos, [
    alface.ean,
  ]);
});

test("item 16: variedade ou origem leva ao item genérico por Kg quando é o único", () => {
  const pessego = produto("PESSEGO KG", "1564");
  const r = selecionarCodigosOferta("PÊSSEGO NACIONAL KG", [pessego], true);
  assert.deepEqual(r.codigos, ["1564"]);
  assert.match(r.decisoesPorCodigo?.["1564"]?.motivos.join(" ") ?? "", /nacional/);
});

test("item 16: com dois genéricos possíveis, a oferta segue para revisão", () => {
  const itens = [produto("MANGA KG", "1403"), produto("TOMMY KG", "1405")];
  const r = selecionarCodigosOferta("MANGA TOMMY KG", itens, true);
  assert.deepEqual(r.codigos, []);
});

test("item 16: o atalho do genérico vale só para Kg, não para item por unidade", () => {
  const generico = produto("SABONETE MARCA 90G", "7890000001411");
  assert.deepEqual(
    selecionarCodigosOferta("SABONETE MARCA LAVANDA 90G", [generico], false).codigos,
    [],
  );
});

// Custo acima do preço Clube.

function ofertaComCusto(custo: number | null, clube: number | null = 5): Oferta {
  const item = produto("SABAO PO MARCA 800G", "7890000001501", { cost: custo });
  return cruzarOferta({ PRODUTO: "SABAO EM PO MARCA 800G", OFERTA: 7, CLUBE: clube, LIMITE: "" }, [
    item,
  ])!;
}

test("custo: só sinaliza quando o custo é maior que o preço Clube", () => {
  assert.equal(custoAcimaDoClube(ofertaComCusto(5.01)), true);
  assert.equal(custoAcimaDoClube(ofertaComCusto(5)), false); // igual não é acima
  assert.equal(custoAcimaDoClube(ofertaComCusto(4.5)), false);
  assert.equal(custoAcimaDoClube(ofertaComCusto(null)), false); // sem custo cadastrado
  assert.equal(custoAcimaDoClube(ofertaComCusto(9, null)), false); // sem Clube: outro bloqueio
});

test("custo: lista código, nome e custo de cada item acima do Clube", () => {
  assert.deepEqual(itensComCustoAcimaDoClube(ofertaComCusto(6.5)), [
    { codigo: "7890000001501", nome: "SABAO PO MARCA 800G", custo: 6.5 },
  ]);
});

test("custo: o aviso não mexe na escolha de códigos nem no motivo de revisão", () => {
  const oferta = ofertaComCusto(6.5);
  assert.deepEqual(oferta.codigos, ["7890000001501"]);
  assert.equal(oferta.motivoRevisao, null);
});

test("custo: conferir tira o aviso; mudar preço Clube ou códigos traz de volta", () => {
  const conferida = conferirCusto(ofertaComCusto(6.5));
  assert.equal(custoAcimaDoClube(conferida), false);
  assert.equal(itensComCustoAcimaDoClube(conferida).length, 1); // continua visível
  assert.equal(custoAcimaDoClube({ ...conferida, precoClube: 4.99 }), true);
  assert.equal(
    custoAcimaDoClube({
      ...conferida,
      codigos: [...conferida.codigos, "7890000009999"],
      custoPorCodigo: { ...conferida.custoPorCodigo, "7890000009999": 1 },
    }),
    true,
  );
});

test("custo: acompanha os códigos escolhidos na mão", () => {
  const caro = produto("SABAO PO MARCA 800G", "7890000001511", { cost: 9 });
  const barato = produto("SABAO PO MARCA 800G PERFUME", "7890000001512", { cost: 3 });
  const oferta = cruzarOferta(
    { PRODUTO: "SABAO EM PO MARCA 800G", OFERTA: 7, CLUBE: 5, LIMITE: "" },
    [caro, barato],
  )!;
  assert.equal(custoAcimaDoClube({ ...oferta, codigos: [barato.ean!] }), false);
  assert.equal(custoAcimaDoClube({ ...oferta, codigos: [caro.ean!] }), true);
});

test("custo: a conferência sobrevive a recálculos com os mesmos códigos e preço", () => {
  const conferida = conferirCusto(ofertaComCusto(6.5));
  const recalculada = manterAjustesManuais(conferida, ofertaComCusto(6.5));
  assert.equal(custoAcimaDoClube(recalculada), false);
  const { ofertas } = alterarAgrupamentoOfertas([conferida], conferida, "grouped", [
    produto("SABAO PO MARCA 800G", "7890000001501", { cost: 6.5 }),
  ]);
  assert.equal(custoAcimaDoClube(ofertas[0]!), false);
});

test("custo: a conferência é gravada na lista mesmo quando o modal guarda uma cópia", () => {
  // O modal passa a guardar uma cópia depois de "Marcar como revisado" ou de
  // trocar códigos. Antes, a conferência procurava a cópia na lista e não
  // achava: o modal mostrava "conferido" mas a linha continuava "Custo > Clube".
  const lista = garantirIds([ofertaComCusto(1), ofertaComCusto(6.5)]);
  const outra = lista[0]!;
  const copiaDoModal = { ...lista[1]!, revisadoManualmente: true };
  assert.equal(lista.includes(copiaDoModal), false);
  const atualizada = conferirCustoPorId(lista, copiaDoModal);
  assert.equal(custoAcimaDoClube(atualizada[1]!), false);
  assert.equal(atualizada[0], outra); // as outras ficam como estavam
  // Gravada na lista, a conferência vai junto para o rascunho salvo.
  const salva = JSON.parse(JSON.stringify(atualizada)) as Oferta[];
  assert.equal(custoAcimaDoClube(salva[1]!), false);
  // Lista reordenada (recálculo/reagrupamento): a conferência segue o id.
  const reordenada = [lista[1]!, outra];
  const conferida = conferirCustoPorId(reordenada, copiaDoModal);
  assert.equal(custoAcimaDoClube(conferida[0]!), false);
  assert.equal(conferida[1], outra);
  // Oferta que saiu da lista: nada muda.
  assert.deepEqual(conferirCustoPorId([outra], copiaDoModal), [outra]);
});

test("custo: o botão confere pelo id da oferta do modal, não pela posição", async () => {
  const { readFile } = await import("node:fs/promises");
  const pagina = await readFile(
    new URL("../src/components/ofertas/DialogRevisaoOferta.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    pagina,
    /conferir=\{\(\) => ofertaDoModal && conferirCustoDaOferta\(ofertaDoModal\)\}/,
  );
  const hook = await readFile(
    new URL("../src/modules/ofertas/use-ofertas.ts", import.meta.url),
    "utf8",
  );
  assert.match(hook, /conferirCustoPorId\(atuais, atual\)/);
});

test("custo: o arquivo do Clube não leva custo", () => {
  const linha = ofertaParaExportar(ofertaComCusto(6.5));
  assert.ok(!JSON.stringify(linha).includes("6.5"));
  assert.deepEqual(Object.keys(linha).sort(), [
    "code",
    "codeType",
    "imageUrl",
    "limit",
    "name",
    "price",
    "promotionalPrice",
    "unidade",
  ]);
});
