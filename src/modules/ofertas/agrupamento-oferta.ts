/** Classifica quando uma linha da planilha é uma oferta única, agrupada ou separada por variantes. */
import { normalizarTexto } from "@/shared/texto";
import type { Produto } from "@/modules/catalogo/catalogo";
import { saboresSolicitados, separarMarcasOferta, separarVariantesOferta } from "./codigos-oferta";

export type ModoAgrupamento = "auto" | "grouped" | "split";
export type ClassificacaoAgrupamento = "single" | "grouped" | "split" | "review";

/** Rótulo de cada classificação, mostrado na tabela e no modal de Ofertas. */
export const ROTULOS_AGRUPAMENTO: Record<ClassificacaoAgrupamento, string> = {
  single: "Único",
  grouped: "Agrupado",
  split: "Separado",
  review: "Revisar separação",
};

export interface ResultadoAgrupamento {
  classificacao: ClassificacaoAgrupamento;
  motivo: string;
}

const INDICIOS_AGRUPAMENTO = [
  "sabores",
  "sortidos",
  "sortidas",
  "sortido",
  "sortida",
  "fragrancias",
  "cores",
  "diversos",
  "diversas",
  "variedades",
];

export const MOTIVO_SEPARACAO_MANUAL = "Separação definida manualmente.";
export const MOTIVO_AGRUPAMENTO_MANUAL = "Agrupamento definido manualmente.";

/** Nomes resultantes da separação automática: variantes explícitas e marcas confirmadas pelo catálogo. */
export function nomesSeparadosDaOferta(nome: string, catalogo: Produto[]): string[] {
  return separarVariantesOferta(nome).flatMap((n) => separarMarcasOferta(n, catalogo));
}

/** Termos como "sabores", "fragrâncias" e "sortidos" pedem que a linha continue agrupada. */
export function indicaAgrupamento(nome: string): boolean {
  const tokens = new Set(normalizarTexto(nome).split(" "));
  return INDICIOS_AGRUPAMENTO.some((termo) => tokens.has(termo));
}

export function classificarAgrupamento(
  nome: string,
  separadas: Array<{ codigos: string[] }>,
): ResultadoAgrupamento {
  if (separadas.length > 1) {
    if (separadas.every((oferta) => oferta.codigos.length > 0))
      return {
        classificacao: "split",
        motivo: `A linha declara ${separadas.length} produtos distintos e todos existem separadamente no catálogo.`,
      };
    return {
      classificacao: "review",
      motivo:
        "A linha declara produtos distintos, mas o catálogo não confirmou todos. Confira a separação.",
    };
  }
  const codigos = separadas[0]?.codigos.length ?? 0;
  if (indicaAgrupamento(nome) || (codigos > 1 && saboresSolicitados(nome)))
    return {
      classificacao: "grouped",
      motivo: "A descrição reúne vários itens (sabores, fragrâncias, sortidos ou equivalentes).",
    };
  return {
    classificacao: "single",
    motivo: "Não há indicação explícita de que a oferta deva ser dividida.",
  };
}
