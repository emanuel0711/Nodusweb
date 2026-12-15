/**
 * Fase 1 da leitura de planilhas sem IA: cabeçalhos VENDA / CLUB, De/Por que
 * ignora código e limite, texto com preços na mesma célula e o aviso de
 * preço ilegível. Os formatos reproduzem os casos de HORTIMIX 14-12 e
 * "CAFÉ IGUAÇU 500G PROMOÇÃO 21,99 CLUBE 19,99".
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  camposLidosPeloLeitorAtual,
  contarPrecosIlegiveis,
  processarLinhasOfertas,
} from "../src/modules/ofertas/processar-ofertas.ts";
import {
  aplicarMapeamento,
  contarTextosSemPreco,
  erroDoMapeamento,
  lerPerfisLayout,
  lerPrecosRotulados,
  notaDoCabecalho,
  salvarPerfilLayout,
} from "../src/modules/planilhas/ingestao/index.ts";
import { catalogoDaFixture, lerComoATela, xlsx } from "./ingestao-apoio.ts";

const PRODUTOS = [
  ["BANANA CATURRA KG", 3.49, 2.99],
  ["MAÇÃ GALA KG", 5.99, 5.49],
  ["UVA THOMPSON 500G", 9.99, 8.99],
] as const;

test("cabeçalhos VENDA, Preço de venda, CLUB e Preço Club são reconhecidos", () => {
  assert.equal(notaDoCabecalho("VENDA", "precoNormal"), 1);
  assert.equal(notaDoCabecalho("Preço de venda", "precoNormal"), 1);
  assert.equal(notaDoCabecalho("PRECO VENDA", "precoNormal"), 1);
  assert.equal(notaDoCabecalho("CLUB", "precoClube"), 1);
  assert.equal(notaDoCabecalho("Preço Club", "precoClube"), 1);
  // "club" não vira "clube" de outro campo, nem "venda" vira Clube.
  assert.equal(notaDoCabecalho("VENDA", "precoClube"), 0);
  assert.equal(notaDoCabecalho("CLUB", "precoNormal"), 0);
});

test("PRODUTO | VENDA | CLUB: preços vêm do cabeçalho, sem depender do De/Por", async () => {
  const { deteccao, linhas } = await lerComoATela(
    xlsx([["PRODUTO", "VENDA", "CLUB"], ...PRODUTOS.map((p) => [...p])]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(linhas?.[0], { PRODUTO: "BANANA CATURRA KG", OFERTA: 3.49, CLUBE: 2.99 });
});

test("HORTIMIX: coluna de código curto antes da descrição não trava os preços", async () => {
  const { deteccao, linhas } = await lerComoATela(
    xlsx([["COD", "DESCRIÇÃO", "VENDA", "CLUB"], ...PRODUTOS.map((p, i) => [10030 + i * 7, ...p])]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(linhas?.[2], { PRODUTO: "UVA THOMPSON 500G", OFERTA: 9.99, CLUBE: 8.99 });
});

test("De/Por sem nome de coluna: código curto e só inteiros saem da conta", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([["COD", "Item", "A", "B"], ...PRODUTOS.map((p, i) => [10030 + i, ...p])]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(deteccao.tipo === "automatico" && deteccao.mapeamento.colunas, {
    nome: 1,
    precoNormal: 2,
    precoClube: 3,
  });
});

test("De/Por sem nome de coluna: limite só com número sai da conta", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([["Item", "A", "B", "LIMITE"], ...PRODUTOS.map((p) => [...p, 5])]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(deteccao.tipo === "automatico" && deteccao.mapeamento.colunas, {
    nome: 0,
    precoNormal: 1,
    precoClube: 2,
    limite: 3,
  });
});

test("De/Por sem nome de coluna: linhas com Clube igual ao normal não decidem", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([
      ["Item", "A", "B"],
      ["BANANA CATURRA KG", 3.49, 3.49],
      ["MAÇÃ GALA KG", 5.99, 5.99],
      ["UVA THOMPSON 500G", 9.99, 8.99],
    ]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(deteccao.tipo === "automatico" && deteccao.mapeamento.colunas, {
    nome: 0,
    precoNormal: 1,
    precoClube: 2,
  });
});

test("De/Por continua pedindo ajuda quando a ordem dos preços não é clara", async () => {
  const empate = await lerComoATela(
    xlsx([
      ["Item", "A", "B"],
      ["BANANA CATURRA KG", 3.49, 3.49],
      ["MAÇÃ GALA KG", 5.99, 5.99],
    ]),
  );
  assert.equal(empate.deteccao.tipo, "ambiguo");
  const cruzado = await lerComoATela(
    xlsx([
      ["Item", "A", "B"],
      ["BANANA CATURRA KG", 3.49, 2.99],
      ["MAÇÃ GALA KG", 5.49, 5.99],
    ]),
  );
  assert.equal(cruzado.deteccao.tipo, "ambiguo");
});

test("título acima e coluna de nome sem nome conhecido continuam indo para o diálogo", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([["HORTIMIX 14/12"], ["HORTIFRUTI", "VENDA", "CLUB"], ...PRODUTOS.map((p) => [...p])]),
  );
  assert.equal(deteccao.tipo, "ambiguo");
  assert.deepEqual(deteccao.tipo === "ambiguo" && deteccao.sugestao, {
    indiceCabecalho: 1,
    colunas: { nome: 0, precoNormal: 1, precoClube: 2 },
  });
});

test("leitor estrito de texto com preços: o que entende", () => {
  const casos: [string, ReturnType<typeof lerPrecosRotulados>][] = [
    [
      "CAFÉ IGUAÇU 500G PROMOÇÃO 21,99 CLUBE 19,99",
      { nome: "CAFÉ IGUAÇU 500G", precoNormal: 21.99, precoClube: 19.99 },
    ],
    ["ARROZ 5KG DE 27,90 POR 25,90", { nome: "ARROZ 5KG", precoNormal: 27.9, precoClube: 25.9 }],
    ["LEITE 1L - CLUBE: R$ 4,99", { nome: "LEITE 1L", precoNormal: null, precoClube: 4.99 }],
    [
      "PICANHA KG VENDA 69,90 KG CLUB 59,90 KG",
      { nome: "PICANHA KG", precoNormal: 69.9, precoClube: 59.9 },
    ],
    ["OLEO 1,5L CLUBE 7,99", { nome: "OLEO 1,5L", precoNormal: null, precoClube: 7.99 }],
    ["CERVEJA C/6 CLUBE 19,99", { nome: "CERVEJA C/6", precoNormal: null, precoClube: 19.99 }],
    ["PROMOÇÃO 21,99 CLUBE 19,99", { nome: "", precoNormal: 21.99, precoClube: 19.99 }],
    ["DE 9,99 PROMOÇÃO 8,49", { nome: "", precoNormal: 9.99, precoClube: 8.49 }],
  ];
  for (const [texto, esperado] of casos)
    assert.deepEqual(lerPrecosRotulados(texto), esperado, texto);
});

test("leitor estrito de texto com preços: nunca adivinha", () => {
  for (const texto of [
    "COCA 2L 2 POR 10,00", // leve mais por menos
    "CERVEJA LEVE 3 PAGUE 2 CLUBE 9,99",
    "SABAO 3 X 9,99",
    "ALHO A CADA 100G CLUBE 4,99", // preço por fração: regra própria
    "ARROZ 21,99 19,99", // sem rótulo
    "CAFE PROMOÇÃO 21,99 19,99", // um valor sem rótulo
    "CAFE 500G CLUBE 19,99 LIMITE 3 UN", // texto depois do preço
    "LEITE 1,50 KG CLUBE 9,99", // valor sem rótulo no nome
    "CAFE CLUBE 19,99 CLUBE 18,99", // rótulo repetido
    "VENDA 21,99", // sem preço Clube
    "CAFE DE 21,99", // "de" sozinho não é Clube
    "VENDA 21,99 PROMOÇÃO 20,99 CLUBE 19,99", // três preços
    "CAFE 500G CLUBE 19,9", // centavos incompletos
    "CAFE 500G",
    "",
  ])
    assert.equal(lerPrecosRotulados(texto), null, texto);
  assert.equal(lerPrecosRotulados(19.99), null);
  assert.equal(lerPrecosRotulados(null), null);
});

test("texto com preços numa coluna só: vai para o diálogo já sugerido, e o diálogo aceita", async () => {
  const { leitura, deteccao, linhas } = await lerComoATela(
    xlsx([
      ["PRODUTO"],
      ["CAFÉ IGUAÇU 500G PROMOÇÃO 21,99 CLUBE 19,99"],
      ["ARROZ TIO JOAO 5KG PROMOÇÃO 27,90 CLUBE 25,90"],
      ["FEIJAO CAMIL 1KG PROMOÇÃO 8,49 CLUBE 7,99"],
    ]),
  );
  // Antes: só "nome" sugerido e o diálogo não deixava continuar.
  assert.equal(deteccao.tipo, "ambiguo");
  assert.equal(linhas, null);
  const sugestao = deteccao.tipo === "ambiguo" ? deteccao.sugestao : null;
  assert.deepEqual(sugestao, { indiceCabecalho: 0, colunas: { textoComPrecos: 0 } });
  assert.equal(erroDoMapeamento(leitura, sugestao!), null);
  assert.deepEqual(aplicarMapeamento(leitura, sugestao!), [
    { PRODUTO: "CAFÉ IGUAÇU 500G", OFERTA: 21.99, CLUBE: 19.99 },
    { PRODUTO: "ARROZ TIO JOAO 5KG", OFERTA: 27.9, CLUBE: 25.9 },
    { PRODUTO: "FEIJAO CAMIL 1KG", OFERTA: 8.49, CLUBE: 7.99 },
  ]);
  assert.equal(contarTextosSemPreco(leitura, sugestao!), 0);
});

test("texto com preços: célula fora do formato entra só com o nome e é contada", async () => {
  const { leitura } = await lerComoATela(
    xlsx([
      ["PRODUTO", "LIMITE"],
      ["CAFÉ IGUAÇU 500G PROMOÇÃO 21,99 CLUBE 19,99", "LIMITE DE 05 UNDS POR CPF"],
      ["COCA COLA 2L 2 POR 15,00", ""],
    ]),
  );
  const mapeamento = { indiceCabecalho: 0, colunas: { textoComPrecos: 0, limite: 1 } };
  assert.deepEqual(aplicarMapeamento(leitura, mapeamento), [
    {
      PRODUTO: "CAFÉ IGUAÇU 500G",
      OFERTA: 21.99,
      CLUBE: 19.99,
      LIMITE: "LIMITE DE 05 UNDS POR CPF",
    },
    // O texto inteiro fica como nome: a regra de "2 POR" segue com a revisão manual.
    { PRODUTO: "COCA COLA 2L 2 POR 15,00", LIMITE: "" },
  ]);
  assert.equal(contarTextosSemPreco(leitura, mapeamento), 1);
});

test("texto com preços: coluna mapeada à parte vence o que veio do texto", async () => {
  const { leitura } = await lerComoATela(
    xlsx([
      ["Descrição", "Preços", "Clube"],
      ["CAFÉ IGUAÇU 500G", "PROMOÇÃO 21,99 CLUBE 19,99", 18.99],
    ]),
  );
  const mapeamento = { indiceCabecalho: 0, colunas: { nome: 0, textoComPrecos: 1, precoClube: 2 } };
  assert.deepEqual(aplicarMapeamento(leitura, mapeamento), [
    { PRODUTO: "CAFÉ IGUAÇU 500G", OFERTA: 21.99, CLUBE: 18.99 },
  ]);
});

test("texto só com preços exige a coluna do nome", async () => {
  const { leitura } = await lerComoATela(
    xlsx([
      ["Descrição", "Preços"],
      ["CAFÉ IGUAÇU 500G", "PROMOÇÃO 21,99 CLUBE 19,99"],
      ["ARROZ TIO JOAO 5KG", "PROMOÇÃO 27,90 CLUBE 25,90"],
    ]),
  );
  assert.equal(
    erroDoMapeamento(leitura, { indiceCabecalho: 0, colunas: { textoComPrecos: 1 } }),
    "O texto com preços não traz o nome do produto: escolha a coluna do nome.",
  );
  assert.equal(
    erroDoMapeamento(leitura, { indiceCabecalho: 0, colunas: { nome: 0, textoComPrecos: 1 } }),
    null,
  );
  // Sem texto com preços, nome e Clube continuam obrigatórios.
  assert.equal(
    erroDoMapeamento(leitura, { indiceCabecalho: 0, colunas: { nome: 0 } }),
    "Escolha a coluna com o preço Clube.",
  );
});

test("preço ilegível sob cabeçalho conhecido não passa mais em silêncio", async () => {
  const { leitura, deteccao } = await lerComoATela(
    xlsx([
      ["PRODUTO", "PREÇO"],
      ["CAFÉ IGUAÇU 500G", "PROMOÇÃO 21,99 CLUBE 19,99"],
      ["ARROZ TIO JOAO 5KG", "PROMOÇÃO 27,90 CLUBE 25,90"],
      ["FEIJAO CAMIL 1KG", "8,49 / 7,99"],
    ]),
  );
  // Antes: "padrao" com todos os preços vazios.
  assert.equal(deteccao.tipo, "ambiguo");
  assert.deepEqual(deteccao.tipo === "ambiguo" && deteccao.sugestao.colunas, {
    nome: 0,
    textoComPrecos: 1,
  });
  assert.equal(contarPrecosIlegiveis(leitura.linhas), 3);
  assert.deepEqual(camposLidosPeloLeitorAtual(leitura.linhas[0]!), {
    nome: true,
    preco: true,
    precoClube: false,
    precoComDigito: true,
    precoIlegivel: true,
  });
});

test("preço ilegível em poucas linhas segue o caminho padrão e só é contado", async () => {
  const { leitura, deteccao, linhas } = await lerComoATela(
    xlsx([
      ["PRODUTO", "Preço", "Preço Clube"],
      ["CAFÉ IGUAÇU 500G", 21.99, 19.99],
      ["ARROZ TIO JOAO 5KG", 27.9, 25.9],
      ["FEIJAO CAMIL 1KG", 8.49, "7,99 / 7,49"],
    ]),
  );
  assert.equal(deteccao.tipo, "padrao");
  assert.equal(linhas, leitura.linhas);
  assert.equal(contarPrecosIlegiveis(leitura.linhas), 1);
});

test("texto com preços cruza com o catálogo como uma linha comum", async () => {
  const { leitura } = await lerComoATela(
    xlsx([["PRODUTO"], ["ARROZ TIO JOAO 5KG PROMOÇÃO 27,90 CLUBE 25,90"]]),
  );
  const linhas = aplicarMapeamento(leitura, { indiceCabecalho: 0, colunas: { textoComPrecos: 0 } });
  const doTexto = processarLinhasOfertas(linhas, await catalogoDaFixture());
  const comum = processarLinhasOfertas(
    [{ PRODUTO: "ARROZ TIO JOAO 5KG", OFERTA: 27.9, CLUBE: 25.9 }],
    await catalogoDaFixture(),
  );
  const semId = (ofertas: typeof doTexto) => ofertas.map(({ id: _id, ...resto }) => resto);
  assert.deepEqual(semId(doTexto), semId(comum));
  assert.equal(doTexto[0]?.precoClube, 25.9);
});

test("layout lembrado guarda a coluna de texto com preços", () => {
  const dados = new Map<string, string>();
  const escopo = {
    local: {
      getItem: (chave: string) => dados.get(chave) ?? null,
      setItem: (chave: string, valor: string) => void dados.set(chave, valor),
    },
  } as unknown as Parameters<typeof lerPerfisLayout>[0];
  salvarPerfilLayout(escopo, "1-abcdef12", { textoComPrecos: 0, limite: 1 }, "2026-12-15");
  assert.deepEqual(lerPerfisLayout(escopo)[0]?.colunas, { textoComPrecos: 0, limite: 1 });
});
