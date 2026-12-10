/**
 * Políticas de linha com `auth.uid()` calculado uma vez por consulta
 * (auditoria de 10/12/2026, PR 6). A regra de acesso é a mesma; a migração
 * só troca `auth.uid()` por `(select auth.uid())` nas três políticas que
 * ainda recalculavam o usuário a cada linha.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migracao = await readFile(
  new URL("../supabase/migrations/20261210200000_rls_auth_uid_uma_vez.sql", import.meta.url),
  "utf8",
);
const sql = migracao.replace(/--.*$/gm, "");

test("as três políticas por dono passam a ler o usuário uma vez", () => {
  for (const [politica, tabela] of [
    ["Users manage own products", "public.products"],
    ["Users manage own offer runs", "public.offer_runs"],
    ["Users manage own image candidates", "public.image_candidates"],
  ])
    assert.match(sql, new RegExp(`alter policy "${politica}" on ${tabela.replace(".", "\\.")}`));
  assert.equal(sql.match(/auth\.uid\(\)/g)?.length, sql.match(/\(select auth\.uid\(\)\)/g)?.length);
});

test("a migração só ajusta políticas: não cria, apaga nem libera nada", () => {
  assert.doesNotMatch(sql, /\b(create|drop|grant|revoke|disable|truncate|delete|update|insert)\b/i);
  // Candidatos de imagem continuam exigindo um produto do mesmo dono.
  assert.match(sql, /p\.user_id = \(select auth\.uid\(\)\)/);
});
