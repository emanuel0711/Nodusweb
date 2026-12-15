/**
 * Passo A da leitura de planilhas sem IA: abreviações e mais nomes de preço,
 * colunas calculadas (economia, desconto) fora da escolha de preço, títulos de
 * seção ignorados e a conferência de cada linha ("Verificar leitura").
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cabecalhoExpandido,
  ehCabecalhoDeSecao,
  lerPrecosRotulados,
  notaDoCabecalho,
  separarCabecalhosDeSecao,
} from "../src/modules/planilhas/ingestao/index.ts";
import {
  motivosLeitura,
  resumoTemAviso,
  textoResumoLeitura,
  type ItemLeitura,
} from "../src/modules/ofertas/verificar-leitura.ts";
import { motivosPendencia, opcoesFiltro } from "../src/modules/ofertas/pendencias.ts";
import type { Oferta } from "../src/modules/ofertas/processar-ofertas.ts";
import { lerComoATela, xlsx } from "./ingestao-apoio.ts";

const PRODUTOS = [
  ["BANANA CATURRA KG", 3.49, 2.99],
  ["MAÇÃ GALA KG", 5.99, 5.49],
  ["UVA THOMPSON 500G", 9.99, 8.99],
  ["ARROZ TIO JOÃO 5KG", 27.9, 25.9],
] as const;

test("abreviações: VLR, P., PR., DESC/DESCR e R$ saem antes de comparar", () => {
  assert.equal(cabecalhoExpandido("VLR CLUBE"), "valor clube");
  assert.equal(cabecalhoExpandido("P. VENDA"), "preco venda");
  assert.equal(cabecalhoExpandido("PR. CLUBE (R$)"), "preco clube");
  assert.equal(cabecalhoExpandido("DESCR."), "descricao");
  assert.equal(notaDoCabecalho("VLR NORMAL", "precoNormal"), 1);
  assert.equal(notaDoCabecalho("PR. CLUBE", "precoClube"), 1);
  assert.equal(notaDoCabecalho("DESC.", "nome"), 1);
  assert.equal(notaDoCabecalho("Preço Clube R$", "precoClube"), 1);
  // "P" ou "PR" sozinhos não são preço.
  assert.equal(notaDoCabecalho("P", "precoNormal"), 0);
  assert.equal(notaDoCabecalho("PR", "precoNormal"), 0);
});

test("novos nomes de preço normal e Clube; OFERTA sozinho continua fora", () => {
  for (const nome of ["NORMAL", "ANTES", "Preço cheio", "TABELA", "Preço antes"])
    assert.equal(notaDoCabecalho(nome, "precoNormal") >= 0.7, true, nome);
  for (const nome of ["SÓCIO", "CARTÃO", "FIDELIDADE", "APP", "PREÇO APP", "AGORA", "Preço sócio"])
    assert.equal(notaDoCabecalho(nome, "precoClube") >= 0.7, true, nome);
  assert.equal(notaDoCabecalho("APP", "precoNormal"), 0);
  assert.equal(notaDoCabecalho("NORMAL", "precoClube"), 0);
  assert.equal(notaDoCabecalho("OFERTA", "precoClube"), 0);
  assert.equal(notaDoCabecalho("OFERTA", "precoNormal"), 0);
});

test("célula com preço ou frase longa não conta como cabeçalho", () => {
  assert.equal(notaDoCabecalho("BANANA KG NORMAL 3,49 SÓCIO 2,99", "precoNormal"), 0);
  assert.equal(notaDoCabecalho("ARROZ TIO JOAO TIPO 1 PACOTE NORMAL", "precoNormal"), 0);
});

test("PRODUTO | NORMAL | SÓCIO (R$ e kg no texto) é lido sem perguntar", async () => {
  const { deteccao, linhas } = await lerComoATela(
    xlsx([
      ["PRODUTO", "NORMAL", "SÓCIO"],
      ...PRODUTOS.map(([nome, normal, clube]) => [
        nome,
        `R$ ${normal.toFixed(2).replace(".", ",")}`,
        `${clube.toFixed(2).replace(".", ",")} kg`,
      ]),
    ]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(deteccao.tipo === "automatico" && deteccao.mapeamento.colunas, {
    nome: 0,
    precoNormal: 1,
    precoClube: 2,
  });
  assert.equal(linhas?.length, 4);
});

test("DESC. | VLR NORMAL | VLR CLUBE é lido sem perguntar", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([["DESC.", "VLR NORMAL", "VLR CLUBE"], ...PRODUTOS.map((p) => [...p])]),
  );
  assert.equal(deteccao.tipo, "automatico");
});

test("colunas ECONOMIZE e % ficam fora da escolha de preço (De/Por sem nome)", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([
      ["Item", "A", "B", "C", "D"],
      ...PRODUTOS.map(([nome, normal, clube]) => [
        nome,
        normal,
        clube,
        Math.round((1 - clube / normal) * 100) / 100,
        Math.round((normal - clube) * 100) / 100,
      ]),
    ]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(deteccao.tipo === "automatico" && deteccao.mapeamento.colunas, {
    nome: 0,
    precoNormal: 1,
    precoClube: 2,
  });
});

test("coluna de economia não rouba o Clube mesmo com cabeçalho neutro e ordem trocada", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([
      ["Item", "X", "Y", "Z"],
      ...PRODUTOS.map(([nome, normal, clube]) => [
        nome,
        Math.round((normal - clube) * 100) / 100,
        normal,
        clube,
      ]),
    ]),
  );
  assert.equal(deteccao.tipo, "automatico");
  assert.deepEqual(deteccao.tipo === "automatico" && deteccao.mapeamento.colunas, {
    nome: 0,
    precoNormal: 2,
    precoClube: 3,
  });
});

test("cabeçalho ECONOMIZE ou '% OFF' nunca vira preço, mesmo com 'preço' no nome", async () => {
  const { deteccao } = await lerComoATela(
    xlsx([
      ["PRODUTO", "PREÇO NORMAL", "PREÇO CLUBE", "ECONOMIZE R$", "% OFF"],
      ...PRODUTOS.map(([nome, normal, clube]) => [nome, normal, clube, normal - clube, "10%"]),
    ]),
  );
  assert.notEqual(deteccao.tipo, "ambiguo");
});

test("leitor estrito entende NORMAL/SÓCIO, ANTES/AGORA, TABELA/APP, CARTÃO, FIDELIDADE", () => {
  assert.deepEqual(lerPrecosRotulados("LEITE 1L NORMAL 5,99 SÓCIO 4,99"), {
    nome: "LEITE 1L",
    precoNormal: 5.99,
    precoClube: 4.99,
  });
  assert.deepEqual(lerPrecosRotulados("CAFÉ 500G ANTES 21,99 AGORA 19,99"), {
    nome: "CAFÉ 500G",
    precoNormal: 21.99,
    precoClube: 19.99,
  });
  assert.deepEqual(lerPrecosRotulados("SABÃO TABELA 9,99 APP 8,49"), {
    nome: "SABÃO",
    precoNormal: 9.99,
    precoClube: 8.49,
  });
  assert.equal(lerPrecosRotulados("OLEO CARTÃO 7,99")?.precoClube, 7.99);
  assert.equal(lerPrecosRotulados("OLEO FIDELIDADE 7,99")?.precoClube, 7.99);
  // Rótulo de preço normal sozinho continua sem Clube.
  assert.equal(lerPrecosRotulados("OLEO NORMAL 7,99"), null);
  // Dois rótulos de Clube na mesma célula: dúvida, não adivinha.
  assert.equal(lerPrecosRotulados("OLEO SÓCIO 7,99 APP 6,99"), null);
});

test("títulos de seção: uma célula, sem número nem unidade, até três palavras", () => {
  assert.equal(ehCabecalhoDeSecao({ PRODUTO: "HORTIFRUTI", VENDA: "", CLUB: "" }), "HORTIFRUTI");
  assert.equal(ehCabecalhoDeSecao({ PRODUTO: "Bebidas geladas" }), "Bebidas geladas");
  assert.equal(ehCabecalhoDeSecao({ PRODUTO: "BANANA KG" }), null);
  assert.equal(ehCabecalhoDeSecao({ PRODUTO: "LEITE 1L" }), null);
  assert.equal(ehCabecalhoDeSecao({ PRODUTO: "ARROZ", VENDA: 5 }), null);
  assert.equal(ehCabecalhoDeSecao({ PRODUTO: "OFERTAS DA SEMANA PASSADA" }), null);
});

test("separa títulos de seção e devolve os nomes; planilha só de títulos fica como está", () => {
  const produto = (nome: string) => ({ PRODUTO: nome, VENDA: 3.49, CLUB: 2.99 });
  const linhas = [{ PRODUTO: "HORTIFRUTI" }, produto("BANANA KG"), produto("MAÇÃ KG")];
  const { linhas: restantes, secoes } = separarCabecalhosDeSecao(linhas);
  assert.deepEqual(secoes, ["HORTIFRUTI"]);
  assert.equal(restantes.length, 2);
  const soTitulos = [{ PRODUTO: "ARROZ" }, { PRODUTO: "FEIJÃO" }];
  assert.deepEqual(separarCabecalhosDeSecao(soTitulos), { linhas: soTitulos, secoes: [] });
});

const item = (extra: Partial<ItemLeitura> = {}): ItemLeitura => ({
  nome: "ARROZ TIO JOÃO 5KG",
  preco: 27.9,
  precoClube: 25.9,
  limite: 5,
  limiteBruto: "5",
  porQuilo: false,
  ...extra,
});

test("verificar leitura: linha normal não tem motivo", () => {
  assert.deepEqual(motivosLeitura(item()), []);
  assert.deepEqual(motivosLeitura(item({ precoClube: 27.9 })), []);
  assert.deepEqual(motivosLeitura(item({ preco: null })), []);
  assert.deepEqual(motivosLeitura(item({ limite: null, limiteBruto: "" })), []);
  assert.deepEqual(motivosLeitura(item({ nome: "BEBIDA LACTEA 1,150G GARRAFÃO" })), []);
  assert.deepEqual(motivosLeitura(item({ porQuilo: true, limite: 2.5 })), []);
});

test("verificar leitura: Clube fora de 30%–100% do normal", () => {
  assert.deepEqual(motivosLeitura(item({ precoClube: 29.9 })), ["Clube maior que o preço normal."]);
  assert.deepEqual(motivosLeitura(item({ precoClube: 2 })), [
    "Clube abaixo de 30% do preço normal.",
  ]);
});

test("verificar leitura: nome de uma palavra, preço no nome, limite estranho", () => {
  assert.deepEqual(motivosLeitura(item({ nome: "ARROZ" })), ["Nome com uma palavra só."]);
  assert.deepEqual(motivosLeitura(item({ nome: "ARROZ 5KG CLUBE 25,90" })), [
    "Nome com preço dentro.",
  ]);
  assert.deepEqual(motivosLeitura(item({ nome: "ARROZ 5KG R$ 25" })), ["Nome com preço dentro."]);
  // Nome editado na tela vale no lugar do lido.
  assert.deepEqual(motivosLeitura(item({ nome: "ARROZ", nomeManual: "ARROZ TIO JOÃO" })), []);
  assert.deepEqual(motivosLeitura(item({ limite: null, limiteBruto: "LIM 3X" })), [
    "Limite não lido.",
  ]);
  assert.deepEqual(motivosLeitura(item({ limite: 7890 })), ["Limite fora do comum."]);
  assert.deepEqual(motivosLeitura(item({ limite: 2.5 })), ["Limite fora do comum."]);
});

const oferta = (extra: Partial<Oferta> = {}): Oferta =>
  ({
    ...item(),
    ean: "7890000000001",
    codigo: "7890000000001",
    codigoInterno: "",
    codigos: ["7890000000001"],
    excecoes: [],
    imagem: "https://exemplo/arroz.png",
    encontrado: "ARROZ TIO JOÃO 5KG",
    nota: 0.95,
    unidade: "Unidade",
    ...extra,
  }) as Oferta;

test("filtro 'Verificar leitura': só aparece com item; revisado manualmente libera", () => {
  const duvidosa = oferta({ precoClube: 2 });
  assert.equal(motivosPendencia(duvidosa, 0.55).verificar_leitura, true);
  assert.equal(
    motivosPendencia({ ...duvidosa, revisadoManualmente: true }, 0.55).verificar_leitura,
    false,
  );
  const valores = (ofertas: Oferta[]) => opcoesFiltro(ofertas, 0.55, "todas").map((o) => o.valor);
  assert.equal(valores([oferta()]).includes("verificar_leitura"), false);
  assert.equal(valores([oferta(), duvidosa]).includes("verificar_leitura"), true);
});

test("resumo da importação lista o que ficou de fora e o que conferir", () => {
  const limpo = { linhasLidas: 4, secoes: [], precosIlegiveis: 0, duvidosas: 0 };
  assert.equal(resumoTemAviso(limpo), false);
  const resumo = { linhasLidas: 4, secoes: ["HORTIFRUTI"], precosIlegiveis: 1, duvidosas: 2 };
  assert.equal(resumoTemAviso(resumo), true);
  assert.equal(
    textoResumoLeitura(resumo),
    "4 linha(s) lida(s) · 1 título(s) de seção ignorado(s) · 1 com preço ilegível · 2 para verificar a leitura",
  );
});
