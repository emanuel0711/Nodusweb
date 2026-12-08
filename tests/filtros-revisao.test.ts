/**
 * Filtros "Revisar:" da tabela de ofertas: contagens, filtro da tabela e total
 * "precisam de revisão" saem da mesma regra (src/modules/ofertas/pendencias.ts).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  correspondeFiltro,
  motivosPendencia,
  opcoesFiltro,
  precisaRevisao,
  type FiltroPendencia,
} from "../src/modules/ofertas/pendencias.ts";
import { conferirCusto, type Oferta } from "../src/modules/ofertas/processar-ofertas.ts";

const NOTA = 0.55;

function oferta(extra: Partial<Oferta> = {}): Oferta {
  return {
    nome: "ARROZ MARCA 5KG",
    preco: 25,
    precoClube: 22.9,
    limiteBruto: "",
    ean: "7890000000001",
    codigo: "7890000000001",
    codigoInterno: "",
    codigos: ["7890000000001"],
    excecoes: [],
    imagem: "https://exemplo/arroz.png",
    encontrado: "ARROZ MARCA 5KG",
    nota: 0.95,
    custoPorCodigo: { "7890000000001": 18 },
    nomesPorCodigo: { "7890000000001": "ARROZ MARCA 5KG" },
    ...extra,
  } as Oferta;
}

const pronta = oferta();
const semCodigo = oferta({ codigos: [], codigo: "", ean: "", motivoRevisao: "Sem candidato" });
const comDuvida = oferta({ motivoRevisao: "Mais de uma marca no catálogo" });
const notaBaixa = oferta({ nota: 0.4 });
const semImagem = oferta({ imagem: "" });
const semPreco = oferta({ precoClube: null });
const custoAcima = oferta({ custoPorCodigo: { "7890000000001": 30 } });

test("item pronto não aparece em nenhum filtro de revisão", () => {
  assert.equal(precisaRevisao(pronta, NOTA), false);
  assert.deepEqual(motivosPendencia(pronta, NOTA), {
    codigo: false,
    imagem: false,
    exportacao: false,
  });
});

test("Código junta sem código, dúvida e nota abaixo da sensibilidade", () => {
  for (const item of [semCodigo, comDuvida, notaBaixa]) {
    assert.equal(correspondeFiltro(item, "codigo", NOTA), true);
    assert.equal(correspondeFiltro(item, "pendentes", NOTA), true);
  }
  assert.equal(correspondeFiltro(notaBaixa, "codigo", 0.3), false); // sensibilidade menor
});

test("Preço ou custo junta sem preço clube e custo acima do Clube", () => {
  assert.equal(correspondeFiltro(semPreco, "exportacao", NOTA), true);
  assert.equal(correspondeFiltro(custoAcima, "exportacao", NOTA), true);
  // Custo igual ou menor que o Clube não é pendência.
  assert.equal(
    correspondeFiltro(oferta({ custoPorCodigo: { "7890000000001": 22.9 } }), "exportacao", NOTA),
    false,
  );
  // Conferido, sai do filtro.
  assert.equal(correspondeFiltro(conferirCusto(custoAcima), "exportacao", NOTA), false);
});

test("revisão manual libera código e imagem, mas não os bloqueios de exportação", () => {
  const revisado = { revisadoManualmente: true };
  assert.equal(precisaRevisao({ ...semCodigo, ...revisado }, NOTA), false);
  assert.equal(precisaRevisao({ ...semImagem, ...revisado }, NOTA), false);
  assert.equal(precisaRevisao({ ...semPreco, ...revisado }, NOTA), true);
  assert.equal(precisaRevisao({ ...custoAcima, ...revisado }, NOTA), true);
  // Dúvida com código escolhido à mão sai de Código (o filtro antigo "Com dúvida" não respeitava isso).
  assert.equal(
    correspondeFiltro({ ...comDuvida, codigoRevisadoManualmente: true }, "codigo", NOTA),
    false,
  );
});

test("contagens batem com o filtro da tabela e escondem motivos zerados", () => {
  const ofertas = [pronta, semCodigo, comDuvida, notaBaixa, semImagem, semPreco, custoAcima];
  const opcoes = opcoesFiltro(ofertas, NOTA, "todas");
  assert.deepEqual(
    opcoes.map((o) => [o.valor, o.rotulo, o.total]),
    [
      ["todas", "Todas", 7],
      ["pendentes", "Pendentes", 6],
      ["codigo", "Código", 3],
      ["imagem", "Imagem", 1],
      ["exportacao", "Preço ou custo", 2],
    ],
  );
  for (const opcao of opcoes) {
    const filtradas = ofertas.filter((o) => correspondeFiltro(o, opcao.valor, NOTA));
    assert.equal(filtradas.length, opcao.total, opcao.valor);
  }

  const semPendenciaDeImagem = [pronta, semCodigo];
  const valores = (filtro: FiltroPendencia) =>
    opcoesFiltro(semPendenciaDeImagem, NOTA, filtro).map((o) => o.valor);
  assert.deepEqual(valores("todas"), ["todas", "pendentes", "codigo"]);
  // O filtro em uso continua visível mesmo zerado, para dar para voltar.
  assert.deepEqual(valores("imagem"), ["todas", "pendentes", "codigo", "imagem"]);
  // Todas e Pendentes ficam sempre.
  assert.deepEqual(
    opcoesFiltro([pronta], NOTA, "todas").map((o) => [o.valor, o.total]),
    [
      ["todas", 1],
      ["pendentes", 0],
    ],
  );
});

test("barra de revisão usa só os filtros simplificados", async () => {
  const pagina = await readFile(
    new URL("../src/routes/_authenticated/ofertas.tsx", import.meta.url),
    "utf8",
  );
  for (const antigo of ["Com pendência", "Sem código", "Com dúvida", "Custo acima do Clube"]) {
    assert.equal(pagina.includes(`"${antigo}"`), false, antigo);
  }
  assert.match(pagina, /opcoesFiltro\(ofertas, notaMinima, filtro\)/);
  assert.match(pagina, /correspondeFiltro\(item, filtroPendencia, notaMinima\)/);
  const hook = await readFile(
    new URL("../src/modules/ofertas/use-ofertas.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    hook,
    /precisamRevisao: ofertas\.filter\(\(item\) => precisaRevisao\(item, notaMinima\)\)/,
  );
});
