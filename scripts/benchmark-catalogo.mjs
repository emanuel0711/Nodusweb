import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lerPlanilha } from "../src/modules/planilhas/planilha.ts";
import { linhaParaProdutos } from "../src/modules/catalogo/catalogo.ts";
import {
  processarLinhasOfertas,
  processarLinhasOfertasEmLotes,
} from "../src/modules/ofertas/processar-ofertas.ts";
import assert from "node:assert/strict";

const diretorio = process.argv[2];
if (!diretorio) throw new Error("Informe a pasta dos CSVs de teste.");
const catalogo = [];
const ofertas = [];
const inicio = performance.now();
let arquivos = 0;
for (const nome of readdirSync(diretorio)
  .filter((nome) => /\.csv$/i.test(nome))
  .sort()) {
  const linhas = await lerPlanilha(new File([readFileSync(join(diretorio, nome))], nome));
  const produtos = linhas.flatMap((linha) => linhaParaProdutos(linha, nome.replace(/\.csv$/i, "")));
  catalogo.push(...produtos.map((p, i) => ({ ...p, id: `${nome}:${i}` })));
  ofertas.push(
    ...produtos.slice(0, 2).map((p) => ({ DESCRICAO: p.description, VENDA: "10", CLUBE: "9" })),
  );
  arquivos++;
}
const leituraMs = performance.now() - inicio;
const medicoes = [];
for (let rodada = 0; rodada < 3; rodada++) {
  const comeco = performance.now();
  const resultado = processarLinhasOfertas(ofertas, catalogo);
  medicoes.push({ ms: Math.round(performance.now() - comeco), resultados: resultado.length });
}
let ticks = 0;
const timer = setInterval(() => {
  ticks++;
}, 10);
const inicioIncremental = performance.now();
let incremental;
try {
  incremental = await processarLinhasOfertasEmLotes(ofertas, catalogo);
} finally {
  clearInterval(timer);
}
const incrementalMs = Math.round(performance.now() - inicioIncremental);
assert.deepEqual(incremental, processarLinhasOfertas(ofertas, catalogo));
console.log(
  JSON.stringify(
    {
      arquivos,
      produtos: catalogo.length,
      ofertas: ofertas.length,
      leituraMs: Math.round(leituraMs),
      medicoes,
      incrementalMs,
      timersExecutadosDuranteMatching: ticks,
      resultadosIdenticos: true,
    },
    null,
    2,
  ),
);
