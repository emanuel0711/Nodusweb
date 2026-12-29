/**
 * Cache curto que impede uma carga invalidada de substituir dados mais novos.
 * Quem busca recebe a última cópia guardada (mesmo vencida) e pode devolvê-la
 * se nada mudou: a validade é renovada sem trocar a referência.
 */
export function criarCacheAssincrono<T>(
  buscar: (anterior: T | null) => Promise<T>,
  duracaoMs: number,
) {
  let versao = 0;
  let valor: { dados: T; carregadoEm: number } | null = null;
  let conferir = false;
  let pendente: Promise<T> | null = null;

  /** A próxima leitura busca de novo; a carga em andamento não vira a cópia. */
  function invalidar() {
    versao++;
    conferir = true;
    pendente = null;
  }

  return {
    invalidar,
    /** Como `invalidar`, mas sem deixar cópia para comparar (outra conta). */
    limpar() {
      invalidar();
      valor = null;
    },
    carregar(): Promise<T> {
      if (valor && !conferir && Date.now() - valor.carregadoEm < duracaoMs)
        return Promise.resolve(valor.dados);
      if (pendente) return pendente;
      const inicio = versao;
      pendente = buscar(valor?.dados ?? null)
        .then((dados) => {
          if (inicio === versao) {
            valor = { dados, carregadoEm: Date.now() };
            conferir = false;
          }
          return dados;
        })
        .finally(() => {
          if (inicio === versao) pendente = null;
        });
      return pendente;
    },
  };
}
