/**
 * Aba Reativação: marca grudada a outra palavra numa das planilhas.
 *
 * Caso real do fim de semana 11.12-12.12: a sexta escreve "BATATA CONG
 * NEWBRAZ 2KG" e a CLUBE LOJA escreve "BATATA CONG RAPNEWBRAZ 2KG TRAD".
 * A regra é a mesma da aba Ofertas (`acharPalavrasColadas`), aplicada às
 * palavras do lote em vez das do catálogo.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { acharPalavrasColadas } from "../src/modules/ofertas/codigos-oferta.ts";
import { cruzarItemComCampanhas } from "../src/modules/reactivation/cruzar-campanhas.ts";
import {
  DECISOES_VAZIAS,
  montarLinhaReativacao,
} from "../src/modules/reactivation/montar-reativacao.ts";
import { itemSexta, registro } from "./reativacao-apoio.ts";

const BATATA_DA_CAMPANHA = "BATATA CONG RAPNEWBRAZ 2KG TRAD";

test("regra pura: só uma palavra conhecida, 5+ letras, até 4 letras de diferença", () => {
  const conhecidas = new Set(["batata", "cong", "rapnewbraz", "trad"]);
  assert.deepEqual(acharPalavrasColadas(["batata", "newbraz"], conhecidas), [
    { procurada: "newbraz", conhecida: "rapnewbraz" },
  ]);
  // O contrário também vale: a sexta escreve a forma longa.
  assert.deepEqual(acharPalavrasColadas(["rapnewbraz"], new Set(["newbraz"])), [
    { procurada: "rapnewbraz", conhecida: "newbraz" },
  ]);
  // Palavra que já existe do outro lado não é procurada.
  assert.deepEqual(acharPalavrasColadas(["batata"], conhecidas), []);
  // Menos de 5 letras: "SADIA" e "IA" não se confundem com siglas curtas.
  assert.deepEqual(acharPalavrasColadas(["braz"], new Set(["newbraz"])), []);
  // Mais de 4 letras de diferença não é marca colada.
  assert.deepEqual(acharPalavrasColadas(["newbraz"], new Set(["superfrionewbraz"])), []);
  // Duas palavras possíveis: nenhuma escolha automática.
  assert.deepEqual(acharPalavrasColadas(["newbraz"], new Set(["rapnewbraz", "xnewbraz"])), []);
});

test("NEWBRAZ da sexta acha RAPNEWBRAZ da campanha e fica marcado como palavra colada", () => {
  const campanha = registro(BATATA_DA_CAMPANHA, 18.99, 16.99);
  const resultado = cruzarItemComCampanhas("BATATA CONG NEWBRAZ 2KG", [campanha]);
  assert.equal(resultado.tipo, "encontrado");
  if (resultado.tipo !== "encontrado") return;
  assert.equal(resultado.registro, campanha);
  assert.equal(resultado.correspondencia, "palavra_colada");
  assert.deepEqual(resultado.palavrasColadas, [{ procurada: "newbraz", conhecida: "rapnewbraz" }]);
});

test("a linha pronta mostra a troca como aviso, sem bloquear a exportação", () => {
  const linha = montarLinhaReativacao(
    itemSexta("BATATA CONG NEWBRAZ 2KG", { precoClube: 15.99 }),
    [registro(BATATA_DA_CAMPANHA, 18.99, 16.99)],
    DECISOES_VAZIAS,
  );
  assert.equal(linha.status, "pronto");
  assert.equal(linha.correspondencia, "palavra_colada");
  assert.ok(linha.preco?.valido && linha.preco.precoClube === 16.99);
  assert.ok(
    linha.avisos.some((aviso) => aviso.includes("NEWBRAZ = RAPNEWBRAZ")),
    JSON.stringify(linha.avisos),
  );
});

test("a troca não fura tamanho: NEWBRAZ 2KG não pega RAPNEWBRAZ 1KG", () => {
  const resultado = cruzarItemComCampanhas("BATATA CONG NEWBRAZ 2KG", [
    registro("BATATA CONG RAPNEWBRAZ 1KG TRAD", 10.99, 9.99),
  ]);
  assert.equal(resultado.tipo, "nenhum");
});

test("só quando nada bateu: um achado normal nunca é trocado", () => {
  const direto = registro("BATATA CONG NEWBRAZ 2KG", 18.49, 16.49);
  const resultado = cruzarItemComCampanhas("BATATA CONG NEWBRAZ 2KG", [
    direto,
    registro(BATATA_DA_CAMPANHA, 18.99, 16.99),
  ]);
  assert.equal(resultado.tipo, "encontrado");
  if (resultado.tipo !== "encontrado") return;
  assert.equal(resultado.registro, direto);
  assert.equal(resultado.correspondencia, "exata");
  assert.deepEqual(resultado.palavrasColadas, []);
});

test("troca que só leva a candidatos incertos vira revisão e explica a troca", () => {
  // A campanha nomeia uma linha (PALITO) que a sexta não nomeia.
  const resultado = cruzarItemComCampanhas("BATATA CONG NEWBRAZ 2KG", [
    registro("BATATA CONG RAPNEWBRAZ PALITO 2KG", 18.99, 16.99),
  ]);
  assert.equal(resultado.tipo, "ambiguo");
  if (resultado.tipo !== "ambiguo") return;
  assert.match(resultado.motivos[0] ?? "", /NEWBRAZ = RAPNEWBRAZ/);
});

test('listas "X E Y" ficam fora da tolerância, como na aba Ofertas', () => {
  // Com a troca, "2KG E 1KG" bateria em parte com a campanha 2KG e viraria
  // revisão; sem a troca, nenhuma palavra NEWBRAZ existe no lote.
  const resultado = cruzarItemComCampanhas("BATATA CONG NEWBRAZ 2KG E 1KG", [
    registro(BATATA_DA_CAMPANHA, 18.99, 16.99),
  ]);
  assert.deepEqual(resultado, { tipo: "nenhum", quaseCandidatos: [] });
});
