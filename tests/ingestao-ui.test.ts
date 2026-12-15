/** Ligação da ingestão com a tela: diálogo sob demanda, padrão sem clique a mais. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

test("o diálogo de mapeamento é carregado só quando é preciso", async () => {
  const pagina = await ler("src/routes/_authenticated/ofertas.tsx");
  assert.match(pagina, /lazy\(\(\) => import\("@\/components\/MapeamentoColunasDialog"\)\)/);
  assert.doesNotMatch(pagina, /import MapeamentoColunasDialog/);
  assert.match(pagina, /oferta\.pedidoMapeamento \?/);
});

test("processar só abre o diálogo quando a detecção não reconhece o layout", async () => {
  const hook = await ler("src/modules/ofertas/use-ofertas.ts");
  const resolver = hook.match(/async function resolverLinhas[\s\S]*?\n {2}\}\n/)?.[0] ?? "";
  assert.match(resolver, /deteccao\?\.tipo === "padrao"\) return \{ linhas: leitura\.linhas \}/);
  const antesDoDialogo = resolver.slice(0, resolver.indexOf("pedirMapeamento("));
  for (const tipo of ["padrao", "perfil", "automatico"])
    assert.match(antesDoDialogo, new RegExp(`tipo === "${tipo}"\\) *\\n? *return`));
});

test("cancelar o diálogo não grava histórico nem troca as ofertas", async () => {
  const hook = await ler("src/modules/ofertas/use-ofertas.ts");
  const processar = hook.slice(hook.indexOf("async function processar("));
  const cancelado = processar.indexOf("if (!resolvidas)");
  assert.ok(cancelado > 0);
  assert.ok(cancelado < processar.indexOf("setOfertas(finais)"));
  assert.ok(cancelado < processar.indexOf('from("offer_runs")'));
});

test("diálogo: confirmar exige nome e preço Clube; fechar cancela", async () => {
  const dialogo = await ler("src/components/MapeamentoColunasDialog.tsx");
  assert.match(dialogo, /disabled=\{Boolean\(erro\)\}/);
  assert.match(dialogo, /onOpenChange=\{\(aberto\) => !aberto && responder\(null\)\}/);
  assert.match(dialogo, /Nome do produto \*/);
  assert.match(dialogo, /Preço Clube \*/);
});

test("diálogo: oferece texto com preços e avisa as células fora do formato", async () => {
  const dialogo = await ler("src/components/MapeamentoColunasDialog.tsx");
  assert.match(dialogo, /textoComPrecos: "Texto com preços/);
  assert.match(dialogo, /contarTextosSemPreco\(leitura, mapeamento\)/);
});

test("processar avisa quantas linhas ficaram com preço que não foi lido", async () => {
  const hook = await ler("src/modules/ofertas/use-ofertas.ts");
  assert.match(hook, /contarPrecosIlegiveis\(linhas\) \+ textosSemPreco/);
  assert.match(hook, /linhas têm preço que não consegui ler/);
});
