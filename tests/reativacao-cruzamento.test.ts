/**
 * Aba Reativação: cruzamento do item da sexta/sábado com as campanhas do
 * Clube, conferência do preço Clube e status de cada linha.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { cruzarItemComCampanhas } from "../src/modules/reactivation/cruzar-campanhas.ts";
import {
  normalizarDescricaoProduto,
  qualificadoresComSem,
} from "../src/modules/reactivation/assinatura-produto.ts";
import { resolverPrecoReativacao } from "../src/modules/reactivation/resolver-preco.ts";
import {
  DECISOES_VAZIAS,
  conferirCustoDaLinha,
  contarPendentes,
  contarStatus,
  desfazerEscolha,
  escolherRegistro,
  marcarTratado,
  montarLinhaReativacao,
  montarReativacao,
} from "../src/modules/reactivation/montar-reativacao.ts";
import { itemSexta, registro } from "./reativacao-apoio.ts";

function achado(nome: string, registros: Parameters<typeof cruzarItemComCampanhas>[1]) {
  const resultado = cruzarItemComCampanhas(nome, registros);
  assert.equal(resultado.tipo, "encontrado", JSON.stringify(resultado));
  return resultado as Extract<typeof resultado, { tipo: "encontrado" }>;
}

test("assinatura: acentos, caixa, 1L = 1000ML, 1,150G = 1150g e EXCETO fora", () => {
  const a = normalizarDescricaoProduto("ÁGUA VALLE DO CAÍ 1L COM GÁS");
  const b = normalizarDescricaoProduto("agua valle do cai 1000ml com gas");
  assert.deepEqual([...a.palavras].sort(), [...b.palavras].sort());
  assert.deepEqual([...a.tamanhos], [...b.tamanhos]);
  assert.deepEqual([...a.variantes], [...b.variantes]);
  assert.deepEqual(
    [...normalizarDescricaoProduto("BEBIDA LACTEA BIOLAT 1,150G").tamanhos],
    ["1150g"],
  );
  const exceto = normalizarDescricaoProduto("CERVEJA HEINEKEN 330ML ( EXCETO ULTIMATE )");
  assert.equal(exceto.palavras.has("ultimate"), false);
});

test("qualificadores com/sem: COM SAL e SEM SAL são produtos diferentes", () => {
  assert.deepEqual([...qualificadoresComSem("MARGARINA 500G COM SAL")], ["com_sal"]);
  assert.deepEqual([...qualificadoresComSem("MANTEIGA 200G COM E SEM SAL")].sort(), [
    "com_sal",
    "sem_sal",
  ]);
  // Gás, álcool e açúcar já são variantes do catálogo (ZERO AÇÚCAR = SEM AÇÚCAR).
  assert.deepEqual([...qualificadoresComSem("ÁGUA 500ML SEM GÁS")], []);
  const registros = [registro("MARGARINA DUALIS 500G COM SAL", 3.99, 3.49)];
  assert.equal(cruzarItemComCampanhas("MARGARINA DUALIS 500G SEM SAL", registros).tipo, "nenhum");
});

test("correspondência exata ignora a coluna EAN e acha o preço Clube da campanha", () => {
  const campanha = registro("CERVEJA HEINEKEN 473ML ", 5.79, 5.19);
  const resultado = achado("CERVEJA HEINEKEN 473ML", [campanha]);
  assert.equal(resultado.correspondencia, "exata");
  assert.equal(resultado.registro, campanha);
});

test("correspondência normalizada: campanha mais genérica cobre o item", () => {
  const campanha = registro("SALSICHA NOBRE 3KG", 20.99, 19.99);
  const resultado = achado("SALSICHA 3KG NOBRE RESFRIADA ESPECIAL", [campanha]);
  assert.equal(resultado.correspondencia, "normalizada");
});

test("tamanhos diferentes nunca são o mesmo produto: 330ML x 473ML", () => {
  const registros = [
    registro("CERVEJA HEINEKEN 330ML", 5.79, 5.49),
    registro("CERVEJA HEINEKEN 473ML", 5.79, 5.19),
  ];
  assert.equal(achado("CERVEJA HEINEKEN 473ML", registros).registro, registros[1]);
  const semTamanho = cruzarItemComCampanhas("CERVEJA HEINEKEN", registros);
  assert.equal(semTamanho.tipo, "ambiguo");
  const outro = cruzarItemComCampanhas("CERVEJA HEINEKEN 600ML", registros);
  assert.equal(outro.tipo, "nenhum");
  assert.equal(
    outro.tipo === "nenhum" && outro.quaseCandidatos[0]?.motivo,
    "Mesmo produto em outro tamanho",
  );
});

test("oferta sem marca que cabe em duas marcas vai para revisão (regra 14)", () => {
  const registros = [
    registro("CERVEJA PILSEN HEINEKEN 473ML", 5.79, 5.19),
    registro("CERVEJA PILSEN SCHIN 473ML", 3.29, 3.09),
  ];
  const resultado = cruzarItemComCampanhas("CERVEJA PILSEN 473ML", registros);
  assert.equal(resultado.tipo, "ambiguo");
  assert.equal(resultado.tipo === "ambiguo" && resultado.candidatos.length, 2);
});

test("campanha mais específica nunca é escolhida sozinha", () => {
  const registros = [registro("CREME DE LEITE AMANHECER 200G LEVISSIMO", 2.99, 2.59)];
  assert.equal(cruzarItemComCampanhas("CREME DE LEITE AMANHECER 200G", registros).tipo, "ambiguo");
});

test("variantes: campanha TRAD E ZERO cobre a sexta ZERO; campanha TRAD não cobre TRAD E ZERO", () => {
  const ambas = registro("REFRIGERANTE PEPSI 2L TRAD E ZERO", 8.99, 7.99);
  assert.equal(achado("REFRIGERANTE PEPSI 2L zero", [ambas]).registro, ambas);
  assert.equal(achado("REFRIGERANTE PEPSI 2L TRAD E ZERO", [ambas]).correspondencia, "exata");
  const soTrad = registro("REFRIGERANTE PEPSI 2L TRAD", 8.99, 7.99);
  assert.equal(
    cruzarItemComCampanhas("REFRIGERANTE PEPSI 2L TRAD E ZERO", [soTrad]).tipo,
    "ambiguo",
  );
  const zero = cruzarItemComCampanhas("REFRIGERANTE PEPSI 2L ZERO", [soTrad]);
  assert.equal(zero.tipo, "nenhum");
  assert.equal(
    zero.tipo === "nenhum" && zero.quaseCandidatos[0]?.motivo,
    "Mesmo produto em outra variante",
  );
});

test("sem variante na sexta = versão padrão: campanha TRAD cobre, campanha só INTEGRAL pede revisão", () => {
  assert.equal(
    achado("REFRIGERANTE COCA COLA 2L", [registro("REFRIGERANTE COCA COLA 2L TRAD", 9.79, 9.49)])
      .correspondencia,
    "normalizada",
  );
  assert.equal(
    cruzarItemComCampanhas("LEITE DALIA 1L", [registro("LEITE DALIA 1L INTEGRAL", 4.29, 3.99)])
      .tipo,
    "ambiguo",
  );
});

test("mesmo produto em dois arquivos: mesmo preço = um achado; preços diferentes = revisão", () => {
  const frios = registro("SALSICHA NOBRE 3KG", 20.99, 19.99, { nomeArquivo: "CLUBE FRIOS.xlsx" });
  const loja = registro("SALSICHA NOBRE 3KG", 20.99, 19.99, { nomeArquivo: "CLUBE LOJA.xlsx" });
  const resultado = achado("SALSICHA NOBRE 3KG", [frios, loja]);
  assert.equal(resultado.registro, frios);
  assert.deepEqual(resultado.repetidos, [loja]);
  const lojaMaisBarata = registro("SALSICHA NOBRE 3KG", 20.99, 18.99, {
    nomeArquivo: "CLUBE LOJA.xlsx",
  });
  const conflito = cruzarItemComCampanhas("SALSICHA NOBRE 3KG", [frios, lojaMaisBarata]);
  assert.equal(conflito.tipo, "ambiguo");
  assert.match(conflito.tipo === "ambiguo" ? conflito.motivos[0]! : "", /Preços diferentes/);
});

test("exata vence normalizada", () => {
  const generica = registro("SALSICHA NOBRE", 20.99, 18.99);
  const exata = registro("SALSICHA NOBRE 3KG", 20.99, 19.99);
  // "SALSICHA NOBRE" sem tamanho não é confiável; a exata decide sozinha.
  assert.equal(achado("SALSICHA NOBRE 3KG", [generica, exata]).registro, exata);
});

test("uma palavra em comum não basta para uma descrição conter a outra", () => {
  assert.equal(
    cruzarItemComCampanhas("CERVEJA 473ML", [registro("CERVEJA HEINEKEN 473ML", 5.79, 5.19)]).tipo,
    "nenhum",
  );
});

test("preço: validado como número finito, positivo, menor que o normal e acima de 30% dele", () => {
  const valido = resolverPrecoReativacao(registro("X 1KG", 10, 9), 8);
  assert.deepEqual(valido, { valido: true, precoNormal: 10, precoClube: 9, avisos: [] });
  const casos: [number | null, number | null, string][] = [
    [10, null, "sem_preco_clube"],
    [10, 0, "sem_preco_clube"],
    [10, -1, "sem_preco_clube"],
    [10, Number.NaN, "sem_preco_clube"],
    [10, Number.POSITIVE_INFINITY, "sem_preco_clube"],
    [null, 9, "sem_preco_normal"],
    [10, 10, "clube_nao_menor_que_normal"],
    [10, 12, "clube_nao_menor_que_normal"],
    [10, 2.5, "clube_abaixo_do_minimo"],
  ];
  for (const [normal, clube, problema] of casos) {
    const resultado = resolverPrecoReativacao(registro("X 1KG", normal, clube), 8);
    assert.equal(resultado.valido, false, `${normal}/${clube}`);
    assert.ok(
      !resultado.valido && resultado.problemas.includes(problema as never),
      `${normal}/${clube}`,
    );
  }
  const fracao = resolverPrecoReativacao(registro("ALHO A GRANEL A CADA 100G", 4, 3), null);
  assert.ok(!fracao.valido && fracao.problemas.includes("preco_por_fracao"));
});

test("preço Clube da campanha abaixo do preço da sexta só gera aviso", () => {
  const resultado = resolverPrecoReativacao(registro("X 1KG", 10, 7), 8);
  assert.ok(resultado.valido);
  assert.equal(resultado.valido && resultado.avisos.length, 1);
});

test("status: pronto, preço inválido, sem código, ambíguo e só sexta", () => {
  const registros = [
    registro("CERVEJA HEINEKEN 473ML", 5.79, 5.19),
    registro("ÓLEO DE SOJA COAMO 900ML", 7.49, null),
    registro("ARROZ TOP 5KG BRANCO", 16.99, 15.99),
    registro("CERVEJA HEINEKEN 330ML", 5.79, 5.49),
  ];
  const itens = [
    itemSexta("CERVEJA HEINEKEN 473ML", { precoClube: 4.99 }),
    itemSexta("ÓLEO DE SOJA COAMO 900ML"),
    itemSexta("ARROZ TOP 5KG BRANCO", { codigos: [], codigo: "", ean: "" }),
    itemSexta("CERVEJA HEINEKEN"),
    itemSexta("BANDEJA DE OVOS COM 20 UNDS"),
  ];
  const linhas = montarReativacao(itens, registros, DECISOES_VAZIAS);
  assert.deepEqual(
    linhas.map((linha) => linha.status),
    ["pronto", "preco_invalido", "sem_codigo", "ambiguo", "so_sexta"],
  );
  assert.equal(linhas[0]!.preco?.valido && linhas[0]!.preco.precoClube, 5.19);
  assert.deepEqual(contarStatus(linhas), {
    pronto: 1,
    ambiguo: 1,
    preco_invalido: 1,
    sem_codigo: 1,
    so_sexta: 1,
  });
  assert.equal(contarPendentes(linhas), 4);
  // Nenhuma linha some e nenhum preço é inventado para o "Só sexta".
  assert.equal(linhas.length, itens.length);
  assert.equal(linhas[4]!.preco, null);
});

test("escolha manual resolve o ambíguo, e desfazer volta ao automático", () => {
  const registros = [
    registro("CERVEJA HEINEKEN 330ML", 5.79, 5.49),
    registro("CERVEJA HEINEKEN 473ML", 5.79, 5.19),
  ];
  const item = itemSexta("CERVEJA HEINEKEN");
  const decisoes = escolherRegistro(DECISOES_VAZIAS, item.id, registros[1]!.id);
  const escolhida = montarLinhaReativacao(item, registros, decisoes);
  assert.equal(escolhida.status, "pronto");
  assert.equal(escolhida.correspondencia, "manual");
  assert.equal(escolhida.registro, registros[1]);
  assert.equal(
    montarLinhaReativacao(item, registros, desfazerEscolha(decisoes, item.id)).status,
    "ambiguo",
  );
  // Arquivo removido do lote: a escolha deixa de valer.
  assert.equal(montarLinhaReativacao(item, [registros[0]!], decisoes).status, "ambiguo");
});

test("escolha manual também passa pela conferência de preço", () => {
  const ruim = registro("CERVEJA HEINEKEN 473ML", 5.79, null);
  const item = itemSexta("CERVEJA HEINEKEN");
  const linha = montarLinhaReativacao(
    item,
    [ruim],
    escolherRegistro(DECISOES_VAZIAS, item.id, ruim.id),
  );
  assert.equal(linha.status, "preco_invalido");
});

test("Só sexta tratado sai das pendências, mas continua Só sexta", () => {
  const item = itemSexta("NATA TIROL 300G");
  const decisoes = marcarTratado(DECISOES_VAZIAS, item.id, true);
  const linha = montarLinhaReativacao(item, [], decisoes);
  assert.equal(linha.status, "so_sexta");
  assert.equal(linha.tratado, true);
  assert.equal(contarPendentes([linha]), 0);
  assert.equal(
    montarLinhaReativacao(item, [], marcarTratado(decisoes, item.id, false)).tratado,
    false,
  );
});

test("custo acima do preço Clube da campanha pede conferência, ligada a códigos e preço", () => {
  const campanha = registro("ARROZ TOP 5KG BRANCO", 16.99, 15.99);
  const item = itemSexta("ARROZ TOP 5KG BRANCO", {
    custoPorCodigo: {},
    custoConferido: "conferido na aba Ofertas para outro preço",
  });
  item.custoPorCodigo = { [item.codigos[0]!]: 16.5 };
  const linha = montarLinhaReativacao(item, [campanha], DECISOES_VAZIAS);
  assert.equal(linha.status, "pronto");
  assert.equal(linha.custoAcima, true);
  const conferida = conferirCustoDaLinha(DECISOES_VAZIAS, linha);
  assert.equal(montarLinhaReativacao(item, [campanha], conferida).custoAcima, false);
  // Preço da campanha mudou: o aviso volta.
  const outroPreco = { ...campanha, precoClube: 15.49 };
  assert.equal(montarLinhaReativacao(item, [outroPreco], conferida).custoAcima, true);
});
