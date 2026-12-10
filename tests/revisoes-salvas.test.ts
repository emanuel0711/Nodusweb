/**
 * Marcações de revisão das ofertas precisam ficar salvas: ao conferir no modal
 * (que guarda uma cópia da oferta), ao recarregar a página (o rascunho é
 * recalculado com o catálogo) e ao reenviar a mesma planilha (custo conferido).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  acharOferta,
  aplicarConferenciasDeCusto,
  conferirCusto,
  cruzarOferta,
  custoAcimaDoClube,
  lembrarConferenciaDeCusto,
  manterRevisoesManuais,
  type Oferta,
} from "../src/modules/ofertas/processar-ofertas.ts";
import type { Produto } from "../src/modules/catalogo/catalogo.ts";

function produto(description: string, ean: string, extra: Partial<Produto> = {}): Produto {
  return {
    id: ean,
    description,
    ean,
    internal_code: null,
    promotion_code: null,
    unit: "UN",
    unit_price: null,
    image_url: "https://exemplo/img.png",
    stock_quantity: 10,
    ...extra,
  } as Produto;
}

function oferta(custo = 6.5, clube = 5): Oferta {
  return cruzarOferta({ PRODUTO: "SABAO EM PO MARCA 800G", OFERTA: 7, CLUBE: clube, LIMITE: "" }, [
    produto("SABAO PO MARCA 800G", "7890000001501", { cost: custo }),
  ])!;
}

test("recarregar mantém revisado, código e imagem conferidos quando nada mudou", () => {
  const revisada: Oferta = {
    ...oferta(),
    revisadoManualmente: true,
    codigoRevisadoManualmente: true,
    imagemRevisadaManualmente: true,
  };
  const recalculada = oferta(); // o que o catálogo devolve ao reabrir
  assert.equal(recalculada.revisadoManualmente, undefined);
  const mantida = manterRevisoesManuais(revisada, recalculada);
  assert.equal(mantida.revisadoManualmente, true);
  assert.equal(mantida.codigoRevisadoManualmente, true);
  assert.equal(mantida.imagemRevisadaManualmente, true);
});

test("recarregar pede nova revisão do que mudou no catálogo", () => {
  const revisada: Oferta = {
    ...oferta(),
    revisadoManualmente: true,
    codigoRevisadoManualmente: true,
    imagemRevisadaManualmente: true,
  };
  const outrosCodigos = { ...oferta(), codigos: ["7890000009999"] };
  const semCodigo = manterRevisoesManuais(revisada, outrosCodigos);
  assert.equal(semCodigo.revisadoManualmente, undefined);
  assert.equal(semCodigo.codigoRevisadoManualmente, undefined);
  assert.equal(semCodigo.imagemRevisadaManualmente, true); // imagem é a mesma

  const outraImagem = manterRevisoesManuais(revisada, { ...oferta(), imagem: "https://outra" });
  assert.equal(outraImagem.revisadoManualmente, undefined);
  assert.equal(outraImagem.codigoRevisadoManualmente, true);
  assert.equal(outraImagem.imagemRevisadaManualmente, undefined);
});

test("acha a oferta mesmo quando a lista foi trocada por cópias", () => {
  const original = oferta();
  const outra = { ...oferta(), nome: "OUTRA" };
  const recarregada = JSON.parse(JSON.stringify([outra, original])) as Oferta[];
  assert.equal(acharOferta(recarregada, original), recarregada[1]);
  assert.equal(acharOferta([outra], original), undefined);
});

test("custo conferido é lembrado ao reenviar a mesma planilha", () => {
  const conferida = conferirCusto(oferta());
  const memoria = lembrarConferenciaDeCusto({}, conferida);
  const [reenviada] = aplicarConferenciasDeCusto(memoria, [oferta()]);
  assert.equal(custoAcimaDoClube(reenviada!), false);
  // Preço Clube diferente na nova planilha: conferir de novo.
  const [novoPreco] = aplicarConferenciasDeCusto(memoria, [oferta(6.5, 4.5)]);
  assert.equal(custoAcimaDoClube(novoPreco!), true);
  // Lembrar de novo a mesma conferência não duplica.
  assert.equal(lembrarConferenciaDeCusto(memoria, conferida), memoria);
});

test("hook grava o rascunho pendente ao sair e usa as proteções", async () => {
  const hook = await readFile(
    new URL("../src/modules/ofertas/use-ofertas.ts", import.meta.url),
    "utf8",
  );
  assert.match(hook, /addEventListener\("pagehide", salvarAgora\)/);
  assert.match(hook, /removeEventListener\("pagehide", salvarAgora\);\s*salvarAgora\(\);/);
  // O recálculo devolve a oferta com as revisões mantidas (e o mesmo id).
  assert.match(hook, /return manterIdentidade\(\s*oferta,\s*manterRevisoesManuais\(/);
  assert.equal((hook.match(/acharOferta\(atuais, alvo\)/g) ?? []).length, 3);
  assert.match(hook, /lembrarConferenciaDeCusto\(lerMemoriaCustos\(escopo\), atual\)/);
  assert.doesNotMatch(hook, /oferta === alvo \?/);
});
