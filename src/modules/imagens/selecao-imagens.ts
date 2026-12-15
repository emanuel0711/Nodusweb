import { SEM_CATEGORIA, TODAS } from "@/modules/catalogo/catalogo";

export function rotuloCategoria(categoria: string): string {
  return categoria === TODAS
    ? "Todas as categorias"
    : categoria === SEM_CATEGORIA
      ? "Sem categoria"
      : categoria;
}

/** "BEBIDAS · busca “lata”": a seleção que "Buscar imagens" vai usar. */
export function descreverSelecao(categoria: string, busca: string): string {
  const termo = busca.trim();
  return termo ? `${rotuloCategoria(categoria)} · busca “${termo}”` : rotuloCategoria(categoria);
}
