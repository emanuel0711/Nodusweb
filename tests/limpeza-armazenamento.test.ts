/**
 * Limpeza do histórico do pg_cron (revisão de armazenamento, 14/12/2026).
 * A memória de códigos das ofertas e as demais tabelas do app não mudam.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

test("migração agenda só a limpeza do histórico do pg_cron, com 14 dias", async () => {
  const sql = await ler("supabase/migrations/20261214210000_limpar_logs_do_cron.sql");
  assert.match(sql, /if exists \(select 1 from pg_extension where extname = 'pg_cron'\)/);
  assert.match(sql, /cron\.schedule\(\s*'limpar-logs-do-cron',\s*'17 3 \* \* \*'/);
  assert.match(
    sql,
    /delete from cron\.job_run_details where end_time < now\(\) - interval '14 days'/,
  );
  // Só comentários citam as tabelas do app: nenhum comando as toca.
  const comandos = sql
    .split("\n")
    .filter((linha) => !linha.trim().startsWith("--"))
    .join("\n");
  assert.doesNotMatch(comandos, /offer_match_memory|public\.|private\.|policy|grant|revoke/i);
});

test("relatório de armazenamento é só leitura", async () => {
  const sql = (await ler("scripts/sql/relatorio-armazenamento.sql"))
    .split("\n")
    .filter((linha) => !linha.trim().startsWith("--"))
    .join("\n");
  assert.doesNotMatch(sql, /\b(delete|update|insert|drop|alter|truncate|create|grant|revoke)\b/i);
  assert.match(sql, /from public\.offer_match_memory/);
});
