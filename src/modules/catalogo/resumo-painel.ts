interface Contagem {
  count: number | null;
  error: { message: string } | null;
}

/** Erro de consulta não representa um catálogo vazio. */
export function resumirPainel<T>(
  products: Contagem,
  withImage: Contagem,
  runs: Contagem,
  recent: { data: T[] | null; error: { message: string } | null },
) {
  for (const resultado of [products, withImage, runs, recent]) {
    if (resultado.error) throw new Error(resultado.error.message);
  }
  return {
    totalProducts: products.count ?? 0,
    withImage: withImage.count ?? 0,
    runsThisWeek: runs.count ?? 0,
    recent: recent.data ?? [],
  };
}
