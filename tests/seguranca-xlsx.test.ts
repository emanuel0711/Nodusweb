/**
 * A SheetJS parou de publicar o `xlsx` no npm na 0.18.5, que tem prototype
 * pollution (CVE-2023-30533) e ReDoS (CVE-2024-22363). O pacote vem da CDN
 * oficial; este teste impede que alguém volte para a versão do npm.
 */
import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";

function versaoComoNumeros(versao: string): number[] {
  return versao.split(".").map((parte) => Number.parseInt(parte, 10) || 0);
}

function versaoMenorQue(a: string, b: string): boolean {
  const [x, y] = [versaoComoNumeros(a), versaoComoNumeros(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  }
  return false;
}

test("xlsx instalado já tem as correções das CVEs (>= 0.20.2)", () => {
  assert.ok(!versaoMenorQue(XLSX.version, "0.20.2"), `xlsx ${XLSX.version} é vulnerável`);
});

test("cabeçalho __proto__ em planilha não polui Object.prototype", () => {
  const aba = XLSX.utils.aoa_to_sheet([
    ["__proto__", "constructor", "nome"],
    ['{"poluido":true}', "x", "Banana"],
  ]);
  const linhas = XLSX.utils.sheet_to_json<Record<string, unknown>>(aba);
  assert.equal(linhas.length, 1);
  assert.equal((Object.prototype as Record<string, unknown>).poluido, undefined);
  assert.equal(({} as Record<string, unknown>).poluido, undefined);
});
