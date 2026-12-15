/** Contagem de um lote da fila de imagens, para o aviso final e o console. */
export interface ResumoLote {
  aprovados: number;
  revisao: number;
  semResultado: number;
  adiados: number;
  erros: number;
  /** Quantas vezes cada etapa recebeu 429/503 até o fim das tentativas. */
  limitePorEtapa: Record<string, number>;
}

export function criarResumoLote(): ResumoLote {
  return { aprovados: 0, revisao: 0, semResultado: 0, adiados: 0, erros: 0, limitePorEtapa: {} };
}

export function registrarNoResumo(
  resumo: ResumoLote,
  tipo: "aprovar" | "revisar" | "tentar_depois" | "sem_resultado",
  etapasTransitorias: readonly string[] = [],
) {
  if (tipo === "aprovar") resumo.aprovados += 1;
  else if (tipo === "revisar") resumo.revisao += 1;
  else if (tipo === "tentar_depois") resumo.adiados += 1;
  else resumo.semResultado += 1;
  for (const etapa of etapasTransitorias)
    resumo.limitePorEtapa[etapa] = (resumo.limitePorEtapa[etapa] ?? 0) + 1;
}

export function textoResumoLote(resumo: ResumoLote): string {
  const partes = [
    `${resumo.aprovados} aprovada(s)`,
    `${resumo.revisao} para revisar`,
    `${resumo.semResultado} sem resultado`,
  ];
  if (resumo.adiados) partes.push(`${resumo.adiados} adiada(s) por limite de acesso`);
  if (resumo.erros) partes.push(`${resumo.erros} com erro`);
  const limites = Object.entries(resumo.limitePorEtapa)
    .map(([etapa, vezes]) => `${etapa} ${vezes}`)
    .join(", ");
  return `${partes.join(", ")}.${limites ? ` Limite (429/503): ${limites}.` : ""}`;
}
