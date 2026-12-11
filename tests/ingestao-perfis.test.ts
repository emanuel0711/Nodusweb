/** Layouts lembrados: por usuário, só neste navegador, validados ao ler. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { criarEscopoOfertas } from "../src/shared/armazenamento-ofertas.ts";
import { camposLidosPeloLeitorAtual } from "../src/modules/ofertas/processar-ofertas.ts";
import {
  assinaturaDoCabecalho,
  CHAVE_PERFIS_LAYOUT,
  detectarLayoutOfertas,
  lerPerfisLayout,
  MAXIMO_PERFIS_LAYOUT,
  salvarPerfilLayout,
} from "../src/modules/planilhas/ingestao/index.ts";

function memoria() {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, v),
    removeItem: (k: string) => void dados.delete(k),
  };
}

test("perfil salvo é reaplicado pela assinatura, mesmo com título acima", () => {
  const local = memoria();
  const escopo = criarEscopoOfertas("u1", local, memoria());
  const cabecalho = ["Cod", "Desc", "Val1", "Val2"];
  salvarPerfilLayout(escopo, assinaturaDoCabecalho(cabecalho), { nome: 1, precoClube: 3 });
  const matriz = [["Tabela"], cabecalho, ["1", "ARROZ TIO JOAO 5KG", 21.9, 19.9]];
  const r = detectarLayoutOfertas(
    { matriz, indiceCabecalho: 0, linhas: [] },
    lerPerfisLayout(escopo),
    camposLidosPeloLeitorAtual,
  );
  assert.equal(r.tipo, "perfil");
  assert.deepEqual(r.tipo === "perfil" && r.mapeamento, {
    indiceCabecalho: 1,
    colunas: { nome: 1, precoClube: 3 },
  });
});

test("perfis ficam no escopo do usuário: outra conta não vê", () => {
  const local = memoria();
  salvarPerfilLayout(criarEscopoOfertas("u1", local, memoria()), "4-abc", {
    nome: 0,
    precoClube: 1,
  });
  assert.equal(lerPerfisLayout(criarEscopoOfertas("u2", local, memoria())).length, 0);
  assert.ok([...local.dados.keys()].every((k) => k.startsWith("nodus:usuario:u1:")));
});

test("JSON corrompido ou de outro formato vira lista vazia", () => {
  for (const valor of ["{", '{"a":1}', '[{"assinatura":"x","colunas":{"nome":-1},"salvoEm":""}]']) {
    const local = memoria();
    const escopo = criarEscopoOfertas("u1", local, memoria());
    escopo.local.setItem(CHAVE_PERFIS_LAYOUT, valor);
    assert.deepEqual(lerPerfisLayout(escopo), [], valor);
  }
});

test("salvar de novo troca o perfil da mesma assinatura e respeita o máximo", () => {
  const escopo = criarEscopoOfertas("u1", memoria(), memoria());
  for (let i = 0; i < MAXIMO_PERFIS_LAYOUT + 5; i++)
    salvarPerfilLayout(escopo, `a-${i}`, { nome: 0, precoClube: 1 });
  salvarPerfilLayout(escopo, "a-3", { nome: 2, precoClube: 1 });
  const perfis = lerPerfisLayout(escopo);
  assert.equal(perfis.length, MAXIMO_PERFIS_LAYOUT);
  assert.equal(perfis[0]!.assinatura, "a-3");
  assert.equal(perfis.filter((p) => p.assinatura === "a-3").length, 1);
});

test("perfil que não cabe na planilha (coluna inexistente) é ignorado", () => {
  const escopo = criarEscopoOfertas("u1", memoria(), memoria());
  const cabecalho = ["Desc", "Val"];
  salvarPerfilLayout(escopo, assinaturaDoCabecalho(cabecalho), { nome: 0, precoClube: 7 });
  const r = detectarLayoutOfertas(
    { matriz: [cabecalho, ["ARROZ TIO JOAO 5KG", 1]], indiceCabecalho: 0, linhas: [] },
    lerPerfisLayout(escopo),
    camposLidosPeloLeitorAtual,
  );
  assert.notEqual(r.tipo, "perfil");
});
