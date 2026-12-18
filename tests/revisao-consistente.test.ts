/**
 * Estado da revisão das ofertas sempre coerente (auditoria de 10/12/2026, PR 2).
 *
 * - Decisão do emanuel (10/12/2026): mudar os códigos depois de "Confirmar
 *   códigos" (ou "Confirmar revisão") devolve a linha para revisão até ela ser
 *   confirmada de novo.
 * - Cada oferta tem um id estável. O modal e as ações acham a oferta por ele,
 *   então um recálculo em segundo plano (rascunho reaberto) não faz cliques
 *   sumirem sem aviso.
 * - O recálculo do rascunho cede a thread em lotes, sem travar a tela.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";
import { precisaRevisao } from "../src/modules/ofertas/pendencias.ts";
import {
  MOTIVO_CODIGOS_ALTERADOS,
  acharOferta,
  aplicarFardoManual,
  garantirIds,
  manterIdentidade,
  mapearEmLotes,
  mudancaComRevisao,
  processarLinhasOfertas,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";

function produto(description: string, ean: string): Produto {
  return {
    id: ean,
    description,
    ean,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: 5,
    cost: null,
    category: null,
    image_url: "https://example.com/a.png",
    stock_quantity: 10,
  };
}

const catalogo = [
  produto("SUCO ALFA 1L UVA", "7890000000001"),
  produto("SUCO ALFA 1L LARANJA", "7890000000002"),
];

function ofertaConfirmada(extra: Partial<Oferta> = {}): Oferta {
  const [base] = processarLinhasOfertas(
    [{ PRODUTO: "SUCO ALFA 1L UVA", OFERTA: "R$ 6,99", CLUBE: "R$ 5,99" }],
    catalogo,
  );
  return {
    ...base!,
    imagem: "https://example.com/a.png",
    codigoRevisadoManualmente: true,
    revisadoManualmente: true,
    ...extra,
  };
}

test("mudar os códigos depois de confirmar devolve a linha para revisão", () => {
  const atual = ofertaConfirmada();
  assert.equal(precisaRevisao(atual, 0.55), false);
  const mudanca = mudancaComRevisao(atual, {
    codigos: ["7890000000001", "7890000000002"],
    nota: 1,
    motivoRevisao: null,
  });
  assert.equal(mudanca.codigoRevisadoManualmente, false);
  assert.equal(mudanca.revisadoManualmente, false);
  assert.equal(mudanca.motivoRevisao, MOTIVO_CODIGOS_ALTERADOS);
  assert.equal(precisaRevisao({ ...atual, ...mudanca }, 0.55), true);
});

test("desmarcar todos os códigos depois de confirmar volta para Sem código", () => {
  const atual = ofertaConfirmada();
  const motivo = "Selecione pelo menos um item compatível para esta oferta.";
  const mudanca = mudancaComRevisao(atual, { codigos: [], nota: 0, motivoRevisao: motivo });
  assert.equal(mudanca.motivoRevisao, motivo);
  assert.equal(precisaRevisao({ ...atual, ...mudanca }, 0.55), true);
});

test("confirmar, manter os mesmos códigos ou editar sem confirmação anterior não muda nada", () => {
  const confirmada = ofertaConfirmada();
  const confirmar = { codigos: [...confirmada.codigos], codigoRevisadoManualmente: true };
  assert.equal(mudancaComRevisao(confirmada, confirmar), confirmar);
  const mesmos = { codigos: [...confirmada.codigos].reverse() };
  assert.equal(mudancaComRevisao(confirmada, mesmos), mesmos);
  const semConfirmacao = ofertaConfirmada({
    codigoRevisadoManualmente: false,
    revisadoManualmente: false,
  });
  const outra = { codigos: ["7890000000002"] };
  assert.equal(mudancaComRevisao(semConfirmacao, outra), outra);
  const semCodigos = { imagem: "" };
  assert.equal(mudancaComRevisao(confirmada, semCodigos), semCodigos);
});

test("cada oferta ganha um id estável; quem já tem mantém o mesmo objeto", () => {
  const ofertas = processarLinhasOfertas(
    [
      { PRODUTO: "SUCO ALFA 1L UVA", OFERTA: "R$ 6,99", CLUBE: "R$ 5,99" },
      { PRODUTO: "SUCO ALFA 1L LARANJA", OFERTA: "R$ 6,99", CLUBE: "R$ 5,99" },
    ],
    catalogo,
  );
  const comIds = garantirIds(ofertas);
  assert.ok(comIds.every((oferta) => typeof oferta.id === "string" && oferta.id));
  assert.equal(new Set(comIds.map((oferta) => oferta.id)).size, comIds.length);
  const denovo = garantirIds(comIds);
  assert.ok(denovo.every((oferta, i) => oferta === comIds[i]));
});

test("oferta recalculada com outra linha de origem continua sendo achada pelo id", () => {
  const [original] = garantirIds([ofertaConfirmada()]);
  const recalculada = {
    ...original!,
    linhaOrigem: { ...original!.linhaOrigem, PRODUTO: "SUCO ALFA 1L UVA", LIMITE: "" },
  };
  assert.equal(acharOferta([recalculada], original!), recalculada);
});

test("recálculo mantém id e linha de origem da oferta anterior", () => {
  const [anterior] = garantirIds([ofertaConfirmada()]);
  const nova = { ...anterior!, id: undefined, linhaOrigem: { PRODUTO: "outra" } };
  const mantida = manterIdentidade(anterior!, nova);
  assert.equal(mantida.id, anterior!.id);
  assert.equal(mantida.linhaOrigem, anterior!.linhaOrigem);
  const comFardo = aplicarFardoManual(anterior!, null, catalogo);
  assert.equal(comFardo.id, anterior!.id);
  assert.equal(comFardo.linhaOrigem, anterior!.linhaOrigem);
});

test("recálculo em lotes dá o mesmo resultado e cede a thread entre os lotes", async () => {
  const itens = Array.from({ length: 50 }, (_, i) => i);
  let cedeu = false;
  setTimeout(() => {
    cedeu = true;
  }, 0);
  let ultimo = 0;
  const resultado = await mapearEmLotes(
    itens,
    (n) => {
      ultimo = n;
      const fim = performance.now() + 1;
      while (performance.now() < fim);
      return n * 2;
    },
    5,
  );
  assert.deepEqual(
    resultado,
    itens.map((n) => n * 2),
  );
  assert.equal(ultimo, 49);
  assert.equal(cedeu, true);
});

test("hook e modal usam o id, o recálculo em lotes e a revisão ao mudar códigos", async () => {
  const hook = await readFile(
    new URL("../src/modules/ofertas/use-ofertas.ts", import.meta.url),
    "utf8",
  );
  assert.match(hook, /mapearEmLotes\(/);
  assert.match(hook, /mudancaComRevisao\(/);
  assert.match(hook, /garantirIds\(/);
  assert.match(hook, /manterIdentidade\(/);
  const tela = await readFile(
    new URL("../src/components/ofertas/DialogRevisaoOferta.tsx", import.meta.url),
    "utf8",
  );
  assert.match(tela, /acharOferta\(ofertas, modalVisualizacao\)/);
  assert.match(tela, /mudancaComRevisao\(/);
});
