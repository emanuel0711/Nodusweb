import { candidatoElegivelAprovacaoAutomatica } from "./identidade-imagem";
import type { DiagnosticoIdentidadeImagem } from "./identidade-imagem";
import { emQuarentena } from "./score-imagem";

/**
 * Menor lado exigido para aprovar sozinho. Imagens entre 160 px e este valor
 * continuam como candidatas para revisão manual.
 */
export const LADO_MINIMO_APROVACAO_AUTOMATICA = 300;

type CandidatoAprovavel = {
  url: string;
  score: number;
  eanExato: boolean;
  width: number;
  height: number;
  identidade?: DiagnosticoIdentidadeImagem;
  /** Rótulos da pontuação; dizem se o candidato está em quarentena. */
  scoreDetails?: unknown;
};

/** Score, identidade (ou EAN exato) e resolução suficientes para aprovar sozinho. */
export function aprovavelAutomaticamente(
  candidato: CandidatoAprovavel,
  pontuacaoMinima: number,
): boolean {
  if (Math.min(candidato.width ?? 0, candidato.height ?? 0) < LADO_MINIMO_APROVACAO_AUTOMATICA) {
    return false;
  }
  return candidatoElegivelAprovacaoAutomatica(candidato, pontuacaoMinima);
}

/**
 * Primeiro candidato (na ordem recebida) que pode ser aprovado sozinho,
 * ignorando endereços que alguém já rejeitou para este produto.
 */
export function escolherAprovacaoAutomatica<T extends CandidatoAprovavel>(
  candidatos: readonly T[],
  pontuacaoMinima: number,
  urlsRejeitadas: ReadonlySet<string> = new Set(),
): T | undefined {
  return candidatos.find(
    (candidato) =>
      !urlsRejeitadas.has(candidato.url) && aprovavelAutomaticamente(candidato, pontuacaoMinima),
  );
}

/**
 * Produtos pesquisados ao mesmo tempo pela fila do navegador. Cada busca já
 * baixa vários candidatos; acima disso o Zaffari passa a responder 429
 * (auditoria 14/12/2026).
 */
export const CONCORRENCIA_FILA_IMAGENS = 4;

export type DecisaoBusca<T> =
  | { tipo: "aprovar"; candidato: T }
  | { tipo: "revisar" }
  | { tipo: "tentar_depois" }
  | { tipo: "quarentena" }
  | { tipo: "sem_resultado" };

/**
 * O que a fila faz com o resultado de uma busca:
 * - aprovar: há candidato aprovável e não rejeitado antes;
 * - revisar: sobra candidato não rejeitado e fora da quarentena, nenhum aprovável sozinho;
 * - tentar_depois: nada para revisar e algum site teve falha temporária;
 * - quarentena: só sobraram candidatos descartados automaticamente;
 * - sem_resultado: nenhum candidato novo e nenhuma falha temporária.
 *
 * `urlsRestauradas`: a pessoa tirou da quarentena e ainda não decidiu. Continuam
 * salvas, então o produto segue em revisão mesmo que a busca não as ache de novo.
 */
export function decidirResultadoBusca<T extends CandidatoAprovavel>(
  candidatos: readonly T[],
  falhaTransitoria: boolean,
  pontuacaoMinima: number,
  urlsRejeitadas: ReadonlySet<string> = new Set(),
  urlsRestauradas: ReadonlySet<string> = new Set(),
): DecisaoBusca<T> {
  const candidato = escolherAprovacaoAutomatica(candidatos, pontuacaoMinima, urlsRejeitadas);
  if (candidato) return { tipo: "aprovar", candidato };
  // Só candidatos já rejeitados não geram revisão: o produto ficaria em
  // "pending_approval" sem nada para revisar.
  const novos = candidatos.filter((item) => !urlsRejeitadas.has(item.url));
  const paraRevisar =
    urlsRestauradas.size > 0 || novos.some((item) => !emQuarentena(item.scoreDetails));
  // Com algo para revisar, a falha temporária de outro pedido não joga fora o
  // que foi achado: vai para revisão. Só sem nada útil o produto volta para a fila.
  if (paraRevisar) return { tipo: "revisar" };
  if (falhaTransitoria) return { tipo: "tentar_depois" };
  return novos.length ? { tipo: "quarentena" } : { tipo: "sem_resultado" };
}
