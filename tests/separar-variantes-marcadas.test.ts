import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alterarAgrupamentoOfertas,
  custoAcimaDoClube,
  conferirCusto,
  MOTIVO_SEPARACAO_POR_VARIANTE,
  processarLinhasOfertas,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";
import { separarCodigosPorVariante } from "../src/modules/ofertas/codigos-oferta.ts";
import { aplicarEscolhaManual } from "../src/modules/ofertas/decisoes-manuais.ts";
import { expandirCodigosDoProduto, type Produto } from "../src/modules/catalogo/catalogo.ts";

// Recorte do catálogo real (Supabase, 11/12/2026): cada leite tem 2 EANs.
const produto = (
  ean: string,
  description: string,
  extras: string[] = [],
  stock = 100,
): Produto => ({
  id: ean,
  description,
  ean,
  additional_eans: extras,
  internal_code: null,
  promotion_code: ean,
  unit: "UN",
  unit_price: 4.09,
  cost: 3.95,
  category: "MATINAL",
  image_url: `https://img/${ean}`,
  stock_quantity: stock,
});

// Como carregarTodosProdutos: um registro por EAN (principal e adicionais).
const catalogo = [
  produto("7898681791644", "LEITE UHT DALIA 1L DESNATADO", ["732783053163"], 612),
  produto("7898681796663", "LEITE UHT DALIA 1L ESSENCIAL SEMIDESNATADO", [], 1),
  produto("7898681791620", "LEITE UHT DALIA 1L INTEGRAL C/TAMPA", ["732783036906"], 9899),
  produto("7898681791637", "LEITE UHT DALIA 1L SEMIDESNATADO", ["732783053156"], 643),
  produto("7898681791651", "LEITE UHT DALIA 1L SEMIDESNATADO ZERO LACTOSE", [], 573),
  produto("7894900027013", "REFRIG COCA COLA 2L"),
  produto("7894900700015", "REFRIG COCA COLA ZERO 2L"),
  produto("7891000000017", "BISCOITO ORQUIDEA 665G AGUA E SAL"),
  produto("7891000000024", "BISCOITO ORQUIDEA 665G MARIA"),
].flatMap(expandirCodigosDoProduto);

const MARCADOS = [
  "7898681791637",
  "732783053156",
  "7898681791620",
  "732783036906",
  "7898681791644",
  "732783053163",
];

/** Simula o modal: marca os códigos à mão, como no print do emanuel. */
function marcar(oferta: Oferta, codigos: string[]): Oferta {
  return {
    ...oferta,
    codigos,
    codigo: codigos.join(";"),
    ean: codigos[0]!,
    codigosEditados: true,
    decisoesPorCodigo: aplicarEscolhaManual(oferta.decisoesPorCodigo ?? {}, codigos),
    encontrado: codigos.map((c) => oferta.nomesPorCodigo?.[c]).join(" / "),
    motivoRevisao: null,
    nota: 1,
  };
}

function leiteMarcado(): Oferta[] {
  const [oferta] = processarLinhasOfertas(
    [
      {
        PRODUTO: "LEITE DALIA 1L",
        OFERTA: "4,09",
        CLUBE: "3,89",
        LIMITE: "LIMITE DE 12 UNDS POR CPF",
      },
    ],
    catalogo,
  );
  return [marcar(oferta!, MARCADOS)];
}

test("leite sem variante no nome não marca nenhum teor sozinho", () => {
  const [oferta] = processarLinhasOfertas(
    [{ PRODUTO: "LEITE DALIA 1L", OFERTA: "4,09" }],
    catalogo,
  );
  assert.deepEqual(oferta!.codigos, []);
  assert.ok(oferta!.motivoRevisao);
});

test("Separar produtos reparte o leite pelos teores marcados, com os 2 EANs juntos", () => {
  const ofertas = leiteMarcado();
  const { ofertas: resultado, erro } = alterarAgrupamentoOfertas(
    ofertas,
    ofertas[0]!,
    "split",
    catalogo,
  );
  assert.equal(erro, undefined);
  assert.deepEqual(
    resultado.map((o) => [o.nome, o.codigos]),
    [
      ["LEITE DALIA 1L semidesnatado", ["7898681791637", "732783053156"]],
      ["LEITE DALIA 1L integral", ["7898681791620", "732783036906"]],
      ["LEITE DALIA 1L desnatado", ["7898681791644", "732783053163"]],
    ],
  );
  for (const oferta of resultado) {
    assert.equal(oferta.limite, 12);
    assert.equal(oferta.precoClube, 3.89);
    assert.equal(oferta.nomeOriginal, "LEITE DALIA 1L");
    assert.equal(oferta.origemId, ofertas[0]!.origemId);
    assert.equal(oferta.agrupamentoDetectado, "split");
    assert.equal(oferta.motivoAgrupamento, MOTIVO_SEPARACAO_POR_VARIANTE);
    assert.equal(oferta.ean, oferta.codigos[0]);
    assert.equal(oferta.imagem, `https://img/${oferta.codigos[0]}`);
    assert.equal(oferta.decisoesPorCodigo?.[oferta.codigos[0]!]?.status, "incluido");
  }
  assert.equal(
    resultado[1]!.decisoesPorCodigo?.["7898681791637"]?.status,
    "descartado",
    "o teor de outra linha fica desmarcado",
  );
  // Só a primeira linha herda o id (o modal continua achando a oferta).
  assert.equal(resultado[0]!.id, ofertas[0]!.id);
  assert.equal(resultado[1]!.id, undefined);
});

test("Manter agrupado volta a uma linha com o nome original", () => {
  const ofertas = leiteMarcado();
  const { ofertas: separadas } = alterarAgrupamentoOfertas(ofertas, ofertas[0]!, "split", catalogo);
  const { ofertas: unidas } = alterarAgrupamentoOfertas(
    separadas,
    separadas[1]!,
    "grouped",
    catalogo,
  );
  assert.deepEqual(
    unidas.map((o) => o.nome),
    ["LEITE DALIA 1L"],
  );
});

test("aviso de custo acima do Clube continua em cada linha separada", () => {
  const ofertas = leiteMarcado();
  assert.equal(custoAcimaDoClube(ofertas[0]!), true);
  const { ofertas: separadas } = alterarAgrupamentoOfertas(ofertas, ofertas[0]!, "split", catalogo);
  assert.ok(separadas.every((o) => custoAcimaDoClube(o)));
  // Custo já conferido para todos os códigos vale para cada parte.
  const conferida = [conferirCusto(ofertas[0]!)];
  const { ofertas: conferidas } = alterarAgrupamentoOfertas(
    conferida,
    conferida[0]!,
    "split",
    catalogo,
  );
  assert.ok(conferidas.every((o) => !custoAcimaDoClube(o)));
});

test("um teor só (com os 2 EANs) não tem o que separar", () => {
  const ofertas = leiteMarcado().map((o) => marcar(o, ["7898681791637", "732783053156"]));
  const resultado = alterarAgrupamentoOfertas(ofertas, ofertas[0]!, "split", catalogo);
  assert.ok(resultado.erro);
  assert.equal(resultado.ofertas, ofertas);
});

test("linha extra marcada junto da padrão fica na mesma linha do teor (regra 15)", () => {
  const ofertas = leiteMarcado().map((o) =>
    marcar(o, ["7898681791637", "7898681796663", "7898681791620"]),
  );
  const { ofertas: resultado } = alterarAgrupamentoOfertas(ofertas, ofertas[0]!, "split", catalogo);
  assert.deepEqual(
    resultado.map((o) => [o.nome, o.codigos]),
    [
      ["LEITE DALIA 1L semidesnatado", ["7898681791637", "7898681796663"]],
      ["LEITE DALIA 1L integral", ["7898681791620"]],
    ],
  );
});

test("zero lactose vira uma linha própria do mesmo teor", () => {
  const grupos = separarCodigosPorVariante("LEITE DALIA 1L", ["a", "b"], {
    a: "LEITE UHT DALIA 1L SEMIDESNATADO",
    b: "LEITE UHT DALIA 1L SEMIDESNATADO ZERO LACTOSE",
  });
  assert.deepEqual(grupos, [
    { variantes: "semidesnatado", codigos: ["a"] },
    { variantes: "semidesnatado zero", codigos: ["b"] },
  ]);
});

test("refrigerante tradicional e zero marcados separam; o nome ganha a variante", () => {
  const grupos = separarCodigosPorVariante("COCA COLA 2L", ["1", "2"], {
    "1": "REFRIG COCA COLA 2L",
    "2": "REFRIG COCA COLA ZERO 2L",
  });
  assert.deepEqual(grupos, [
    { variantes: "tradicional", codigos: ["1"] },
    { variantes: "zero", codigos: ["2"] },
  ]);
});

test("sem teor num dos leites marcados a separação fica ambígua e não acontece", () => {
  assert.equal(
    separarCodigosPorVariante("LEITE DALIA 1L", ["a", "b"], {
      a: "LEITE UHT DALIA 1L",
      b: "LEITE UHT DALIA 1L INTEGRAL",
    }),
    null,
  );
});

test("teor citado no nome não é repartido de novo", () => {
  assert.equal(
    separarCodigosPorVariante("LEITE DALIA 1L SEMI", ["a", "b"], {
      a: "LEITE UHT DALIA 1L SEMIDESNATADO",
      b: "LEITE UHT DALIA 1L ESSENCIAL SEMIDESNATADO",
    }),
    null,
  );
});

test("sabores e marcas diferentes não contam como variante excludente", () => {
  assert.equal(
    separarCodigosPorVariante("BISCOITO ORQUIDEA 665G", ["a", "b"], {
      a: "BISCOITO ORQUIDEA 665G AGUA E SAL",
      b: "BISCOITO ORQUIDEA 665G MARIA",
    }),
    null,
  );
  // "integral" fora do leite (pão, farinha) não é teor.
  assert.equal(
    separarCodigosPorVariante("PAO PULLMAN 480G", ["a", "b"], {
      a: "PAO PULLMAN 480G INTEGRAL",
      b: "PAO PULLMAN 480G TRADICIONAL",
    }),
    null,
  );
});

test("linha X E Y continua em revisão manual e não separa sozinha", () => {
  const [oferta] = processarLinhasOfertas(
    [{ PRODUTO: "BISCOITO ORQUIDEA 665G AGUA E SAL E MARIA", OFERTA: "5,99" }],
    catalogo,
  );
  assert.deepEqual(oferta!.codigos, []);
  assert.ok(oferta!.motivoRevisao);
});

test("a variante entra antes do EXCETO, que continua no nome", () => {
  const [oferta] = processarLinhasOfertas(
    [{ PRODUTO: "COCA COLA 2L (EXCETO KS)", OFERTA: "9,99" }],
    catalogo,
  );
  const marcada = marcar(oferta!, ["7894900027013", "7894900700015"]);
  const { ofertas } = alterarAgrupamentoOfertas([marcada], marcada, "split", catalogo);
  assert.deepEqual(
    ofertas.map((o) => o.nome),
    ["COCA COLA 2L tradicional (EXCETO KS)", "COCA COLA 2L zero (EXCETO KS)"],
  );
});
