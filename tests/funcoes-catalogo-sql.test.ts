/**
 * Funções de leitura do catálogo no banco (auditoria de 28/12/2026, M9 a M11).
 * Aqui só a forma da migração: o comportamento é testado num Postgres de
 * verdade por scripts/sql/testar-funcoes-catalogo.sql, na CI.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { COLUNAS_PRODUTO } from "../src/modules/catalogo/catalogo";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");
const migracao = await ler("supabase/migrations/20261229190000_resumo_e_conflitos_do_catalogo.sql");
const sql = migracao.replace(/--.*$/gm, "");
const FUNCOES = ["resumo_categorias_catalogo", "conflitos_catalogo"];

function definicao(funcao: string): string {
  const inicio = sql.indexOf(`create or replace function public.${funcao}()`);
  assert.notEqual(inicio, -1, `${funcao} não encontrada`);
  return sql.slice(inicio, sql.indexOf("$$;", inicio));
}

test("as duas funções respeitam o RLS e só leem o catálogo de quem chama", () => {
  for (const funcao of FUNCOES) {
    const corpo = definicao(funcao);
    assert.match(corpo, /\bstable\b/);
    assert.match(corpo, /\bsecurity invoker\b/);
    assert.match(corpo, /set search_path = ''/);
    assert.match(corpo, /where p\.user_id = \(select auth\.uid\(\)\)/);
  }
  assert.doesNotMatch(sql, /security definer/i);
});

test("só authenticated executa: public e anon perdem a permissão", () => {
  for (const funcao of FUNCOES) {
    assert.ok(sql.includes(`revoke all on function public.${funcao}() from public;`));
    assert.ok(sql.includes(`revoke execute on function public.${funcao}() from anon;`));
  }
  assert.deepEqual(
    [...sql.matchAll(/\bgrant\b[^;]*;/g)].map(([comando]) => comando),
    FUNCOES.map((funcao) => `grant execute on function public.${funcao}() to authenticated;`),
  );
});

test("a migração só cria as duas funções: não muda dados, tabelas nem políticas", () => {
  assert.equal(sql.match(/\bcreate\b/gi)?.length, 2);
  assert.doesNotMatch(sql, /\b(drop|alter|truncate|delete|update|insert|policy|trigger|index)\b/i);
});

test("a assinatura cobre todas as colunas que o app carrega", () => {
  const corpo = definicao("resumo_categorias_catalogo");
  const linha = corpo.slice(corpo.indexOf("row("), corpo.indexOf(")::text,"));
  const cobertas = [...linha.matchAll(/\bp\.(\w+)/g)].map(([, coluna]) => coluna);
  assert.deepEqual(cobertas.sort(), COLUNAS_PRODUTO.split(", ").sort());
  // O texto de timestamptz muda com o fuso da sessão.
  for (const data of ["updated_at", "stock_updated_at"])
    assert.ok(linha.includes(`extract(epoch from p.${data})`));
});

test("a CI roda o teste das funções no banco limpo", async () => {
  assert.ok(
    (await ler("scripts/sql/aplicar-migracoes.sh")).includes("testar-funcoes-catalogo.sql"),
  );
});
