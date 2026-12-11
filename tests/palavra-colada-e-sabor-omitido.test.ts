/**
 * Duas tolerâncias globais do cruzamento oferta x catálogo (dez/2026):
 *
 * 1. Palavra colada no cadastro: "BATATA CONG NEWBRAZ 2KG" na oferta e
 *    "BATATA CONG RAPNEWBRAZ 2KG TRAD" no ERP.
 * 2. Carne base que o cadastro não escreve: "STEAK DE FRANGO NOBRE
 *    100G" na oferta e "EMPANADO STEAK NOBRE 100G" no ERP.
 *
 * Descrições reais do catálogo; códigos e estoque fictícios.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { selecionarCodigosOferta } from "../src/modules/ofertas/codigos-oferta.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, codigo: string, estoque = 10): Produto {
  return {
    id: codigo,
    description,
    ean: codigo,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    cost: null,
    category: null,
    image_url: "",
    stock_quantity: estoque,
  };
}

function codigos(oferta: string, catalogo: Produto[]): string[] {
  return selecionarCodigosOferta(oferta, catalogo, false).codigos;
}

const BATATAS = [
  produto("BATATA CONG RAPNEWBRAZ 2KG TRAD", "101", 487),
  produto("BATATA CONG NOBRE 2KG", "102", 0),
  produto("BATATA CONG MRFRIES 2KG", "103", 0),
  produto("BATATA CONG UAI 2KG BEM BRASIL", "104", 332),
  produto("BATATA CONG BEM BRASIL 400G TRADICIONAL", "105", 0),
];

const STEAKS = [
  produto("EMPANADO STEAK NOBRE 100G", "201", 0),
  produto("EMPANADO STEAK SEARA 100G FRANGO", "202", 80),
  produto("EMPANADO STEAK SEARA 100G FRANGO QJ", "203", 58),
  produto("EMPANADO STEAK LAR 100G FRANGO", "204", 162),
  produto("EMPANADO STEAK COPACOL 100G TILAPIA", "205", 0),
  produto("EMPANADO STEAK AURORA 120G RECH PRESUNTO QUEIJO", "206", 132),
  produto("BATATA PRINGLES 100G STEAK", "207", 0),
];

/** Itens de outro tipo para o catálogo passar de 300 e usar o índice. */
const OUTROS = Array.from({ length: 320 }, (_, i) =>
  produto(`DETERGENTE MARCA${i} 500ML NEUTRO`, String(9000 + i)),
);

for (const [rotulo, extra] of [
  ["catálogo pequeno", []],
  ["catálogo indexado", OUTROS],
] as const) {
  test(`${rotulo}: marca colada no cadastro (NEWBRAZ = RAPNEWBRAZ)`, () => {
    const catalogo = [...BATATAS, ...STEAKS, ...extra];
    assert.deepEqual(codigos("BATATA CONG NEWBRAZ 2KG", catalogo), ["101"]);
    const selecao = selecionarCodigosOferta("BATATA CONG NEWBRAZ 2KG", catalogo, false);
    assert.ok(
      selecao.decisoesPorCodigo?.["101"]?.motivos.some((m) => m.includes("NEWBRAZ = RAPNEWBRAZ")),
    );
    // O nome completo do ERP continua achando o item direto.
    assert.deepEqual(codigos("BATATA CONG RAPNEWBRAZ 2KG TRAD", catalogo), ["101"]);
  });

  test(`${rotulo}: STEAK DE FRANGO NOBRE acha o EMPANADO STEAK NOBRE sem FRANGO`, () => {
    const catalogo = [...BATATAS, ...STEAKS, ...extra];
    assert.deepEqual(codigos("STEAK DE FRANGO NOBRE 100G", catalogo), ["201"]);
    const selecao = selecionarCodigosOferta("STEAK DE FRANGO NOBRE 100G", catalogo, false);
    assert.ok(
      selecao.decisoesPorCodigo?.["201"]?.motivos.some((m) =>
        m.includes("carne da oferta sem equivalente no cadastro"),
      ),
    );
  });
}

test("STEAK DE FRANGO de marca que escreve FRANGO continua pelo caminho exato", () => {
  const catalogo = [...BATATAS, ...STEAKS];
  assert.deepEqual(codigos("STEAK DE FRANGO SEARA 100G", catalogo), ["202"]);
  assert.deepEqual(codigos("STEAK DE FRANGO LAR 100G", catalogo), ["204"]);
});

test("palavra colada: com duas palavras possíveis no cadastro, nada é trocado", () => {
  const catalogo = [
    produto("BATATA CONG RAPNEWBRAZ 2KG TRAD", "1"),
    produto("BATATA CONG SUPNEWBRAZ 2KG TRAD", "2"),
  ];
  assert.deepEqual(codigos("BATATA CONG NEWBRAZ 2KG", catalogo), []);
});

test("palavra colada: mais de 4 letras grudadas não conta como a mesma marca", () => {
  const catalogo = [produto("BATATA CONG SUPERNEWBRAZ 2KG", "1")];
  assert.deepEqual(codigos("BATATA CONG NEWBRAZ 2KG", catalogo), []);
});

test("palavra colada: palavra curta (menos de 5 letras) não é trocada", () => {
  const catalogo = [produto("BATATA CONG RAPUAI 2KG", "1")];
  assert.deepEqual(codigos("BATATA CONG UAI 2KG", catalogo), []);
});

test("palavra colada: a medida continua obrigatória", () => {
  const catalogo = [produto("BATATA CONG RAPNEWBRAZ 2KG TRAD", "1")];
  assert.deepEqual(codigos("BATATA CONG NEWBRAZ 1KG", catalogo), []);
});

test("sabor omitido: família com outros sabores nomeados fica em revisão", () => {
  const catalogo = [
    produto("PIZZA MARCAX 460G", "1"),
    produto("PIZZA MARCAX 460G CALABRESA", "2"),
    produto("PIZZA MARCAX 460G MUSSARELA", "3"),
  ];
  const selecao = selecionarCodigosOferta("PIZZA MARCAX 460G FRANGO", catalogo, false);
  assert.deepEqual(selecao.codigos, []);
  assert.ok(selecao.motivo);
});

test("sabor omitido: palavra a mais no cadastro que não é preparo não entra", () => {
  const catalogo = [produto("QUEIJO MARCAX 500G PRATO", "1")];
  assert.deepEqual(codigos("QUEIJO MARCAX 500G MUSSARELA", catalogo), []);
});

test("sabor omitido: aroma e sabor continuam exigidos fora do Kg (item 16)", () => {
  const catalogo = [produto("SABONETE MARCA 90G", "1"), produto("EMPANADO STEAK NOBRE 100G", "2")];
  assert.deepEqual(codigos("SABONETE MARCA LAVANDA 90G", catalogo), []);
  assert.deepEqual(codigos("STEAK DE MUSSARELA NOBRE 100G", catalogo), []);
});

test("sabor omitido: sem marca (só tipo) não vale", () => {
  const catalogo = [produto("EMPANADO STEAK 100G", "1")];
  assert.deepEqual(codigos("STEAK FRANGO 100G", catalogo), []);
});

test("sabor omitido: outra medida não entra", () => {
  const catalogo = [produto("EMPANADO STEAK NOBRE 100G", "1")];
  assert.deepEqual(codigos("STEAK DE FRANGO NOBRE 1KG", catalogo), []);
});

test('linhas "X E Y" continuam em revisão manual, sem as tolerâncias novas', () => {
  const catalogo = [
    produto("BATATA CONG RAPNEWBRAZ 2KG TRAD", "1"),
    produto("BATATA CONG RAPNEWBRAZ 2KG PALITO", "2"),
  ];
  assert.deepEqual(codigos("BATATA CONG NEWBRAZ 2KG TRAD E PALITO", catalogo), []);
  const steaks = [produto("EMPANADO STEAK NOBRE 100G", "1")];
  assert.deepEqual(codigos("STEAK DE FRANGO E CARNE NOBRE 100G", steaks), []);
});
