import type { Produto } from "@/modules/catalogo/catalogo";
import { codigoProduto } from "@/modules/ofertas/codigos-oferta";
import { urlImagemSegura } from "@/shared/url-imagem";

/**
 * "Usar no catálogo": a imagem escolhida numa oferta só vai para o cadastro do
 * produto quando a pessoa pede, produto por produto. Nada aqui roda sozinho.
 */

/** Origem gravada em image_candidates para imagens vindas de uma oferta. */
export const ORIGEM_IMAGEM_OFERTA = "manual_oferta";

export interface AlvoCatalogo {
  codigo: string;
  produtoId: string;
  descricao: string;
  imagemAtual: string | null;
  /** O produto já usa exatamente esta imagem: nada a fazer. */
  jaUsa: boolean;
}

/** Produtos do catálogo ligados aos códigos da oferta, na ordem dos códigos. */
export function alvosNoCatalogo(
  oferta: { codigos: string[]; porQuilo: boolean; imagem: string },
  catalogo: Produto[],
): AlvoCatalogo[] {
  const url = urlImagemSegura(oferta.imagem);
  const porCodigo = new Map<string, Produto>();
  for (const produto of catalogo) {
    const codigo = codigoProduto(produto, oferta.porQuilo);
    if (codigo && !porCodigo.has(codigo)) porCodigo.set(codigo, produto);
  }
  const vistos = new Set<string>();
  const alvos: AlvoCatalogo[] = [];
  for (const codigo of oferta.codigos) {
    const produto = porCodigo.get(codigo);
    // Vários EANs da mesma família apontam para um único cadastro.
    if (!produto || vistos.has(produto.id)) continue;
    vistos.add(produto.id);
    alvos.push({
      codigo,
      produtoId: produto.id,
      descricao: produto.description,
      imagemAtual: produto.image_url,
      jaUsa: Boolean(url) && produto.image_url === url,
    });
  }
  return alvos;
}

/** O botão só aparece com imagem http(s) válida e algum produto que ainda não a usa. */
export function podeUsarNoCatalogo(imagem: string, alvos: AlvoCatalogo[]): boolean {
  return Boolean(urlImagemSegura(imagem)) && alvos.some((alvo) => !alvo.jaUsa);
}

/** Primeiro produto que ainda não usa a imagem vem marcado; os demais, não. */
export function selecaoInicial(alvos: AlvoCatalogo[]): string[] {
  const primeiro = alvos.find((alvo) => !alvo.jaUsa);
  return primeiro ? [primeiro.produtoId] : [];
}

/** Estado do produto e do candidato antes da troca, para desfazer. */
export interface EstadoAnteriorProduto {
  produtoId: string;
  imageUrl: string | null;
  imageStatus: string;
  imageLastCheckedAt: string | null;
  /** Candidato com a mesma URL que já existia (null = foi criado agora). */
  candidatoAnterior: { id: string; status: string; reviewedAt: string | null } | null;
  /** Candidatos pendentes que a troca marcou como rejeitados. */
  pendentesRejeitados: string[];
}

export interface PlanoDesfazer {
  url: string;
  produtos: EstadoAnteriorProduto[];
}

export type OperacaoDesfazer =
  | {
      tipo: "produto";
      produtoId: string;
      dados: {
        image_url: string | null;
        image_status: string;
        image_last_checked_at: string | null;
      };
    }
  | { tipo: "remover_candidato"; produtoId: string; url: string }
  | { tipo: "restaurar_candidato"; id: string; status: string; reviewedAt: string | null }
  | { tipo: "reabrir_pendentes"; ids: string[] };

/** Passos para devolver cada produto (e seus candidatos) ao estado anterior. */
export function passosDesfazer(plano: PlanoDesfazer): OperacaoDesfazer[] {
  const passos: OperacaoDesfazer[] = [];
  for (const anterior of plano.produtos) {
    passos.push({
      tipo: "produto",
      produtoId: anterior.produtoId,
      dados: {
        image_url: anterior.imageUrl,
        image_status: anterior.imageStatus,
        image_last_checked_at: anterior.imageLastCheckedAt,
      },
    });
    passos.push(
      anterior.candidatoAnterior
        ? {
            tipo: "restaurar_candidato",
            id: anterior.candidatoAnterior.id,
            status: anterior.candidatoAnterior.status,
            reviewedAt: anterior.candidatoAnterior.reviewedAt,
          }
        : { tipo: "remover_candidato", produtoId: anterior.produtoId, url: plano.url },
    );
    if (anterior.pendentesRejeitados.length) {
      passos.push({ tipo: "reabrir_pendentes", ids: anterior.pendentesRejeitados });
    }
  }
  return passos;
}
