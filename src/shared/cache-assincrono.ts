/** Cache curto que impede uma carga invalidada de substituir dados mais novos. */
export function criarCacheAssincrono<T>(buscar: () => Promise<T>, duracaoMs: number) {
  let versao = 0;
  let valor: { dados: T; carregadoEm: number } | null = null;
  let pendente: Promise<T> | null = null;
  return {
    invalidar() {
      versao++;
      valor = null;
      pendente = null;
    },
    carregar(): Promise<T> {
      if (valor && Date.now() - valor.carregadoEm < duracaoMs) return Promise.resolve(valor.dados);
      if (pendente) return pendente;
      const inicio = versao;
      pendente = buscar()
        .then((dados) => {
          if (inicio === versao) valor = { dados, carregadoEm: Date.now() };
          return dados;
        })
        .finally(() => {
          if (inicio === versao) pendente = null;
        });
      return pendente;
    },
  };
}
