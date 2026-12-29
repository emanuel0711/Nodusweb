/** Contagem de um lote da fila de imagens, para o aviso final e o console. */
export interface ResumoLote {
  aprovados: number;
  revisao: number;
  semResultado: number;
  /** Produtos em que tudo o que foi achado foi descartado automaticamente. */
  quarentena: number;
  adiados: number;
  erros: number;
  /** Quantas vezes cada etapa teve falha temporária (limite, timeout, 403 ou 5xx). */
  limitePorEtapa: Record<string, number>;
}

export function criarResumoLote(): ResumoLote {
  return {
    aprovados: 0,
    revisao: 0,
    semResultado: 0,
    quarentena: 0,
    adiados: 0,
    erros: 0,
    limitePorEtapa: {},
  };
}

export function registrarNoResumo(
  resumo: ResumoLote,
  tipo: "aprovar" | "revisar" | "tentar_depois" | "quarentena" | "sem_resultado",
  etapasTransitorias: readonly string[] = [],
) {
  if (tipo === "aprovar") resumo.aprovados += 1;
  else if (tipo === "revisar") resumo.revisao += 1;
  else if (tipo === "tentar_depois") resumo.adiados += 1;
  else if (tipo === "quarentena") resumo.quarentena += 1;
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
  if (resumo.quarentena) partes.push(`${resumo.quarentena} descartada(s) automaticamente`);
  if (resumo.adiados) partes.push(`${resumo.adiados} adiada(s) por falha temporária`);
  if (resumo.erros) partes.push(`${resumo.erros} com erro`);
  const limites = Object.entries(resumo.limitePorEtapa)
    .map(([etapa, vezes]) => `${etapa} ${vezes}`)
    .join(", ");
  return `${partes.join(", ")}.${limites ? ` Falha temporária: ${limites}.` : ""}`;
}
