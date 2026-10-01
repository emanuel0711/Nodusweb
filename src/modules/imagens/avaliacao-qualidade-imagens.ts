export const ROTULOS_QUALIDADE_IMAGEM = [
  "CORRECT",
  "ACCEPTABLE",
  "INCORRECT",
  "NO TRUSTWORTHY RESULT",
  "UNVERIFIED",
] as const;

export type RotuloQualidadeImagem = (typeof ROTULOS_QUALIDADE_IMAGEM)[number];

export interface CandidatoAvaliacaoImagem {
  source: string;
  url: string;
  score: number | null;
  width?: number | null;
  height?: number | null;
  backgroundScore?: number | null;
  technicalValidation: "VALID" | "REJECTED" | "UNVERIFIED";
  rejectionReason: string | null;
}

export interface ItemAvaliacaoImagem {
  id: string;
  category: string;
  productType: "industrialized" | "variable";
  scenario: string;
  description: string;
  eans: string[];
  candidates: CandidatoAvaliacaoImagem[];
  selectedCandidate: string | null;
  selectedSource: string | null;
  selectedScore: number | null;
  qualityLabel: RotuloQualidadeImagem;
  notes: string;
  metrics: {
    totalMs: number;
    firstUsefulMs: number | null;
    cacheOrigin: "nova" | "cache" | "compartilhada";
    fallbackStages: number;
  } | null;
  observability?: {
    pipeline: import("./observabilidade-imagens").ResumoObservabilidadeImagem;
    etapas: import("./observabilidade-imagens").ResumoObservabilidadeImagem[];
  } | null;
}

export interface ResumoAvaliacaoImagem {
  totalItens: number;
  rotulados: number;
  naoVerificados: number;
  porRotulo: Record<RotuloQualidadeImagem, number>;
  categorias: number;
  tiposProduto: Record<ItemAvaliacaoImagem["productType"], number>;
  buscasMedidas: number;
  cache: Record<"nova" | "cache" | "compartilhada", number>;
  latencia: {
    mediaTotalMs: number | null;
    medianaTotalMs: number | null;
    p95TotalMs: number | null;
    mediaPrimeiraUtilMs: number | null;
  };
  fontes: Array<{
    fonte: string;
    candidatos: number;
    selecionados: number;
    corretosOuAceitaveis: number;
    incorretos: number;
  }>;
  limitacoes: string[];
}

function media(valores: number[]): number | null {
  if (!valores.length) return null;
  return Math.round(valores.reduce((soma, valor) => soma + valor, 0) / valores.length);
}

function percentil(valores: number[], fracao: number): number | null {
  if (!valores.length) return null;
  const ordenados = [...valores].sort((a, b) => a - b);
  return ordenados[Math.ceil(fracao * ordenados.length) - 1] ?? null;
}

export function resumirAvaliacaoImagens(itens: ItemAvaliacaoImagem[]): ResumoAvaliacaoImagem {
  const porRotulo = Object.fromEntries(
    ROTULOS_QUALIDADE_IMAGEM.map((rotulo) => [rotulo, 0]),
  ) as Record<RotuloQualidadeImagem, number>;
  const tiposProduto = { industrialized: 0, variable: 0 };
  const cache = { nova: 0, cache: 0, compartilhada: 0 };
  const fontes = new Map<string, ResumoAvaliacaoImagem["fontes"][number]>();
  const duracoes: number[] = [];
  const primeirasUteis: number[] = [];

  for (const item of itens) {
    porRotulo[item.qualityLabel] += 1;
    tiposProduto[item.productType] += 1;
    if (item.metrics) {
      duracoes.push(item.metrics.totalMs);
      cache[item.metrics.cacheOrigin] += 1;
      if (item.metrics.firstUsefulMs !== null) primeirasUteis.push(item.metrics.firstUsefulMs);
    }
    for (const candidato of item.candidates) {
      const atual = fontes.get(candidato.source) ?? {
        fonte: candidato.source,
        candidatos: 0,
        selecionados: 0,
        corretosOuAceitaveis: 0,
        incorretos: 0,
      };
      atual.candidatos += 1;
      fontes.set(candidato.source, atual);
    }
    if (item.selectedSource) {
      const atual = fontes.get(item.selectedSource) ?? {
        fonte: item.selectedSource,
        candidatos: 0,
        selecionados: 0,
        corretosOuAceitaveis: 0,
        incorretos: 0,
      };
      atual.selecionados += 1;
      if (item.qualityLabel === "CORRECT" || item.qualityLabel === "ACCEPTABLE")
        atual.corretosOuAceitaveis += 1;
      else if (item.qualityLabel === "INCORRECT") atual.incorretos += 1;
      fontes.set(item.selectedSource, atual);
    }
  }

  const naoVerificados = porRotulo.UNVERIFIED;
  const rotulados = itens.length - naoVerificados;
  const limitacoes: string[] = [];
  if (!rotulados)
    limitacoes.push("Nenhum item possui validação humana; não há taxa de qualidade confiável.");
  else if (rotulados < 20)
    limitacoes.push("A amostra rotulada é pequena; percentuais de qualidade não são conclusivos.");
  if (duracoes.length < 20)
    limitacoes.push("Menos de vinte buscas medidas; o percentil de latência não foi calculado.");

  return {
    totalItens: itens.length,
    rotulados,
    naoVerificados,
    porRotulo,
    categorias: new Set(itens.map((item) => item.category)).size,
    tiposProduto,
    buscasMedidas: duracoes.length,
    cache,
    latencia: {
      mediaTotalMs: media(duracoes),
      medianaTotalMs: percentil(duracoes, 0.5),
      p95TotalMs: duracoes.length >= 20 ? percentil(duracoes, 0.95) : null,
      mediaPrimeiraUtilMs: media(primeirasUteis),
    },
    fontes: [...fontes.values()].sort((a, b) => a.fonte.localeCompare(b.fonte)),
    limitacoes,
  };
}
