import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

test("loading compartilhado comunica o estado para leitores de tela", async () => {
  const componente = await ler("src/components/LoadingState.tsx");

  assert.match(componente, /role="status"/);
  assert.match(componente, /aria-live="polite"/);
  assert.match(componente, /aria-busy="true"/);
});

test("tela inteira usa a carga líquida e os demais loadings mantêm o spinner", async () => {
  const componente = await ler("src/components/LoadingState.tsx");

  assert.match(componente, /telaCheia \? \(\s*<LiquidLoader \/>\s*\) : \([\s\S]*?<Loader2/);
  assert.match(componente, /function PageLoading[\s\S]*?<EstadoDeCarga telaCheia/);
  assert.match(
    componente,
    /function LoadingState\([^)]*\) \{\s*return <EstadoDeCarga \{\.\.\.props\} \/>/,
  );
});

test("script de tema inicial lê a mesma chave que o AppShell grava", async () => {
  const [script, appShell] = await Promise.all([
    ler("public/tema-inicial.js"),
    ler("src/components/AppShell.tsx"),
  ]);
  const chave = appShell.match(/THEME_STORAGE_KEY = "([^"]+)"/)?.[1];

  assert.ok(chave);
  assert.ok(script.includes(`localStorage.getItem("${chave}")`));
});

test("sessão tem loading antes de exibir o login ou páginas protegidas", async () => {
  const [inicio, autenticacao, protegida] = await Promise.all([
    ler("src/routes/index.tsx"),
    ler("src/routes/auth.tsx"),
    ler("src/routes/_authenticated/route.tsx"),
  ]);

  // A raiz não tem mais página pública: só redireciona para o login.
  assert.match(inicio, /redirect\(\{ to: "\/auth"/);
  assert.match(autenticacao, /verificandoSessao[\s\S]*?<PageLoading/);
  assert.match(protegida, /pendingComponent:[\s\S]*?<PageLoading/);
});

test("catálogo diferencia primeira carga de atualização dos resultados", async () => {
  const [hook, pagina] = await Promise.all([
    ler("src/modules/catalogo/use-catalogo.ts"),
    ler("src/routes/_authenticated/catalogo.tsx"),
  ]);

  assert.match(hook, /carregandoProdutos: produtos\.isLoading/);
  assert.match(hook, /atualizandoProdutos: produtos\.isFetching && !produtos\.isLoading/);
  assert.match(pagina, /title="Carregando produtos"/);
  assert.match(pagina, /title="Atualizando resultados"/);
});

test("processamento de ofertas substitui o estado vazio por retorno de progresso", async () => {
  const pagina = await ler("src/routes/_authenticated/ofertas.tsx");

  assert.match(pagina, /oferta\.processando[\s\S]*?title="Processando a planilha"/);
  assert.match(pagina, /!oferta\.processando && oferta\.ofertas\.length/);
  assert.match(pagina, /!oferta\.processando \? \([\s\S]*?<EmptyState/);
});
