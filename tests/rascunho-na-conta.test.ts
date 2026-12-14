/**
 * Passo 5: rascunho e memórias na conta. Decisão de qual versão vale, fila de
 * memórias e a migração (RLS + política da conta autorizada).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  agruparPendentes,
  decidirRascunho,
  idMemoria,
  lerEstadoRascunhoConta,
  memoriasDaConta,
  pendentesDasMemoriasLocais,
  separarIdMemoria,
  textoCanonico,
} from "../src/modules/ofertas/conta-ofertas.ts";
import { criarEscopoOfertas } from "../src/shared/armazenamento-ofertas.ts";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

function storage() {
  const dados = new Map<string, string>();
  return {
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, v),
    removeItem: (k: string) => void dados.delete(k),
  };
}

test("rascunho: a versão mais nova vale sozinha; se as duas mudaram, a pessoa escolhe", () => {
  const conta = { revisao: 3 };
  const caso = (
    temLocal: boolean,
    revisao: number | null,
    pendente: boolean,
    c = conta as typeof conta | null,
  ) => decidirRascunho({ temLocal, estado: { revisao, pendente }, conta: c });

  // Mesma base.
  assert.equal(caso(true, 3, false), "nada");
  assert.equal(caso(true, 3, true), "enviar-local");
  // Outro computador salvou depois.
  assert.equal(caso(true, 2, false), "usar-conta");
  assert.equal(caso(true, 2, true), "conflito");
  // Computador novo, sem rascunho: abre o da conta.
  assert.equal(caso(false, null, false), "usar-conta");
  // Planilha excluída aqui e a conta não mudou: apaga na conta.
  assert.equal(caso(false, 3, true), "enviar-local");
  assert.equal(caso(false, 2, true), "conflito");
  // Rascunho de antes desta mudança (nunca sincronizado) com conta já preenchida.
  assert.equal(caso(true, null, true), "conflito");
  // Conta vazia.
  assert.equal(caso(true, null, true, null), "enviar-local");
  assert.equal(caso(false, null, false, null), "nada");
  assert.equal(caso(true, 3, false, null), "limpar-local");
  assert.equal(caso(true, 3, true, null), "conflito");
});

test("rascunho: estado salvo e rascunho antigo contam como mudança ainda não enviada", () => {
  const escopo = criarEscopoOfertas("u1", storage(), storage());
  assert.deepEqual(lerEstadoRascunhoConta(escopo, true), { revisao: null, pendente: true });
  assert.deepEqual(lerEstadoRascunhoConta(escopo, false), { revisao: null, pendente: false });
  escopo.local.setItem("nodus:rascunho-conta", JSON.stringify({ revisao: 4, pendente: false }));
  assert.deepEqual(lerEstadoRascunhoConta(escopo, true), { revisao: 4, pendente: false });
  escopo.local.setItem("nodus:rascunho-conta", "{quebrado");
  assert.deepEqual(lerEstadoRascunhoConta(escopo, true), { revisao: null, pendente: true });
});

test("rascunho: comparação ignora a ordem das chaves que o banco devolve", () => {
  assert.equal(
    textoCanonico({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: "z" } }),
    textoCanonico({ a: { c: "z", d: [1, { x: 1, y: 2 }] }, b: 1 }),
  );
  assert.notEqual(textoCanonico({ a: [1, 2] }), textoCanonico({ a: [2, 1] }));
});

test("memórias: fila separa gravações e remoções; a conta recebe só o necessário", () => {
  assert.deepEqual(separarIdMemoria(idMemoria("imagem", "ARROZ|5KG")), ["imagem", "ARROZ|5KG"]);
  assert.equal(separarIdMemoria("outro|X"), null);
  const { gravar, apagar } = agruparPendentes({
    [idMemoria("imagem", "ARROZ")]: "https://a",
    [idMemoria("imagem", "FEIJAO")]: null,
    [idMemoria("revisao", "OLEO")]: true,
    [idMemoria("revisao", "SAL")]: null,
    [idMemoria("custo", "OLEO")]: ["s1"],
  });
  assert.deepEqual(gravar, [
    { kind: "imagem", offer_key: "ARROZ", value: "https://a" },
    { kind: "revisao", offer_key: "OLEO", value: true },
    { kind: "custo", offer_key: "OLEO", value: ["s1"] },
  ]);
  assert.deepEqual(Object.fromEntries(apagar), { imagem: ["FEIJAO"], revisao: ["SAL"] });
});

test("memórias: a conta vale, com o que ainda não subiu por cima", () => {
  const linhas = [
    { kind: "imagem" as const, offer_key: "ARROZ", value: "https://conta" },
    { kind: "revisao" as const, offer_key: "FEIJAO", value: true },
    { kind: "custo" as const, offer_key: "OLEO", value: ["s1", "s2"] },
  ];
  const memorias = memoriasDaConta(linhas, {
    [idMemoria("imagem", "ARROZ")]: "https://local",
    [idMemoria("revisao", "FEIJAO")]: null,
    [idMemoria("revisao", "SAL")]: true,
  });
  assert.deepEqual(memorias, {
    imagens: { ARROZ: "https://local" },
    revisoes: ["SAL"],
    custos: { OLEO: ["s1", "s2"] },
  });
  // Primeira subida: tudo o que este navegador lembra vira fila.
  assert.deepEqual(Object.keys(pendentesDasMemoriasLocais(memorias)).sort(), [
    idMemoria("custo", "OLEO"),
    idMemoria("imagem", "ARROZ"),
    idMemoria("revisao", "SAL"),
  ]);
});

test("migração: tabelas por usuário, RLS, conta autorizada, teto de tamanho e poda de 150 dias", async () => {
  const sql = await ler("supabase/migrations/20261214200000_rascunho_e_memorias_na_conta.sql");
  for (const tabela of ["offer_drafts", "offer_memories"]) {
    assert.match(sql, new RegExp(`alter table public\\.${tabela} enable row level security`));
    assert.match(
      sql,
      new RegExp(
        `create policy "Somente conta autorizada" on public\\.${tabela}\\s+as restrictive for all to authenticated`,
      ),
    );
    assert.match(
      sql,
      new RegExp(
        `on public\\.${tabela}\\s+for all to authenticated\\s+using \\(\\(select auth\\.uid\\(\\)\\) = user_id\\)`,
      ),
    );
  }
  assert.match(sql, /octet_length\(payload::text\) <= 2097152/);
  assert.match(sql, /p_dias integer default 150/);
  assert.doesNotMatch(sql, /to anon/);
  const conferencia = await ler("scripts/sql/aplicar-migracoes.sh");
  assert.match(conferencia, /testar-rls-rascunho\.sql/);
});

test("hook: memórias vão para a conta e o conflito aparece na tela", async () => {
  const hook = await ler("src/modules/ofertas/use-ofertas.ts");
  assert.match(hook, /enfileirarMemoria\(escopo, "imagem", chave, imagem \|\| null\)/);
  assert.match(hook, /enfileirarMemoria\(escopo, "revisao", chave/);
  assert.match(hook, /enfileirarMemoria\(escopo, "custo", chave/);
  assert.match(hook, /rascunhoConta\.mudou\(texto\)/);
  assert.match(hook, /rascunhoConta\.mudou\(null\)/);
  const tela = await ler("src/routes/_authenticated/ofertas.tsx");
  assert.match(tela, /<AvisoConflitoRascunho/);
  assert.match(tela, /Usar a versão da conta/);
  assert.match(tela, /Manter a desta tela/);
});
