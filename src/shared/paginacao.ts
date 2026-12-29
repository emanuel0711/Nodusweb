/**
 * Lê uma tabela inteira do Supabase em páginas.
 *
 * O PostgREST devolve no máximo "Max rows" linhas por pedido, e esse limite
 * pode ficar abaixo do tamanho pedido. Por isso o tamanho real da página é o
 * que o primeiro pedido trouxe, e uma página curta nunca encerra a carga
 * antes do total contado pelo servidor. As páginas seguintes saem em
 * paralelo, e o resultado mantém a ordem do servidor.
 */
export interface PedidoPagina {
  inicio: number;
  /** Índice da última linha pedida, inclusivo, como em `.range()`. */
  fim: number;
  /** Só o primeiro pedido conta as linhas (count: "exact"). */
  contar: boolean;
}

export interface RespostaPagina<T> {
  dados: T[];
  /** Total de linhas da consulta, quando `contar` foi pedido e o servidor respondeu. */
  total: number | null;
}

/** Linhas pedidas por página. */
export const TAMANHO_PAGINA = 1000;

export async function carregarEmPaginas<T>(
  buscar: (pedido: PedidoPagina) => Promise<RespostaPagina<T>>,
  { tamanho = TAMANHO_PAGINA, paralelas = 4 }: { tamanho?: number; paralelas?: number } = {},
): Promise<T[]> {
  const primeira = await buscar({ inicio: 0, fim: tamanho - 1, contar: true });
  const passo = primeira.dados.length;
  if (!passo) return [];
  const total = primeira.total;

  // Sem contagem: segue em sequência até uma página menor que a primeira.
  if (total === null) {
    const todos = [...primeira.dados];
    for (let inicio = passo; ; inicio += passo) {
      const { dados } = await buscar({ inicio, fim: inicio + passo - 1, contar: false });
      todos.push(...dados);
      if (dados.length < passo) return todos;
    }
  }

  const inicios: number[] = [];
  for (let inicio = passo; inicio < total; inicio += passo) inicios.push(inicio);
  const paginas: T[][] = new Array(inicios.length);
  let proxima = 0;

  // Uma página que veio curta (limite menor no meio da carga) é completada
  // antes de seguir; uma página vazia significa que a tabela encolheu.
  async function lerJanela(inicio: number, fim: number) {
    const linhas: T[] = [];
    while (inicio + linhas.length <= fim) {
      const de = inicio + linhas.length;
      const { dados } = await buscar({ inicio: de, fim, contar: false });
      if (!dados.length) break;
      linhas.push(...dados);
    }
    return linhas;
  }

  async function trabalhar() {
    while (proxima < inicios.length) {
      const indice = proxima++;
      const inicio = inicios[indice]!;
      paginas[indice] = await lerJanela(inicio, Math.min(inicio + passo, total!) - 1);
    }
  }

  await Promise.all(Array.from({ length: Math.min(paralelas, inicios.length) }, () => trabalhar()));
  return primeira.dados.concat(...paginas);
}
