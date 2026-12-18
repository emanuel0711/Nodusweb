/**
 * Aba Reativação, planilha de sexta enviada direto: o modal de revisão da aba
 * Ofertas escolhe e confere os códigos do item.
 *
 * Caso real (sexta 18.12-19.12): "LEITE DALIA 1L" sem variante bate com cinco
 * leites Dalia 1L no catálogo, nenhum marcado sozinho. A campanha é "LEITE
 * DALIA 1L INTE, SEMI E DESN": depois de escolher a campanha, a linha ficava
 * "Sem código" sem nenhum jeito de escolher os códigos nesta aba.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";
import { MOTIVO_CODIGOS_ALTERADOS } from "../src/modules/ofertas/processar-ofertas.ts";
import {
  aplicarRevisaoNoItem,
  itemComMapasDoCatalogo,
  lerPlanilhaSexta,
} from "../src/modules/reactivation/ler-sexta.ts";
import {
  DECISOES_VAZIAS,
  MOTIVO_CODIGO_COM_DUVIDA,
  conferirCustoDaLinha,
  escolherRegistro,
  itemParaRevisao,
  montarLinhaReativacao,
} from "../src/modules/reactivation/montar-reativacao.ts";
import type { ItemOfertaSexta } from "../src/modules/reactivation/tipos.ts";
import { xlsx } from "./ingestao-apoio.ts";
import { registro } from "./reativacao-apoio.ts";

/** Descrições como no catálogo de produção; códigos fictícios. */
function produto(description: string, ean: string, cost: number): Produto {
  return {
    id: ean,
    description,
    ean,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    cost,
    category: "MATINAL",
    image_url: "",
    stock_quantity: 100,
  } as Produto;
}

const INTEGRAL = "7890000000011";
const SEMI = "7890000000012";
const DESNATADO = "7890000000013";
const CATALOGO = [
  produto("LEITE UHT DALIA 1L INTEGRAL C/TAMPA", INTEGRAL, 3.95),
  produto("LEITE UHT DALIA 1L SEMIDESNATADO", SEMI, 3.95),
  produto("LEITE UHT DALIA 1L DESNATADO", DESNATADO, 3.95),
  produto("LEITE UHT DALIA 1L ESSENCIAL SEMIDESNATADO", "7890000000014", 4.87),
  produto("LEITE UHT DALIA 1L SEMIDESNATADO ZERO LACTOSE", "7890000000015", 4.15),
];

const CAMPANHA = [
  registro("LEITE DALIA 1L INTE, SEMI E DESN", 4.29, 3.99, {
    id: "CLUBE CARNE E ITENS.xlsx#1",
    nomeArquivo: "CLUBE CARNE E ITENS.xlsx",
    limiteBruto: "LIMITE DE 12 UNDS POR CPF",
  }),
];

async function leiteDaSexta(): Promise<ItemOfertaSexta> {
  const sexta = xlsx(
    [
      ["DESCRICAO", "REFERENCIA", "EAN", "PRECO NORMAL", "PRECO PROMOCIONAL"],
      ["LEITE DALIA 1L", "LIMITE DE 12 UNDS POR CPF", "SOMENTE 18 E 19 DE DEZ", 4.29, 3.89],
    ],
    "SEXTA E SÁBADO 18.12-19.12.xlsx",
  );
  const leitura = await lerPlanilhaSexta(sexta, [], CATALOGO);
  assert.equal(leitura.tipo, "lida");
  if (leitura.tipo !== "lida") throw new Error("planilha não lida");
  assert.equal(leitura.itens.length, 1);
  return leitura.itens[0]!;
}

/** O que o modal manda ao marcar os códigos (`alternarCodigo`), sem os mapas. */
function marcarCodigos(item: ItemOfertaSexta, codigos: string[]): ItemOfertaSexta {
  return aplicarRevisaoNoItem(
    item,
    { codigos, codigo: codigos.join(";"), ean: codigos[0] ?? "", nota: 1, motivoRevisao: null },
    {},
  );
}

test("sem os mapas no estado salvo, o modal recebe de novo os cinco leites como candidatos", async () => {
  const leite = await leiteDaSexta();
  assert.deepEqual(leite.codigos, []);
  assert.equal("decisoesPorCodigo" in leite, false);

  const aberto = itemComMapasDoCatalogo(leite, CATALOGO);
  assert.deepEqual(
    Object.keys(aberto.decisoesPorCodigo ?? {}).sort(),
    CATALOGO.map((p) => p.ean).sort(),
  );
  assert.equal(aberto.nomesPorCodigo?.[SEMI], "LEITE UHT DALIA 1L SEMIDESNATADO");
  // Nada é marcado sozinho: a escolha continua sendo do usuário.
  assert.deepEqual(aberto.codigos, []);
  assert.equal(aberto.id, leite.id);
});

test("escolher a campanha e marcar os códigos no modal deixa a linha pronta", async () => {
  const leite = await leiteDaSexta();
  const decisoes = escolherRegistro(DECISOES_VAZIAS, leite.id, CAMPANHA[0]!.id);
  assert.equal(montarLinhaReativacao(leite, CAMPANHA, decisoes).status, "sem_codigo");

  const revisado = marcarCodigos(leite, [INTEGRAL, SEMI, DESNATADO]);
  // O estado salvo continua compacto.
  for (const campo of ["decisoesPorCodigo", "nomesPorCodigo", "imagemPorCodigo"])
    assert.equal(campo in revisado, false, campo);
  assert.equal(revisado.codigosEditados, true);

  const linha = montarLinhaReativacao(revisado, CAMPANHA, decisoes);
  assert.equal(linha.status, "pronto");
  assert.equal(linha.preco?.valido && linha.preco.precoClube, 3.99);
  assert.equal(linha.custoAcima, false);

  // Reaberto no modal, a escolha manual continua marcada na lista de compatíveis.
  const reaberto = itemComMapasDoCatalogo(revisado, CATALOGO);
  assert.equal(reaberto.decisoesPorCodigo?.[SEMI]?.status, "incluido");
  assert.equal(reaberto.decisoesPorCodigo?.["7890000000015"]?.status, "descartado");
});

test("códigos já confirmados mudados no modal voltam para Sem código até nova confirmação", async () => {
  const leite = await leiteDaSexta();
  const decisoes = escolherRegistro(DECISOES_VAZIAS, leite.id, CAMPANHA[0]!.id);
  const confirmado = aplicarRevisaoNoItem(
    marcarCodigos(leite, [INTEGRAL]),
    { codigoRevisadoManualmente: true, codigos: [INTEGRAL] },
    {},
  );
  assert.equal(montarLinhaReativacao(confirmado, CAMPANHA, decisoes).status, "pronto");

  const mudado = marcarCodigos(confirmado, [INTEGRAL, SEMI]);
  assert.equal(mudado.motivoRevisao, MOTIVO_CODIGOS_ALTERADOS);
  const linha = montarLinhaReativacao(mudado, CAMPANHA, decisoes);
  assert.equal(linha.status, "sem_codigo");
  assert.deepEqual(linha.motivos, [MOTIVO_CODIGO_COM_DUVIDA]);

  const reconfirmado = aplicarRevisaoNoItem(
    mudado,
    { codigoRevisadoManualmente: true, codigos: [INTEGRAL, SEMI], motivoRevisao: null },
    {},
  );
  assert.equal(montarLinhaReativacao(reconfirmado, CAMPANHA, decisoes).status, "pronto");
});

test("o modal mostra o preço da campanha e a conferência de custo desta aba", async () => {
  // Custo de 4,87 (ESSENCIAL) acima do Clube da campanha, 3,99.
  const essencial = "7890000000014";
  const leite = marcarCodigos(await leiteDaSexta(), [essencial]);
  const decisoes = escolherRegistro(DECISOES_VAZIAS, leite.id, CAMPANHA[0]!.id);
  const linha = montarLinhaReativacao(leite, CAMPANHA, decisoes);
  assert.equal(linha.custoAcima, true);

  const noModal = itemParaRevisao(linha, decisoes);
  assert.equal(noModal.precoClube, 3.99);
  assert.equal(noModal.preco, 4.29);
  assert.equal(noModal.custoConferido, undefined);

  const conferidas = conferirCustoDaLinha(decisoes, linha);
  assert.equal(montarLinhaReativacao(leite, CAMPANHA, conferidas).custoAcima, false);
  assert.ok(itemParaRevisao(linha, conferidas).custoConferido);
});

test("código marcado fora dos candidatos da importação leva o custo do item aberto", async () => {
  const leite = await leiteDaSexta();
  const revisado = aplicarRevisaoNoItem(
    leite,
    { codigos: ["7890000000099"], nota: 1, motivoRevisao: null },
    { "7890000000099": 9.5 },
  );
  assert.equal(revisado.custoPorCodigo?.["7890000000099"], 9.5);
});
