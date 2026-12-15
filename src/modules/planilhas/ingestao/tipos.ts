/**
 * Tipos da ingestão de planilhas de oferta com layout flexível.
 *
 * A ingestão não cruza nada com o catálogo: ela só decide de quais colunas
 * saem nome, preços, limite e códigos, e entrega `LinhaPlanilha[]` no mesmo
 * formato que o motor de ofertas já recebe.
 */
import type { LinhaPlanilha } from "../campos";

export const CAMPOS_OFERTA = [
  "nome",
  "precoNormal",
  "precoClube",
  "limite",
  "ean",
  "codigoInterno",
  "observacao",
  /** Célula com nome e preços juntos ("CAFÉ 500G PROMOÇÃO 21,99 CLUBE 19,99"). */
  "textoComPrecos",
] as const;
export type CampoOferta = (typeof CAMPOS_OFERTA)[number];

/**
 * Campos sem os quais a oferta não pode ser exportada para o Clube. Uma
 * coluna de texto com preços supre os dois (ver `erroDoMapeamento`).
 */
export const CAMPOS_OBRIGATORIOS: readonly CampoOferta[] = ["nome", "precoClube"];

/** Campo -> índice da coluna na matriz (o nome pode se repetir; o índice não). */
export type ColunasMapeadas = Partial<Record<CampoOferta, number>>;

export interface MapeamentoColunas {
  /** Linha da matriz usada como cabeçalho; os dados começam na seguinte. */
  indiceCabecalho: number;
  colunas: ColunasMapeadas;
}

/** O que `lerMatrizPlanilha` devolve; repetido aqui para o módulo ser puro. */
export interface LeituraParaIngestao {
  matriz: readonly (readonly unknown[])[];
  indiceCabecalho: number;
  linhas: LinhaPlanilha[];
}

export interface CandidatoColuna {
  coluna: number;
  nota: number;
}

export type ResultadoDeteccao =
  /** As regras atuais já leem a planilha: as linhas seguem sem nenhuma mudança. */
  | { tipo: "padrao" }
  /** Layout salvo antes pelo usuário, reconhecido pela assinatura do cabeçalho. */
  | { tipo: "perfil"; mapeamento: MapeamentoColunas; assinatura: string }
  /** Layout novo reconhecido com confiança alta. */
  | { tipo: "automatico"; mapeamento: MapeamentoColunas; assinatura: string }
  /** Layout novo sem confiança suficiente: precisa do diálogo de mapeamento. */
  | {
      tipo: "ambiguo";
      sugestao: MapeamentoColunas;
      candidatos: Partial<Record<CampoOferta, CandidatoColuna[]>>;
      assinatura: string;
    };

export interface PerfilLayout {
  assinatura: string;
  colunas: ColunasMapeadas;
  salvoEm: string;
}
