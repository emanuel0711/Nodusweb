/** Cadastros da mesma categoria e descrição com dados diferentes. */
import { supabase } from "@/integrations/supabase/client";
import { carregarEmPaginas } from "@/shared/paginacao";
import { normalizarTexto } from "@/shared/texto";
import { COLUNAS_PRODUTO, type Produto } from "./catalogo";

export interface ConflitoCatalogo {
  chave: string;
  description: string;
  category: string | null;
  produtos: Produto[];
}

/**
 * Agrupa por categoria e descrição normalizada e mantém os grupos com código,
 * unidade, preço, custo ou estoque diferentes. Recebe os produtos ordenados
 * por descrição e id; a ordem dos grupos segue a deles.
 */
export function agruparConflitos(cadastros: Produto[]): ConflitoCatalogo[] {
  const grupos = new Map<string, Produto[]>();
  for (const produto of cadastros) {
    const chave = `${produto.category ?? ""}\u0000${normalizarTexto(produto.description)}`;
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(produto);
    else grupos.set(chave, [produto]);
  }
  return [...grupos.entries()]
    .filter(([, produtos]) => {
      if (produtos.length < 2) return false;
      const dados = new Set(
        produtos.map((produto) =>
          JSON.stringify([
            produto.internal_code,
            produto.unit,
            produto.unit_price,
            produto.cost,
            produto.stock_quantity,
          ]),
        ),
      );
      return dados.size > 1;
    })
    .map(([chave, produtos]) => ({
      chave,
      description: produtos[0]!.description,
      category: produtos[0]!.category,
      produtos,
    }));
}

/**
 * O banco devolve só os grupos candidatos, com uma normalização que pode juntar
 * descrições demais; `agruparConflitos` decide o que é conflito.
 */
export async function carregarConflitosCatalogo(): Promise<ConflitoCatalogo[]> {
  const candidatos = await carregarEmPaginas<Produto>(async ({ inicio, fim, contar }) => {
    // Leitura por GET: o cliente tenta de novo quando a rede falha.
    const { data, error, count } = await supabase
      .rpc("conflitos_catalogo", undefined, {
        get: true,
        ...(contar ? { count: "exact" } : {}),
      })
      .select(COLUNAS_PRODUTO)
      .order("description")
      .order("id")
      .range(inicio, fim);
    if (error) throw error;
    return { dados: (data ?? []) as unknown as Produto[], total: count };
  });
  return agruparConflitos(candidatos);
}
