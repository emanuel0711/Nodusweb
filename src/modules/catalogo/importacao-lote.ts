import { normalizarTexto } from "@/shared/texto";

/** Arquivo do lote depois da leitura, antes de qualquer gravação. */
export interface ArquivoLido {
  arquivo: string;
  categoria: string;
  produtos: number;
  /** Mensagem quando a planilha não pôde ser lida. */
  erroLeitura?: string;
}

export type StatusArquivoLote = "importado" | "bloqueado" | "falhou" | "nao_importado";

export interface ResultadoArquivoLote {
  arquivo: string;
  categoria: string;
  status: StatusArquivoLote;
  inseridos: number;
  atualizados: number;
  ignorados: number;
  linhasComErro: number;
  mensagem?: string;
}

export interface ProgressoImportacao {
  etapa: "lendo" | "gravando";
  atual: number;
  total: number;
  arquivo: string;
  parando: boolean;
}

/**
 * Problemas que impedem o lote inteiro antes de gravar qualquer arquivo:
 * planilha ilegível, arquivo sem produto válido e dois arquivos que viram a
 * mesma categoria (ex.: "BEBIDAS.csv" e "BEBIDAS (1).csv").
 */
export function problemasDoLote(arquivos: readonly ArquivoLido[]): string[] {
  const problemas: string[] = [];
  const porCategoria = new Map<string, ArquivoLido[]>();

  for (const item of arquivos) {
    if (item.erroLeitura) {
      problemas.push(`${item.arquivo}: não foi possível ler a planilha (${item.erroLeitura}).`);
      continue;
    }
    if (!item.produtos) problemas.push(`${item.arquivo}: nenhum produto válido.`);
    const chave = normalizarTexto(item.categoria);
    porCategoria.set(chave, [...(porCategoria.get(chave) ?? []), item]);
  }

  for (const repetidos of porCategoria.values()) {
    if (repetidos.length < 2) continue;
    problemas.push(
      `${repetidos.map((item) => item.arquivo).join(", ")} viram a mesma categoria (${repetidos[0]!.categoria}). Selecione só um deles.`,
    );
  }
  return problemas;
}

export function resultadoVazio(
  arquivo: string,
  categoria: string,
  status: StatusArquivoLote,
  mensagem?: string,
): ResultadoArquivoLote {
  return {
    arquivo,
    categoria,
    status,
    inseridos: 0,
    atualizados: 0,
    ignorados: 0,
    linhasComErro: 0,
    ...(mensagem ? { mensagem } : {}),
  };
}

export const ROTULO_STATUS: Record<StatusArquivoLote, string> = {
  importado: "Importado",
  bloqueado: "Bloqueado",
  falhou: "Falhou",
  nao_importado: "Não importado",
};

/** Uma linha para o toast do fim do lote. */
export function textoResumoImportacao(resultados: readonly ResultadoArquivoLote[]): string {
  const contar = (status: StatusArquivoLote) =>
    resultados.filter((item) => item.status === status).length;
  const partes = [`${contar("importado")} de ${resultados.length} arquivo(s) importado(s)`];
  if (contar("bloqueado")) partes.push(`${contar("bloqueado")} bloqueado(s)`);
  if (contar("falhou")) partes.push(`${contar("falhou")} com falha`);
  if (contar("nao_importado")) partes.push(`${contar("nao_importado")} não importado(s)`);
  return `${partes.join(", ")}.`;
}

export interface RelatorioImportacao {
  resultados: ResultadoArquivoLote[];
  /** Problemas da conferência inicial; quando houver, nada foi gravado. */
  problemas: string[];
  segundos: string;
}
