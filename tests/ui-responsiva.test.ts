import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const ler = (caminho: string) => readFile(new URL(`../${caminho}`, import.meta.url), "utf8");

test("tabela de ofertas omite preço clube e confiança, com nove colunas", async () => {
  const pagina = await ler("src/routes/_authenticated/ofertas.tsx");
  const cabecalho = pagina.match(/<TableHeader>[\s\S]*?<\/TableHeader>/)?.[0] ?? "";

  assert.equal(cabecalho.includes("Preço clube"), false);
  assert.equal((cabecalho.match(/<TableHead(?:>|\s)/g) ?? []).length, 9);
  assert.match(pagina, /<TableCell colSpan=\{9\}/);
});

test("exclusão de oferta preserva a página atual enquanto ela existir", async () => {
  const pagina = await ler("src/routes/_authenticated/ofertas.tsx");

  assert.match(pagina, /setPagina\(1\);\s*\}, \[filtroPendencia\]\);/);
  assert.doesNotMatch(pagina, /\[filtroPendencia, ofertas\.length\]/);
  assert.match(pagina, /if \(pagina > totalPaginas\) setPagina\(totalPaginas\)/);
});

test("tabela cabe no desktop e preserva rolagem legível no celular", async () => {
  const [ajustes, estilos] = await Promise.all([
    ler("src/app-overrides.css"),
    ler("src/styles.css"),
  ]);

  assert.match(ajustes, /@media \(min-width: 901px\)[\s\S]*?\.offers-table-wrap \.offers-table/);
  assert.match(ajustes, /\.offers-table-wrap \.offers-table[\s\S]*?min-width: 0 !important/);
  assert.match(estilos, /\.offers-table-wrap table \{[\s\S]*?min-width: 1280px/);

  // Larguras para as nove colunas atuais: a lixeira (9ª) só tem a largura do botão.
  assert.doesNotMatch(ajustes, /\.offers-table th:nth-child\(10\)/);
  assert.match(
    ajustes,
    /\.offers-table td:nth-child\(9\) \{\s*width: 56px;\s*min-width: 56px !important;/,
  );
});

test("modais móveis ficam acima da navegação e com altura limitada", async () => {
  const estilos = await ler("src/app-overrides.css");

  assert.match(estilos, /\[data-slot="dialog-overlay"\] \{[\s\S]*?z-index: 120 !important/);
  assert.match(estilos, /\[data-slot="dialog-content"\] \{[\s\S]*?z-index: 121 !important/);
  assert.match(estilos, /max-height: 78dvh !important/);
});

test("perfil móvel mantém saída e setores do catálogo usam modal", async () => {
  const [shell, catalogo] = await Promise.all([
    ler("src/components/AppShell.tsx"),
    ler("src/routes/_authenticated/catalogo.tsx"),
  ]);

  assert.match(shell, /app-profile-actions[\s\S]*?handleSignOut\(\)[\s\S]*?Sair/);
  assert.match(catalogo, /catalog-files-mobile-trigger/);
  assert.match(catalogo, /<DialogTitle>Arquivos importados<\/DialogTitle>/);
});
