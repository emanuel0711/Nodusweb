import { supabase } from "@/integrations/supabase/client";
import { carregarEmPaginas } from "@/shared/paginacao";

/** Uma linha por categoria do catálogo; a categoria nula também tem a sua. */
export interface ResumoCategoria {
  categoria: string | null;
  total: number;
  /** Texto opaco: muda quando qualquer dado carregado da categoria muda. */
  assinatura: string;
}

export function carregarResumoCategorias(): Promise<ResumoCategoria[]> {
  return carregarEmPaginas<ResumoCategoria>(async ({ inicio, fim, contar }) => {
    // Leitura por GET: o cliente tenta de novo quando a rede falha.
    const { data, error, count } = await supabase
      .rpc("resumo_categorias_catalogo", undefined, {
        get: true,
        ...(contar ? { count: "exact" } : {}),
      })
      .order("categoria")
      .range(inicio, fim);
    if (error) throw error;
    return { dados: data ?? [], total: count };
  });
}
