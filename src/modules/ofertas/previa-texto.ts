/**
 * Prévia das ofertas digitadas em texto livre: lê o texto, cruza com o catálogo
 * pelo mesmo motor das planilhas e aplica os mesmos avisos da tabela, sem mexer
 * na lista atual. Só a confirmação do usuário põe as ofertas na lista, e é nela
 * que entram as memórias de revisão e de imagem.
 */
import type { Produto } from "@/modules/catalogo/catalogo";
import {
  interpretarTextoDeOfertas,
  type OfertaInterpretada,
} from "@/modules/planilhas/ingestao/interpretar-texto";
import { chaveBaseOferta } from "./codigos-oferta";
import { origemDigitada } from "./ofertas-digitadas";
import { motivosPendencia, NOTA_MINIMA, type MotivosPendencia } from "./pendencias";
import { situacaoPrecoClube, type SituacaoPrecoClube } from "./precos";
import { garantirIds, processarLinhasOfertasEmLotes, type Oferta } from "./processar-ofertas";

export interface OfertaDaPrevia {
  oferta: Oferta;
  pendencias: MotivosPendencia;
  clubeSemDesconto: SituacaoPrecoClube | null;
  /** Nome da oferta igual que já está na lista ou em outra linha do mesmo texto. */
  repetidaDe: string | null;
}

export interface LinhaDaPrevia {
  interpretada: OfertaInterpretada;
  /** Mais de uma quando o motor separa variantes; vazia quando a linha não foi lida. */
  ofertas: OfertaDaPrevia[];
  /** Por que a linha não pode entrar na lista, ou `null`. */
  bloqueio: string | null;
}

/**
 * Sem preço normal a exportação gravaria "Preço 0" sem avisar. A falta do preço
 * Clube não bloqueia aqui: a oferta entra em "Sem preço clube", que já impede a
 * exportação.
 */
export const BLOQUEIO_SEM_PRECO_NORMAL = "Informe o preço normal.";

function motivoDoBloqueio({ linha, motivos }: OfertaInterpretada): string | null {
  if (!linha) return motivos[0] ?? "Linha não lida.";
  return linha.OFERTA === null ? BLOQUEIO_SEM_PRECO_NORMAL : null;
}

export async function montarPreviaDoTexto(
  texto: string,
  catalogo: Produto[],
  listaAtual: readonly Pick<Oferta, "nome">[],
  signal?: AbortSignal,
): Promise<LinhaDaPrevia[]> {
  // O motor numera a origem a partir de "linha-0" em cada chamada. Sem um nome
  // próprio, "Manter agrupado" numa oferta digitada apagaria a da planilha.
  const lote = globalThis.crypto.randomUUID();
  const nomePorChave = new Map(listaAtual.map(({ nome }) => [chaveBaseOferta(nome), nome]));
  const previa: LinhaDaPrevia[] = [];
  for (const [indice, interpretada] of interpretarTextoDeOfertas(texto).entries()) {
    // Uma linha por vez: a prévia mostra o resultado de cada linha digitada, e
    // duas linhas iguais aparecem como repetidas em vez de virarem uma só.
    const cruzadas = interpretada.linha
      ? await processarLinhasOfertasEmLotes([interpretada.linha], catalogo, signal)
      : [];
    const ofertas = garantirIds(
      cruzadas.map((oferta) => ({ ...oferta, origemId: origemDigitada(lote, indice) })),
    ).map((oferta) => ({
      oferta,
      pendencias: motivosPendencia(oferta, NOTA_MINIMA),
      clubeSemDesconto: situacaoPrecoClube(oferta),
      repetidaDe: nomePorChave.get(chaveBaseOferta(oferta.nome)) ?? null,
    }));
    for (const { oferta } of ofertas) nomePorChave.set(chaveBaseOferta(oferta.nome), oferta.nome);
    previa.push({ interpretada, ofertas, bloqueio: motivoDoBloqueio(interpretada) });
  }
  return previa;
}
