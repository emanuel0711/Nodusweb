import type { Json } from "@/integrations/supabase/types";

/** Limite da coluna image_candidates.title (restrição no banco). */
export const TAMANHO_MAXIMO_TITULO = 300;

/** Título salvo com o candidato: espaços compactados e no máximo 300 caracteres. */
export function tituloCandidato(titulo: string | null | undefined): string | null {
  const limpo = String(titulo ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo) return null;
  return Array.from(limpo).slice(0, TAMANHO_MAXIMO_TITULO).join("");
}

type CandidatoEncontrado = {
  url: string;
  titulo: string;
  source: string;
  score: number;
  scoreDetails: Array<{ rotulo: string; pontos: number }>;
  width: number;
  height: number;
  backgroundScore: number;
};

/** Linha de image_candidates para um candidato recém-encontrado. */
export function linhaCandidato(
  produto: { id: string; user_id: string },
  candidato: CandidatoEncontrado,
) {
  return {
    user_id: produto.user_id,
    product_id: produto.id,
    url: candidato.url,
    title: tituloCandidato(candidato.titulo),
    source: candidato.source,
    score: candidato.score,
    score_details: candidato.scoreDetails as unknown as Json,
    width: candidato.width,
    height: candidato.height,
    background_score: candidato.backgroundScore,
    status: "pending" as const,
  };
}
