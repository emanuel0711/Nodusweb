import { candidatoElegivelAprovacaoAutomatica } from "./identidade-imagem";
import type { DiagnosticoIdentidadeImagem } from "./identidade-imagem";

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
  | { tipo: "sem_resultado" };

/**
 * O que a fila faz com o resultado de uma busca:
 * - aprovar: há candidato aprovável e não rejeitado antes;
 * - tentar_depois: nada achado (ou só já rejeitado) e algum site respondeu 429/503;
 * - revisar: há candidatos ainda não rejeitados, nenhum aprovável sozinho;
 * - sem_resultado: nenhum candidato e nenhuma falha temporária.
 */
export function decidirResultadoBusca<T extends CandidatoAprovavel>(
  candidatos: readonly T[],
  falhaTransitoria: boolean,
  pontuacaoMinima: number,
  urlsRejeitadas: ReadonlySet<string> = new Set(),
): DecisaoBusca<T> {
  const candidato = escolherAprovacaoAutomatica(candidatos, pontuacaoMinima, urlsRejeitadas);
  if (candidato) return { tipo: "aprovar", candidato };
  // Só candidatos já rejeitados não geram revisão: o produto ficaria em
  // "pending_approval" sem nada para revisar.
  const novos = candidatos.filter((item) => !urlsRejeitadas.has(item.url));
  // Com algo para revisar, um 429/503 de outro pedido não joga fora o que foi
  // achado: vai para revisão. Só sem nada achado o produto volta para a fila.
  if (novos.length) return { tipo: "revisar" };
  return falhaTransitoria ? { tipo: "tentar_depois" } : { tipo: "sem_resultado" };
}
