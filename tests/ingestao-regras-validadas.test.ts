/**
 * Regras de cruzamento já validadas continuam iguais quando a planilha chega
 * em outro layout: as mesmas linhas no modelo de cartaz e num layout de
 * fornecedor dão o mesmo resultado, e cada regra é conferida explicitamente.
 *
 * Descrições no formato do ERP; códigos e estoque fictícios (repo público).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { processarLinhasOfertas, type Oferta } from "../src/modules/ofertas/processar-ofertas.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";
import { lerComoATela, resumoCompleto, xlsx } from "./ingestao-apoio.ts";

const produto = (id: string, description: string, estoque = 10): Produto => ({
  id,
  description,
  ean: "789000000" + id.padStart(4, "0"),
  internal_code: null,
  promotion_code: null,
  unit: "UN",
  unit_price: null,
  cost: null,
  category: null,
  image_url: "",
  stock_quantity: estoque,
});
const ean = (id: string) => "789000000" + id.padStart(4, "0");

const catalogo = [
  produto("1", "REFRIG GUARANA ANTARCTICA 2L"),
  produto("2", "CERV BRAHMA CHOPP LT 350ML"),
  produto("3", "CERV BRAHMA CHOPP LT 350ML FD C/12"),
  produto("4", "BISC ORQUIDEA 665G AGUA E SAL"),
  produto("5", "BISC ORQUIDEA 665G MARIA"),
  produto("6", "RACAO DODOG 5KG ORIGINAL"),
  produto("7", "RACAO DODOG 5KG MIX"),
  produto("8", "MANTEIGA AVIACAO 200G COM SAL"),
  produto("9", "MANTEIGA AVIACAO 200G SEM SAL"),
  produto("10", "REFRIG COCA COLA 2L"),
  produto("11", "REFRIG COCA COLA ZERO 2L"),
];

/** [nome, limite, preço normal, preço clube, observação] */
const linhas: Array<[string, string, number, number, string]> = [
  ["REFRIGERANTE GUARANA ANTARCTICA 2L", "LIMITE DE 02 FARDOS POR CPF", 9.99, 8.99, ""],
  ["CERVEJA BRAHMA CHOPP LATA 350ML", "LIMITE DE 01 FARDO POR CPF", 3.99, 3.49, ""],
  ["BISCOITO ORQUIDEA 665G AGUA E SAL E MARIA", "LIMITE DE 05 UNDS POR CPF", 9.49, 8.99, ""],
  ["RACAO DODOG 5KG", "LIMITE DE 03 UNDS POR CPF", 30.99, 29.99, "EXCETO MIX"],
  ["MANTEIGA AVIACAO 200G COM E SEM SAL", "LIMITE DE 04 UNDS POR CPF", 14.99, 13.99, ""],
  ["REFRIGERANTE COCA COLA 2L", "LIMITE DE 06 UNDS POR CPF", 10.99, 9.99, ""],
  ["MILHO VERDE BANDEJA", "", 4.99, 0, ""],
];

const cartaz = [
  ["DESCRICAO", "REFERENCIA", "EAN", "PRECO NORMAL", "PRECO PROMOCIONAL", "OBSERVACAO"],
  ...linhas.map(([nome, limite, de, por, obs]) => [
    nome,
    limite,
    "OFERTA DISPONIVEL SOMENTE HOJE",
    de,
    por || "",
    obs,
  ]),
];
const fornecedor = [
  ["Tabela ACME - dezembro"],
  [],
  ["Obs.", "Preço Por", "Descrição do item", "Fornecedor", "Preço De", "Limite por CPF"],
  ...linhas.map(([nome, limite, de, por, obs]) => [obs, por || "", nome, "ACME", de, limite]),
];

async function cruzar(matriz: unknown[][]) {
  const { deteccao, linhas: lidas } = await lerComoATela(xlsx(matriz));
  return { tipo: deteccao.tipo, ofertas: processarLinhasOfertas(lidas!, catalogo) };
}
const porNome = (ofertas: Oferta[], trecho: string) =>
  ofertas.filter((o) => o.nome.includes(trecho));

test("mesmas linhas em layout de cartaz e de fornecedor dão o mesmo cruzamento", async () => {
  const padrao = await cruzar(cartaz);
  const outro = await cruzar(fornecedor);
  assert.equal(padrao.tipo, "padrao");
  assert.equal(outro.tipo, "automatico");
  assert.deepEqual(resumoCompleto(outro.ofertas), resumoCompleto(padrao.ofertas));
});

test("layout de fornecedor: fardo aberto de 2L multiplica o limite por 8", async () => {
  const [guarana] = porNome((await cruzar(fornecedor)).ofertas, "GUARANA");
  assert.equal(guarana!.limite, 16);
});

test("layout de fornecedor: lata com fardo fechado no catálogo fica com o código avulso", async () => {
  const [brahma] = porNome((await cruzar(fornecedor)).ofertas, "BRAHMA");
  assert.ok(!brahma!.codigos.includes(ean("3")));
});

test('layout de fornecedor: "X E Y" e "COM E SEM" continuam em revisão manual', async () => {
  const { ofertas } = await cruzar(fornecedor);
  for (const trecho of ["AGUA E SAL E MARIA", "COM E SEM SAL"]) {
    const linhasDaOferta = porNome(ofertas, trecho);
    assert.ok(linhasDaOferta.length, trecho);
    for (const o of linhasDaOferta) {
      assert.deepEqual(o.codigos, [], trecho);
      assert.ok(o.motivoRevisao, trecho);
    }
  }
});

test('layout de fornecedor: "exceto" da coluna Observação continua excluindo a variante', async () => {
  const [racao] = porNome((await cruzar(fornecedor)).ofertas, "DODOG");
  assert.ok(!racao!.codigos.includes(ean("7")));
});

test("layout de fornecedor: variantes excludentes (zero x normal) continuam separadas", async () => {
  const [coca] = porNome((await cruzar(fornecedor)).ofertas, "COCA COLA");
  assert.ok(coca!.codigos.includes(ean("10")));
  assert.ok(!coca!.codigos.includes(ean("11")));
});

test("layout de fornecedor: sem preço Clube continua sem preço Clube (exportação bloqueada)", async () => {
  const [milho] = porNome((await cruzar(fornecedor)).ofertas, "MILHO");
  assert.equal(milho!.precoClube, null);
});
