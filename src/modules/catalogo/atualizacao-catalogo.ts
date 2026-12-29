/**
 * Atualização do catálogo carregado: compara o resumo por categoria com o da
 * cópia guardada e baixa só as categorias que mudaram.
 */
import { TAMANHO_PAGINA } from "@/shared/paginacao";
import type { Produto } from "./catalogo";
import type { ResumoCategoria } from "./resumo-categorias";

export interface CopiaCatalogo {
  produtos: Produto[];
  /**
   * Assinatura de cada categoria presente. `null` quando os produtos baixados
   * não correspondem ao resumo (houve gravação durante a carga): a categoria é
   * recarregada na próxima conferência.
   */
  assinaturas: Map<string | null, string | null>;
}

export interface FontesCatalogo {
  carregarResumo(): Promise<ResumoCategoria[]>;
  carregarTudo(): Promise<Produto[]>;
  carregarCategoria(categoria: string | null): Promise<Produto[]>;
}

/** Categorias recarregadas ao mesmo tempo. */
const CATEGORIAS_PARALELAS = 4;

/**
 * Troca no catálogo carregado os produtos de uma categoria pela versão
 * recarregada do servidor, sem baixar as outras categorias de novo.
 */
export function trocarCategoria(
  existentes: Produto[],
  categoria: string | null,
  novos: Produto[],
): Produto[] {
  const ids = new Set(novos.map((produto) => produto.id));
  return existentes
    .filter((produto) => produto.category !== categoria && !ids.has(produto.id))
    .concat(novos);
}

const somarTotais = (resumo: ResumoCategoria[]) =>
  resumo.reduce((soma, { total }) => soma + total, 0);

/** Recarregar por categoria só vale a pena com menos linhas e sem mais pedidos. */
function compensaRecarregarTudo(alteradas: ResumoCategoria[], resumo: ResumoCategoria[]): boolean {
  const total = somarTotais(resumo);
  const pedidosPorCategoria = alteradas.reduce(
    (soma, categoria) => soma + Math.ceil(categoria.total / TAMANHO_PAGINA),
    0,
  );
  return (
    somarTotais(alteradas) > total / 2 || pedidosPorCategoria > Math.ceil(total / TAMANHO_PAGINA)
  );
}

/** Guarda os produtos com o resumo pedido antes deles, conferindo os totais. */
function montarCopia(produtos: Produto[], resumo: ResumoCategoria[]): CopiaCatalogo {
  // Um produto com vários EANs ocupa várias posições: conta uma vez por id.
  const idsPorCategoria = new Map<string | null, Set<string>>();
  for (const { category, id } of produtos) {
    const ids = idsPorCategoria.get(category);
    if (ids) ids.add(id);
    else idsPorCategoria.set(category, new Set([id]));
  }
  const assinaturas: CopiaCatalogo["assinaturas"] = new Map(
    [...idsPorCategoria.keys()].map((categoria) => [categoria, null]),
  );
  for (const { categoria, total, assinatura } of resumo)
    assinaturas.set(
      categoria,
      (idsPorCategoria.get(categoria)?.size ?? 0) === total ? assinatura : null,
    );
  return { produtos, assinaturas };
}

/** Mesma ordem da carga completa (id do banco); os EANs de um produto não se movem. */
function ordenarPorId(produtos: Produto[]): Produto[] {
  return produtos.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Devolve a própria `base` quando nada mudou. O resumo vem sempre antes dos
 * produtos: uma gravação no meio da carga deixa a assinatura guardada velha e
 * a próxima conferência recarrega a categoria.
 */
export async function atualizarCatalogo(
  base: CopiaCatalogo | null,
  fontes: FontesCatalogo,
): Promise<CopiaCatalogo> {
  const resumo = await fontes.carregarResumo();
  if (!base) return montarCopia(await fontes.carregarTudo(), resumo);

  const alteradas = resumo.filter(
    ({ categoria, assinatura }) => base.assinaturas.get(categoria) !== assinatura,
  );
  if (!alteradas.length && base.assinaturas.size === resumo.length) return base;
  if (compensaRecarregarTudo(alteradas, resumo))
    return montarCopia(await fontes.carregarTudo(), resumo);

  const recarregadas: Array<{ categoria: string | null; produtos: Produto[] }> = [];
  for (let i = 0; i < alteradas.length; i += CATEGORIAS_PARALELAS)
    recarregadas.push(
      ...(await Promise.all(
        alteradas.slice(i, i + CATEGORIAS_PARALELAS).map(async ({ categoria }) => ({
          categoria,
          produtos: await fontes.carregarCategoria(categoria),
        })),
      )),
    );

  const existentes = new Set(resumo.map(({ categoria }) => categoria));
  const produtos = recarregadas.reduce(
    (atual, { categoria, produtos: novos }) => trocarCategoria(atual, categoria, novos),
    base.produtos.filter((produto) => existentes.has(produto.category)),
  );
  return montarCopia(ordenarPorId(produtos), resumo);
}
